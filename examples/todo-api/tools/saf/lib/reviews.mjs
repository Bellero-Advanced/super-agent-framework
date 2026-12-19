import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { latestPick } from "./approvals.mjs";
import { scriptCommand } from "./config.mjs";
import { FRICTION_MARKER, FrictionError, appendEntry } from "./friction.mjs";
import { EVIDENCE_DIR, SPEC_DIR, formatTime, loadPlan } from "./plan.mjs";
import { resolveCommit } from "./git.mjs";
import { TaskError, branchEvidence, laneFolder, pairedAgents, reopenCard, writeJson } from "./task.mjs";
import { textFor } from "./text.mjs";

/**
 * Review rounds — docs/specs/review-rounds.md. The spec review is an agent's judgment; the main session records each
 * result here (`task:review`). Rounds are only appended to docs/plan/evidence/reviews/<id>.json. Nothing here commits.
 */

/** Axes of a review round: id → what is reviewed (docs/specs/ux-loop.md rule 14). A round written before the axis existed reads as `spec`. */
export const REVIEW_AXES = {
  spec: "the work against the card and its spec",
  ux: "the screen against heuristics, accessibility, tokens, states and the picked mock",
};
export const DEFAULT_AXIS = "spec";

/** Kinds of a failed review: id → what it means (data, printed with the keys in the usage line and in the refusal of an unknown kind). */
export const REVIEW_KINDS = {
  "spec-mismatch": "the work differs from the spec or card",
  "missing-test": "a scenario or rule has no real test",
  "out-of-scope": "changes outside the card's outcome",
  docs: "user docs or comments wrong or missing",
  framework: "the bounce comes from a gap in SAF itself",
  ux: "the UX review found a problem: heuristics, accessibility, tokens, states or the picked mock",
};
export const REVIEW_LIMITS = { note: 200 };
/** Review stop rule (docs/specs/review-stop.md, D-025): failed rounds that hold a card, and how many options a taste card lists. */
export const REVIEW_STOP = { fails: 2 };
export const TASTE_LIMITS = { min: 2, max: 3 };

/**
 * The owner's answer to a held card: "none" (fewer failed rounds than the limit), "held" (no newer `stop` approval), or the pick
 * (more · accept · defer · cut) of a `stop` approval newer than the newest failed round.
 */
export function stopState(rounds, approvals, id) {
  const fails = rounds.filter((r) => r.result === "fail");
  if (fails.length < REVIEW_STOP.fails) return "none";
  const stop = latestPick(approvals, id, "stop");
  return stop && stop.at > fails[fails.length - 1].at ? stop.pick : "held";
}
export const isHeld = (rounds, approvals, id) => stopState(rounds, approvals, id) === "held";

/** The kinds of every failed round, in first-seen order. */
export const failedKinds = (rounds) => [...new Set(rounds.filter((r) => r.result === "fail").flatMap((r) => r.kinds))];

/** The kind that also writes a friction entry. */
const FRICTION_KIND = "framework";
const RESULTS = ["pass", "fail"];

export const reviewsPath = (id) => `${EVIDENCE_DIR}/reviews/${id}.json`;

/**
 * Rounds from the text of a reviews file. → { ok: true, rounds } or { ok: false, file, why } for a file that cannot be read.
 */
export function parseReviews(text, id) {
  const file = reviewsPath(id);
  try {
    const data = JSON.parse(text);
    const good = data?.id === id && Array.isArray(data.rounds) && data.rounds.every((r, i) => r && r.round === i + 1 && RESULTS.includes(r.result) && Array.isArray(r.kinds));
    return good ? { ok: true, file, rounds: data.rounds } : { ok: false, file, why: "not a list of rounds for this card" };
  } catch {
    return { ok: false, file, why: "JSON is not readable" };
  }
}

/** Rounds of one card from the folder (no file = no rounds). */
export function readReviews(root, id) {
  const abs = join(root, reviewsPath(id));
  return existsSync(abs) ? parseReviews(readFileSync(abs, "utf8"), id) : { ok: true, file: reviewsPath(id), rounds: [] };
}

/** `key (meaning), …` — the kinds as the usage line and the refusals print them. */
export const kindList = Object.entries(REVIEW_KINDS).map(([k, d]) => `${k} (${d})`).join(", ");
const axisList = Object.keys(REVIEW_AXES).join(", ");
const FRICTION_ADD = "add --kind <kind> --area <area> --evidence <text> [--card <id>] <summary…>";

/** One line per round (task review <id> with no result). */
export function roundLines(rounds) {
  return rounds.map((r) => `round ${r.round} · ${r.result}${r.kinds.length ? ` (${r.kinds.join(", ")})` : ""} · ${r.axis ?? DEFAULT_AXIS} · ${r.at} · commit ${String(r.head).slice(0, 7)}${r.page ? ` · page ${r.page}` : ""}${r.note ? ` · ${r.note}` : ""}`);
}

/** A card is held while it is not done and `isHeld` (a merged card keeps its old rounds but is never held). */
export function cardHeld(plan, id, rounds = plan.reviews?.get(id) ?? []) {
  const st = plan.evidence.get(id)?.status;
  return st !== "done" && isHeld(rounds, plan.approvals ?? { targets: new Map() }, id);
}

/** Rule 2 of the spec: the text that holds a card. */
export function heldText(config, id, rounds) {
  const c = scriptCommand(config.stack.packageManager, "task:approve", `${id} --stop <pick> --said "…"`);
  return textFor(config.people.docLanguage).stop.held(id, rounds.filter((r) => r.result === "fail").length, failedKinds(rounds).join(", "), c);
}

/** Rule 4 of the spec: the refusal for a card held, or answered with defer or cut → text; otherwise null. */
export function stopRefusal(plan, id) {
  const rounds = plan.reviews?.get(id) ?? [];
  if (plan.evidence.get(id)?.status === "done") return null;
  const unreadable = plan.unreadableReviews?.get(id);
  if (unreadable) return `${unreadable} — fix or remove the file by hand: the review rounds of ${id} cannot be counted`;
  const state = stopState(rounds, plan.approvals ?? { targets: new Map() }, id);
  const t = textFor(plan.config.people.docLanguage).stop;
  if (state === "held") return heldText(plan.config, id, rounds);
  if (state === "defer" || state === "cut") return t.chosen(id, state, scriptCommand(plan.config.stack.packageManager, "task:abandon", id));
  return null;
}

/**
 * docs/specs/lane-sync.md rule 1: the plan files of a card, as project-relative paths — its card file, every spec it names (each must be a file under
 * docs/specs/) and its milestone file. A lane never picks a path: nothing outside the card's own entries is read.
 * @returns {{files:string[], problems:string[]}}
 */
export function cardPlanFiles(plan, card) {
  const problems = [];
  const files = [card.file];
  for (const spec of card.spec ?? []) {
    const rel = normalize(spec).split(sep).join("/");
    if (isAbsolute(spec) || !rel.startsWith(SPEC_DIR) || rel.split("/").includes("..")) problems.push(`${spec}: a spec must be a file under ${SPEC_DIR}`);
    else files.push(rel);
  }
  const m = plan.milestones.find((x) => x.id === card.milestone);
  if (m) files.push(m.file);
  return { files: [...new Set(files)], problems };
}

/** Bytes of `rel` inside `base`, or null when missing; refuses a `..` segment, a link and a path that resolves outside `base`. */
export function readInside(base, rel) {
  if (isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) throw new TaskError(`${rel} is not a path inside the project — not read`);
  const abs = join(base, rel);
  let st;
  try {
    st = lstatSync(abs);
  } catch {
    return null;
  }
  if (st.isSymbolicLink()) throw new TaskError(`${rel} is a symlink — not copied`);
  if (!st.isFile()) throw new TaskError(`${rel} is not a file — not copied`);
  if (!realpathSync(abs).startsWith(`${realpathSync(base)}${sep}`)) throw new TaskError(`${rel} resolves outside ${base} — not copied`);
  return readFileSync(abs);
}

/**
 * The plan files of `card` in the main folder against the lane worktree: `{ rows: [{ rel, main, lane }], missing, problems }`,
 * `lane` null when the lane has no such file. A file the main folder does not have is in `missing`, not in `rows`.
 */
export function planDrift(root, laneDir, plan, card) {
  const { files, problems } = cardPlanFiles(plan, card);
  const rows = [];
  const missing = [];
  for (const rel of files) {
    const main = readInside(root, rel);
    if (main === null) missing.push(rel);
    else rows.push({ rel, main, lane: readInside(laneDir, rel) });
  }
  return { rows, missing, problems };
}

/** The plan files of an unmerged lane card that differ between the main folder and its worktree (rule 4); [] when none or when it cannot tell. */
function driftedPlanFiles(root, plan, id, worktree) {
  try {
    const card = plan.cards.get(id);
    const dir = join(root, worktree);
    if (!card || !existsSync(dir)) return [];
    return planDrift(root, dir, plan, card).rows.filter((r) => !r.lane || !r.main.equals(r.lane)).map((r) => r.rel);
  } catch {
    return [];
  }
}

/** The plan, after the checks every form of the command shares: main folder only, the card exists. */
function mainFolderCard(ctx, id, usage) {
  const plan = loadPlan(ctx.root, ctx.config);
  const lane = laneFolder(ctx.root, plan);
  if (lane) throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:review runs in the main folder: ${usage} there (the main session runs the reviews)`);
  if (!plan.cards.has(id)) throw new TaskError(`no card ${id} in docs/plan/tasks/`);
  return plan;
}

/** The rounds so far of one card, as printable lines (`task review <id>` without a result). */
export function listRounds(ctx, id) {
  mainFolderCard(ctx, id, scriptCommand(ctx.config.stack.packageManager, "task:review", id));
  const got = readReviews(ctx.root, id);
  if (!got.ok) throw new TaskError(`${got.file}: ${got.why}`);
  return got.rounds.length ? roundLines(got.rounds) : [`no review rounds for ${id} yet`];
}

/**
 * The review page a round names (rules 14-15): `rel` is a project-relative path of an existing review file whose card is `id` and whose
 * computed verdict equals `result` (parseReviewFile refuses a verdict that differs from the computed one). The ux axis requires
 * a ux page (docs/specs/ux-evidence.md rule 1). → the path, or a TaskError.
 */
function checkPage(ctx, plan, id, result, axis, rel) {
  const { root } = ctx;
  const norm = String(rel).split("\\").join("/").replace(/^\.\//, "");
  const abs = join(root, norm);
  if (!/\.md$/i.test(norm) || norm.startsWith("../") || !existsSync(abs)) throw new TaskError(`--page ${rel} is not an existing review file (.md) inside this project — nothing written`);
  const notFile = new TaskError(`--page ${rel} is not an existing review file (.md) inside this project — nothing written`);
  try {
    const real = realpathSync(abs);
    if (!real.startsWith(realpathSync(root) + sep) || !statSync(real).isFile()) throw notFile;
  } catch {
    throw notFile;
  }
  const isFile = (p) => {
    try {
      return statSync(join(root, p)).isFile();
    } catch {
      return false;
    }
  };
  // the parser comes with the context: design.mjs imports the viewer, which imports plan.mjs, which imports this file — a static import would be a cycle
  if (typeof ctx.parseReviewFile !== "function") throw new TaskError("this caller gave no review file parser (ctx.parseReviewFile) — nothing written");
  let text;
  try {
    text = readFileSync(abs, "utf8");
  } catch (e) {
    throw new TaskError(`--page ${rel} cannot be read (${e.code ?? "error"}) — nothing written`);
  }
  const got = ctx.parseReviewFile(text, norm, { cards: new Set(plan.cards.keys()), isFile, dir: dirname(norm) });
  if (got.problems) throw new TaskError(`${got.problems.join(" · ")} — nothing written`);
  if (got.review.card !== id) throw new TaskError(`--page ${norm} is the review of ${got.review.card}, not ${id} — nothing written`);
  if (got.review.verdict !== result) throw new TaskError(`--page ${norm} has the verdict ${got.review.verdict}, the result is ${result} — a ${result} needs a page that computes ${result}; nothing written`);
  if (axis === "ux" && got.review.kind !== "ux") throw new TaskError(`--page ${norm} has kind ${got.review.kind}; axis ux needs kind ux — nothing written`);
  return norm;
}

/**
 * Record one round. `opts`: { kinds: string[], note?: string, area?: string, axis?: string, page?: string }. Refuses with a TaskError (nothing written)
 * per rules 1-3 and 7 of the spec. Returns { round, friction, worktree } — `friction` is the new friction id or null, `worktree` the lane worktree of an unmerged lane card or null — plus `syncPlan` (the plan files that differ between the main folder and the lane, lane-sync rule 4) only on a fail with such files.
 */
export function recordReview(ctx, id, result, opts = {}) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const plan = mainFolderCard(ctx, id, c("task:review", `${id} ${result}`));
  if (!RESULTS.includes(result)) throw new TaskError(`the result is pass or fail, not "${result}"`);
  const kinds = [...new Set(opts.kinds ?? [])];
  const note = (opts.note ?? "").trim();
  const area = (opts.area ?? "").trim();
  const axis = opts.axis ?? DEFAULT_AXIS;
  if (!Object.hasOwn(REVIEW_AXES, axis)) throw new TaskError(`unknown axis "${axis}" — one of ${axisList}`);
  for (const k of kinds) if (!(k in REVIEW_KINDS)) throw new TaskError(`unknown kind "${k}" — one of ${kindList}`);
  if (result === "pass" && kinds.length) throw new TaskError("a pass takes no --kind");
  if (result === "fail" && !kinds.length) throw new TaskError(`a fail needs at least one --kind (${kindList})`);
  if (/[\r\n]/.test(note)) throw new TaskError("--note must be one line");
  if (note.length > REVIEW_LIMITS.note) throw new TaskError(`--note is ${note.length} characters — at most ${REVIEW_LIMITS.note}`);
  const framework = kinds.includes(FRICTION_KIND);
  if (framework && !area) throw new TaskError("--kind framework also logs a friction entry: --area <where in SAF> is required");
  if (!framework && area) throw new TaskError(`--area is only used with --kind ${FRICTION_KIND}`);

  const ev = plan.evidence.get(id);
  if (!ev) throw new TaskError(`${id} has not started — nothing to review`);
  const earlier = readReviews(root, id);
  if (earlier.ok && cardHeld(plan, id, earlier.rounds)) throw new TaskError(heldText(config, id, earlier.rounds));
  // a lane card that is not merged yet: its passed verify is the evidence committed on the branch
  const merged = !!ev.lane && ev.status === "done";
  const branch = ev.lane && !merged ? (ev.branch ?? `${config.workflow.branchPrefix}${id}`) : null;
  const seen = branch ? branchEvidence(root, branch, id) : ev;
  const verifyCmd = c("task:verify", id);
  if (branch && seen && seen.lane !== ev.lane) throw new TaskError(`the evidence on branch ${branch} is of lane ${seen.lane ?? "-"}, the main evidence says lane ${ev.lane} — nothing written`);
  if (!(seen?.status === "done" && seen.verified?.pass)) {
    throw new TaskError(branch ? `the evidence on branch ${branch} has not "passed" — run ${verifyCmd} in ${ev.worktree ?? "its worktree"} and commit the evidence on the card branch first` : `${id} has not passed task:verify (status ${ev.status}) — run ${verifyCmd} first`);
  }
  if (merged && result === "fail") throw new TaskError(`${id} is already merged — a merged card is not reopened: start a follow-up card for what the review found`);
  const head = resolveCommit(root, branch ? `refs/heads/${branch}` : "HEAD");
  if (!head) throw new TaskError(`cannot read the commit that was reviewed (${branch ?? "HEAD"})`);
  const old = readReviews(root, id);
  if (!old.ok) throw new TaskError(`${old.file}: ${old.why} — fix or remove the file by hand, nothing written`);

  // B-009: a pass on the commit of the last failed round of the same axis, with no verify since, would count the old passed evidence again
  const lastFail = [...old.rounds].reverse().find((r) => r.axis === axis || (r.axis === undefined && axis === DEFAULT_AXIS));
  if (result === "pass" && lastFail?.result === "fail" && lastFail.head === head && lastFail.verifyAt === seen.verified.at && lastFail.verifyAttempts === seen.attempts) {
    throw new TaskError(`round ${lastFail.round} failed on this commit (${String(head).slice(0, 7)}) and no ${verifyCmd} ran since — fix the card, run ${verifyCmd}, commit the evidence, then record the pass`);
  }
  const page = opts.page === undefined ? null : checkPage(ctx, plan, id, result, axis, opts.page);
  const now = (ctx.now?.() ?? new Date()).toISOString();
  const row = { round: old.rounds.length + 1, at: now, result, kinds, note, axis, ...(page ? { page } : {}), head, verifyAttempts: seen.attempts, verifyAt: seen.verified.at };
  let friction = null;
  if (framework) {
    // first: it is the only step that can refuse on the text of the fields
    const text = textFor(config.people.docLanguage);
    try {
      friction = appendEntry(
        root,
        { kind: "review-bounce", area, card: id, summary: `the ${axis} review of ${id} bounced on a gap in SAF`, evidence: `review round ${row.round} of ${id}${note ? `: ${note}` : ""}` },
        { today: formatTime(now, config.people.timeZone).slice(0, 10), cards: (x) => plan.cards.has(x), header: text.frictionHeader(FRICTION_MARKER, c("task:friction", FRICTION_ADD)) },
      );
    } catch (e) {
      if (!(e instanceof FrictionError)) throw e;
      throw new TaskError(`${e.message} — nothing written`);
    }
  }
  const all = [...old.rounds, row];
  writeJson(root, reviewsPath(id), { id, rounds: all });
  if (result === "fail" && !ev.lane) reopenCard(ctx, id, row.round);
  if (result === "fail" && isHeld(all, plan.approvals, id)) ctx.log?.(heldText(config, id, all));
  else if (result === "fail") {
    // spec model-pairing rule 4: after PAIRING.escalateAfter failed rounds the fix goes to the strong builder (never lifts the stop rule above)
    const paired = pairedAgents(config, plan.cards.get(id) ?? {}, all.filter((r) => r.result === "fail").length);
    if (paired.agent && paired.failedRounds) ctx.log?.(textFor(config.people.docLanguage).pairing.escalate(paired.failedRounds, paired.agent));
  }
  const drifted = result === "fail" && branch && ev.worktree ? driftedPlanFiles(root, plan, id, ev.worktree) : [];
  return { round: row.round, friction, worktree: branch ? (ev.worktree ?? null) : null, ...(drifted.length ? { syncPlan: drifted } : {}) };
}
