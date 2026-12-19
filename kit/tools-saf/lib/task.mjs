import { execFile, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";
import { CONFIG_FILE, ENGINE_DIR, HARD_STOP_FACTOR, LOCAL_CONFIG_FILE, PAIRING, codeCap, countedSize, laneEnvProblem, legacySizeLine, pairingAgents, roleTable, scriptCommand } from "./config.mjs";
import { approvalsDir, changedApproved } from "./approvals.mjs";
import { decisionPathError, discoveryErrorLine, discoveryHold, discoveryText, optedInDiscovery, previouslyOptedIn, readDiscoveryDecision, readDiscoveryOutput } from "./discovery.mjs";
import { cardEffort } from "./effort.mjs";
import {
  changedSince,
  git,
  commonGitDir,
  commitSubject,
  commitsTouching,
  conflictedFiles,
  currentBranch,
  diffNames,
  dirtySnapshot,
  fileHash,
  gitWrite,
  isAncestor,
  isDir,
  isMainFolder,
  lastCommitOf,
  lineStats,
  listRepoFiles,
  mainWorktreeHead,
  mergeBase,
  mergeInProgress,
  resolveCommit,
  revList,
  samePath,
  showFile,
  submoduleReady,
  topLevel,
  unionOfStages,
} from "./git.mjs";
import { LOG_FILES } from "./auditlog.mjs";
import { FRICTION_FILE, appendClose, readFriction } from "./friction.mjs";
import { planDrift, readInside, stopRefusal } from "./reviews.mjs";
import { globToRegExp, toGlob } from "./glob.mjs";
import { imageProblems } from "./images.mjs";
import { lintIo, lintLine, lintPlan, touchTests, unlistedFinding } from "./lint.mjs";
import { ORDERS_FILE, liveOrderProblems } from "./orders.mjs";
import { MergeLockHeld, lockedWhy, takeMergeLock } from "./mergelock.mjs";
import { machineRoom } from "./capacity.mjs";
import { laneOf, loopDispatch, pickParallel } from "./parallel.mjs";
import {
  EVIDENCE_DIR,
  MILESTONE_DIR,
  MIRROR_FILE,
  PLAN_DIR,
  ROOT_REPO,
  STATE_FILE,
  TASK_DIR,
  activeCards,
  activeMilestones,
  activeSideCards,
  budgetAsk,
  sliceAsk,
  isSideCard,
  sideLaneMax,
  alwaysAllowed,
  appendOnlyBroken,
  diskIo,
  isPlanPath,
  cardStatus,
  doneCount,
  formatTime,
  isDone,
  laneSessionContext,
  loadPlan,
  parseCard,
  renderMirror,
  renderState,
  sessionContext,
  stopGuidance,
  verifySummary,
} from "./plan.mjs";
import { EXIT_BUSY } from "./measure.mjs";
import { FIX_ROUNDS, IS_WINDOWS, RUN_LIMITS, quoteWindowsArg, stopRunning, taskRunner } from "./run.mjs";
import { findScenarioTests, isTestFile } from "./scenarios.mjs";
import { TIME_GATE } from "./timegates.mjs";
import { FILES_PLACEHOLDER, defersAtVerify, gatesWithFullSuite, isFullSuite, mergeChecksFor, targetedCommand, targetedFiles } from "./testmode.mjs";
import { textFor } from "./text.mjs";

/**
 * The work behind `task:*`. Kept apart from the CLI so tests can call it on temporary repos.
 *
 * A card becomes "done" only when verifyCard passes all three: every criteria command exits 0 ·
 * every changed file is inside `touch` and none is in `dont_touch` · every scenario the card names has a test.
 */

export class TaskError extends Error {}
/** Agent and effort of a card for `started.effort` (spec effort-by-size rule 11); undefined for a card without an enabled role. */
function startEffort(config, card) {
  if (!card.role || !roleTable(config).some((r) => r.name === card.role)) return undefined;
  const { agent, effort, mode, source } = cardEffort(config, card);
  return { agent, effort, mode, source };
}

/**
 * Spec model-pairing rules 3-4: the strong agents a card gets — `agent` (the builder) for a `risk: high` card or after `PAIRING.escalateAfter`
 * failed review rounds, `reviewer` for a `risk: high` card, `failedRounds` when the escalation applies. `{}` when pairing is off or nothing applies.
 */
export function pairedAgents(config, card, failed) {
  const strong = pairingAgents(config);
  const builder = strong.find((a) => a.role === card.role && a.role !== PAIRING.reviewer);
  const reviewer = strong.find((a) => a.role === PAIRING.reviewer);
  const high = card.risk === "high";
  const escalated = failed >= PAIRING.escalateAfter;
  return {
    ...(builder && (high || escalated) ? { agent: builder.name } : {}),
    ...(reviewer && high ? { reviewer: reviewer.name } : {}),
    ...(builder && escalated ? { failedRounds: failed } : {}),
  };
}

/** The pairing fields of `started` for a card: what `pairedAgents` says, from the failed rounds on record. */
const startPairing = (config, plan, card) => pairedAgents(config, card, (plan.reviews?.get(card.id) ?? []).filter((r) => r.result === "fail").length);

/** Warn (once per name) when an agent that `started` names has no file in `.claude/agents/` — the same kind of line as the missing effort variants. */
function warnMissingStrong(ctx, ev) {
  const t = textFor(ctx.config.people.docLanguage).pairing;
  for (const name of new Set([ev.started?.agent, ev.started?.reviewer].filter((n) => typeof n === "string"))) {
    if (!existsSync(join(ctx.root, ".claude", "agents", `${name}.md`))) ctx.log?.(t.missing(name));
  }
}

/** The lines `task:start` prints about the agent: rule 11's line, the pairing line, the legacy-size note and the missing-variants warning. */
export function effortLines(config, card, ev) {
  const e = ev.started?.effort;
  const { size, note } = countedSize(card);
  if (!e) return note ? [`  size ${size} (${note})`] : [];
  const st = ev.started;
  const strong = typeof st.agent === "string" ? pairingAgents(config).find((a) => a.name === st.agent) : undefined;
  const out = [`  agent ${strong?.name ?? e.agent} · effort ${strong?.effort ?? e.effort} · size ${size}${note ? ` (${note})` : ""} · models.effort ${e.mode} (${e.source})`];
  const t = textFor(config.people.docLanguage).pairing;
  if (card.risk === "high" && (st.agent || st.reviewer)) out.push(t.high(st.agent, st.reviewer));
  if (st.agent && Number.isInteger(st.failedRounds)) out.push(t.escalate(st.failedRounds, st.agent));
  const warning = cardEffort(config, card).warning;
  if (warning) out.push(`  warning: ${warning}`);
  return out;
}

/** Lane card started (evidence committed) but steps 3–5 failed → exit 6 · continue with --resume. */
export class StartIncomplete extends TaskError {
  exitCode = 6;
}
/** task:merge: 3 refused before merging · 4 conflict · 5 merge checks failed. HEAD never moves on non-zero. */
export class MergeStop extends TaskError {
  constructor(message, exitCode) {
    super(message);
    this.exitCode = exitCode;
  }
}

export const LANE_FILE = ".saf-lane.json";
export const STOP_HOOK_ENV = "SAF_STOP_HOOK";
export const evidencePath = (id) => `${EVIDENCE_DIR}/${id}.json`;
export const isPlanFile = (f) => f.startsWith(`${MILESTONE_DIR}/`) || f.startsWith(`${TASK_DIR}/`) || f.startsWith(`${EVIDENCE_DIR}/`) || f === STATE_FILE || f === MIRROR_FILE;

const nowIso = (ctx) => (ctx.now?.() ?? new Date()).toISOString();
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const errText = (e) => (e instanceof Error ? e.message : String(e)).trim().split("\n")[0];
const cmd = (config, script, args) => scriptCommand(config.stack.packageManager, script, args);
const list = (xs) => (xs.length > 8 ? [...xs.slice(0, 8), `… ${xs.length - 8} more`] : xs).join(" · ");

export function writeJson(root, rel, data) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), `${JSON.stringify(data, null, 2)}\n`);
}

const readOrNull = (root, rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), "utf8") : null);
/** Generated files compare equal across line-ending conversions (a CRLF checkout on Windows is not "stale"). */
const sameText = (a, b) => a !== null && b !== null && a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

// ── generated files ─────────────────────────────────────────────────────────

export const generatedFiles = (plan) => [
  [STATE_FILE, renderState(plan)],
  [MIRROR_FILE, renderMirror(plan)],
];

export const staleGenerated = (root, plan) =>
  generatedFiles(plan)
    .filter(([rel, content]) => !sameText(readOrNull(root, rel), content))
    .map(([rel]) => rel);

export function writeGenerated(root, plan) {
  const changed = [];
  for (const [rel, content] of generatedFiles(plan)) {
    if (sameText(readOrNull(root, rel), content)) continue;
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
    changed.push(rel);
  }
  return changed;
}

/** Cards done before SAF: every referenced commit exists and its subject contains the card id. */
export function legacyIssues(root, plan) {
  const issues = [];
  for (const m of plan.milestones) {
    for (const [id, done] of Object.entries(m.legacy)) {
      for (const c of done.commits) {
        const subject = commitSubject(root, c);
        if (subject === null) issues.push(`${m.file}: ${id} references commit ${c} which is not in the repo`);
        else if (!subject.includes(id)) issues.push(`${m.file}: ${id} references commit ${c} whose subject does not contain ${id} ("${subject}")`);
      }
    }
  }
  return issues;
}

export function stateCheck(ctx) {
  const plan = loadPlan(ctx.root, ctx.config);
  const stale = laneFolder(ctx.root, plan) ? [] : staleGenerated(ctx.root, plan);
  return { issues: [...plan.issues, ...legacyIssues(ctx.root, plan)], stale };
}

export function requireValid(plan) {
  if (plan.issues.length) throw new TaskError(["the plan has problems — fix them first:", ...plan.issues.map((i) => `  ✗ ${i}`)].join("\n"));
}

/** Spec standing-orders rule 8: a live card's orders are checked again when it starts and when it is verified. */
export function requireLiveOrders(ctx, plan, card) {
  const why = liveOrderProblems(card, plan.orders?.orders ?? []);
  if (why.length) throw new TaskError(`${card.id} is a live card and its orders do not hold — nothing was run: ${why.join("; ")} (${ORDERS_FILE}; the owner gives a new order, then the designer names it in orders:)`);
}

export function requireCard(plan, id) {
  const card = plan.cards.get(id);
  if (card) return card;
  const loose = plan.unlisted?.get(id);
  if (loose) throw new TaskError(`${id}: ${unlistedFinding(plan, loose).message}`);
  if (cardStatus(plan, id) === "legacy") throw new TaskError(`${id} was done before cards existed (see done_before_cards in the milestone file)`);
  throw new TaskError(`no card ${id} in ${TASK_DIR}/`);
}

// ── lanes (separate worktrees) ──────────────────────────────────────────────

/**
 * The lane this folder belongs to, or null for the main folder. A lane folder has a lane label that matches
 * the evidence on its branch. A worktree that looks like a lane but lost its label is refused (never guessed as main).
 */
export function laneFolder(root, plan) {
  const wtDir = plan.config.workflow.worktreeDir;
  const prefix = plan.config.workflow.branchPrefix;
  const abs = join(root, LANE_FILE);
  if (!existsSync(abs)) {
    const open = (e) => !!e?.lane && e.status !== "done";
    const branch = currentBranch(root);
    const owner = [...plan.evidence.values()].find((e) => open(e) && e.branch === branch);
    const here = basename(root);
    const atPath = normalize(dirname(root)).endsWith(normalize(wtDir)) && open(plan.evidence.get(here)) ? here : undefined;
    // a lane is guessed from the branch name only for the top level of a linked worktree — a SAF project in a subfolder is not a lane
    const linked = !isMainFolder(root) && samePath(topLevel(root), root);
    const id = owner?.id ?? atPath ?? (linked && branch?.startsWith(prefix) ? branch.slice(prefix.length) : undefined);
    if (!id || (owner && !linked && !atPath)) return null;
    throw new TaskError(`no lane label ${LANE_FILE} but this is the worktree of lane card ${id} (branch ${branch ?? "detached"}) — every command is refused here · recover: in the main folder run ${cmd(plan.config, "task:start", `${id} --worktree --resume`)}`);
  }
  let tag = {};
  try {
    tag = JSON.parse(readFileSync(abs, "utf8"));
  } catch {
    // unreadable = mismatch
  }
  const card = typeof tag.card === "string" ? tag.card : "?";
  const ev = plan.evidence.get(card);
  const branch = currentBranch(root);
  const why = [
    isMainFolder(root) ? "the lane label is in the main folder" : "",
    !ev ? `no evidence for ${card} on this branch` : "",
    ev && ev.lane !== tag.lane ? `lane in label (${tag.lane}) ≠ evidence (${ev.lane ?? "-"})` : "",
    ev && ev.branch !== branch ? `checked-out branch (${branch ?? "detached"}) ≠ evidence (${ev.branch ?? "-"})` : "",
  ].filter(Boolean);
  if (why.length || !ev?.lane || !branch) throw new TaskError(`lane label ${LANE_FILE} does not match the evidence on this branch — every command is refused here: ${why.join(" · ")}`);
  return { card, lane: ev.lane, branch };
}

const laneLabel = (l) => `this folder is the worktree of lane ${l.lane}, card ${l.card}`;

export function refuseInLane(ctx, what) {
  const l = laneFolder(ctx.root, loadPlan(ctx.root, ctx.config));
  if (l) throw new TaskError(`${laneLabel(l)} — ${what} runs in the main folder · here only ${cmd(ctx.config, "task:verify", l.card)} works`);
}

function freeLane(ctx, plan) {
  const used = new Set(activeCards(plan).map((c) => plan.evidence.get(c.id)?.lane));
  const dir = join(ctx.root, ctx.config.workflow.worktreeDir);
  for (const d of isDir(dir) ? readdirSync(dir) : []) {
    try {
      used.add(JSON.parse(readFileSync(join(dir, d, LANE_FILE), "utf8")).lane);
    } catch {
      // no label = no reserved number
    }
  }
  for (let n = 1; n <= codeCap(ctx.config); n++) if (!used.has(n)) return n;
  return null;
}

/** Parallel-set check for one card: touch overlap · lane caps · solo paths — ok = null. */
function parallelBlock(plan, id, root) {
  const card = plan.cards.get(id);
  const m = plan.milestones.find((x) => x.id === card?.milestone);
  if (!card || !m) return null;
  const evidence = new Map(plan.evidence);
  evidence.delete(id);
  // a side card starts only in capacity the active milestones leave free: walk their startable cards first (rules 6-7: caps count every milestone)
  const walk = isSideCard(plan, id) ? { id: "side", cards: [...activeMilestones(plan).flatMap((x) => x.cards), id] } : { ...m, cards: [id] };
  const held = { ...plan, evidence };
  const r = pickParallel(held, walk, machineRoom(held, root));
  const all = [...r.parallel.code, ...r.parallel.main, ...r.watch];
  return all.includes(id) ? null : (r.skipped[0]?.reason ?? r.blocked ?? "not allowed by the parallel rules");
}

/** Write evidence + regenerate state files, then commit just these files. On failure, restore every byte. */
function commitPlanFiles(ctx, id, message, write) {
  const root = ctx.root;
  const files = [evidencePath(id), STATE_FILE, MIRROR_FILE];
  const saved = files.map((f) => readOrNull(root, f));
  try {
    write();
    writeGenerated(root, loadPlan(root, ctx.config));
    gitWrite(root, ["add", "--", ...files.filter((f) => existsSync(join(root, f)) || showFile(root, "HEAD", f) !== null)]);
    gitWrite(root, ["commit", "--only", "-m", message, "--", ...files]);
  } catch (e) {
    files.forEach((f, i) => {
      if (saved[i] === null) rmSync(join(root, f), { force: true });
      else writeFileSync(join(root, f), saved[i]);
    });
    for (const f of files) {
      try {
        gitWrite(root, ["add", "--", f]);
      } catch {
        // never indexed
      }
    }
    throw e;
  }
}

/** Spec owner-progress rule 14: a restart keeps what the old run cost — starts, verify runs and merge runs survive in the new evidence. */
function carryCounters(prev, restart) {
  if (!restart || !prev) return {};
  const before = { starts: (prev.before?.starts ?? 0) + 1, attempts: (prev.before?.attempts ?? 0) + (prev.attempts ?? 0) };
  return { before, ...(prev.merges ? { merges: prev.merges } : {}) };
}

const decisionMarker = (ev) => previouslyOptedIn(ev) ? { decisionRecorded: true } : {};

/** B-140: the evidence of `id` as its file holds it. `plan.evidence` holds a copy without a wrong-shaped `started` or `verified`; every write-back starts from this one, so such a field is never erased by a write. */
const evidenceAsRead = (plan, ev) => plan.evidenceRaw?.get(ev.id) ?? ev;

/** The evidence with `merges` set, placed right after `lane` so a git merge of the lane's own evidence edits does not clash with it. */
function withMerges(ev, n) {
  const out = {};
  for (const [k, v] of Object.entries(ev)) {
    if (k === "merges") continue;
    out[k] = v;
    if (k === "lane") out.merges = n;
  }
  if (!("merges" in out)) out.merges = n;
  return out;
}

function openLane(ctx, plan, card, restart) {
  const root = ctx.root;
  const { worktreeDir, branchPrefix } = ctx.config.workflow;
  const id = card.id;
  if (!isMainFolder(root)) throw new TaskError("--worktree runs in the main folder only");
  const pending = changedSince(root, "HEAD").filter(isPlanFile);
  if (pending.length) throw new TaskError(`plan files are not committed — commit them before opening a lane: ${list(pending)}`);
  const branch = `${branchPrefix}${id}`;
  const worktree = `${worktreeDir}/${id}`;
  if (resolveCommit(root, `refs/heads/${branch}`)) throw new TaskError(`branch ${branch} already exists`);
  if (existsSync(join(root, worktree))) throw new TaskError(`folder ${worktree} already exists`);
  const lane = freeLane(ctx, plan);
  if (!lane) throw new TaskError(`no free lane number (1–${codeCap(ctx.config)}) — see the folders under ${worktreeDir}/`);
  const head = resolveCommit(root, "HEAD");
  if (!head) throw new TaskError("the repo has no commit yet");
  try {
    gitWrite(root, ["worktree", "add", "-b", branch, worktree, head]); // step 1
  } catch (e) {
    throw new TaskError(`step 1: creating the worktree failed (nothing changed): ${errText(e)}`);
  }
  const prev = plan.evidence.get(id);
  const ev = { id, milestone: card.milestone, status: "in_progress", started: { at: nowIso(ctx), base: head, dirty: {}, effort: startEffort(ctx.config, card), ...startPairing(ctx.config, plan, card) }, attempts: 0, ...carryCounters(prev, restart), ...decisionMarker(prev), lane, branch, worktree };
  try {
    commitPlanFiles(ctx, id, `chore(plan): start ${id} lane ${lane} (task:start --worktree)`, () => writeJson(root, evidencePath(id), ev)); // step 2
  } catch (e) {
    try {
      gitWrite(root, ["worktree", "remove", "--force", worktree]);
      gitWrite(root, ["branch", "-D", branch]);
    } catch (undo) {
      throw new TaskError(`step 2: committing evidence failed (${errText(e)}) and undo was incomplete: ${errText(undo)} — check ${worktree} and branch ${branch}`);
    }
    throw new TaskError(`step 2: committing evidence failed — undone (no branch · no worktree · no changed files): ${errText(e)}`);
  }
  finishLane(ctx, ev);
  return ev;
}

/**
 * Steps 3–5 — repeatable, no extra commits, never overwrite work in the worktree.
 * `opts.sync` false (a paused lane, docs/specs/pause-resume.md rule 6): step 3 is skipped — the lane branch keeps its own commits and is never moved by the pause commit in the main folder.
 * `opts.reopened`: a failure says the worktree is back but the step failed (not "started").
 */
function finishLane(ctx, ev, opts = {}) {
  const root = ctx.root;
  const dir = join(root, ev.worktree);
  let step = 3;
  try {
    if (opts.sync !== false) {
      const commit = lastCommitOf(root, evidencePath(ev.id));
      if (!commit) throw new Error("no commit of the evidence in the main folder");
      if (!isAncestor(dir, commit, "HEAD")) gitWrite(dir, ["merge", "--ff-only", commit]);
    }
    step = 4;
    if (!existsSync(join(dir, LANE_FILE))) writeFileSync(join(dir, LANE_FILE), `${JSON.stringify({ card: ev.id, lane: ev.lane })}\n`);
    copyLaneEnv(ctx, dir);
    step = 5;
    const install = ctx.install === undefined ? ctx.config.workflow.laneInstall : ctx.install;
    if (install) {
      const r = ctx.runSync ? ctx.runSync(install, dir) : null;
      if (r && r !== 0) throw new Error(`${install} exited ${r}`);
    }
  } catch (e) {
    if (opts.reopened) throw new StartIncomplete(`${ev.id}: worktree ${ev.worktree} reopened on branch ${ev.branch} but step ${step} failed: ${errText(e)} — it is still marked paused; fix it, then run ${cmd(ctx.config, "task:resume")} again`);
    throw new StartIncomplete(`${ev.id} started (evidence committed · lane ${ev.lane}) but step ${step} failed: ${errText(e)} — fix it, then run ${cmd(ctx.config, "task:start", `${ev.id} --worktree --resume`)}`);
  }
}

/**
 * docs/specs/lane-sync.md rules 5-6: `workflow.laneEnv.from` (tracked, secret-free, checked again now) becomes `to` in the lane before the install step.
 * `to` must be ignored by git, so the copy can never be committed; nothing copies it back (rule 7).
 */
function laneEnvTarget(ctx) {
  const env = ctx.config.workflow.laneEnv;
  if (!env) return null;
  const bad = laneEnvProblem(ctx.root, env, ctx.config, { cache: false });
  if (bad) throw new TaskError(bad);
  try {
    git(ctx.root, ["check-ignore", "-q", "--", env.to]);
  } catch {
    throw new TaskError(`workflow.laneEnv.to ${env.to} is not ignored by git — add it to .gitignore (a lane's test env must never be committed)`);
  }
  return env;
}

function copyLaneEnv(ctx, dir) {
  const env = laneEnvTarget(ctx);
  if (!env) return;
  const bytes = readInside(ctx.root, env.from);
  const dest = join(dir, env.to);
  let st = null;
  try {
    st = lstatSync(dest); // lstat: a broken symlink exists too
  } catch {
    // not there yet
  }
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) throw new TaskError(`${env.to} in the lane is a link or not a file — not touched`);
    if (st.nlink > 1) throw new TaskError(`${env.to} in the lane is a hard link — not touched`);
    if (!readFileSync(dest).equals(bytes)) {
      ctx.log?.(`  ! ${env.to} in the lane differs from ${env.from} — kept as it is (delete it and run --resume to copy again)`);
      return;
    }
    return;
  }
  writeFileSync(dest, bytes, { flag: "wx" }); // wx never follows a link
}

/**
 * docs/specs/pause-resume.md rules 3 and 6: a lane's worktree path comes from the evidence, so it must stay inside `workflow.worktreeDir` —
 * relative, no `..`, below the folder, and neither the folder nor its parent a link that leads out. null = fine.
 */
export function laneDirProblem(root, config, worktree) {
  const base = config.workflow.worktreeDir;
  if (typeof worktree !== "string" || !worktree) return "the evidence names no worktree";
  const parts = worktree.split(/[\\/]/);
  if (isAbsolute(worktree) || parts.includes("..") || parts.includes("")) return `${worktree} is not a path inside ${base}`;
  const rel = normalize(worktree).split(sep).join("/");
  if (!rel.startsWith(`${normalize(base).split(sep).join("/")}/`)) return `${worktree} is not a path inside ${base}`;
  const abs = join(root, rel);
  try {
    if (lstatSync(abs).isSymbolicLink()) return `${worktree} is a link — not touched`;
    const parent = realpathSync(dirname(abs));
    const inside = realpathSync(join(root, base));
    if (parent !== inside && !parent.startsWith(`${inside}${sep}`)) return `${worktree} resolves outside ${base}`;
  } catch {
    // the folder does not exist (yet): nothing to follow
  }
  return null;
}

/** Rule 6: the evidence without `paused` — the key is written last, so removing it gives back the bytes the lane started with. */
function clearPaused(ctx, id) {
  const plan = loadPlan(ctx.root, ctx.config);
  const ev = plan.evidence.get(id);
  if (!ev) return;
  const raw = { ...evidenceAsRead(plan, ev) };
  delete raw.paused;
  commitPlanFiles(ctx, id, `chore(plan): resume ${id} lane ${ev.lane} (task:resume)`, () => writeJson(ctx.root, evidencePath(id), raw));
}

function resumeLane(ctx, id) {
  if (!isMainFolder(ctx.root)) throw new TaskError("--worktree runs in the main folder only");
  const plan = loadPlan(ctx.root, ctx.config);
  requireValid(plan);
  const card = requireCard(plan, id);
  const hold = discoveryHold(plan, card);
  if (hold) throw new TaskError(`${id} · ${hold}`);
  const ev = plan.evidence.get(id);
  if (!ev?.lane || !ev.branch || !ev.worktree || ev.status === "done") throw new TaskError(`${id} is not a started, unfinished lane card — --resume is for a --worktree start that failed at steps 3–5`);
  const paused = typeof ev.paused === "string";
  if (paused) {
    const bad = laneDirProblem(ctx.root, ctx.config, ev.worktree);
    if (bad) throw new TaskError(`${id}: ${bad} — nothing reopened`);
    if (ev.branch !== `${ctx.config.workflow.branchPrefix}${id}`) throw new TaskError(`${id}: branch ${ev.branch} is not ${ctx.config.workflow.branchPrefix}${id} — nothing reopened`);
    if (!resolveCommit(ctx.root, `refs/heads/${ev.branch}`)) throw new TaskError(`${id}: branch ${ev.branch} is gone — nothing reopened (its work is not in this repository: the owner decides, ${cmd(ctx.config, "task:abandon", id)} or restore the branch)`);
    const pending = changedSince(ctx.root, "HEAD").filter(isPlanFile);
    if (pending.length) throw new TaskError(`plan files are not committed — commit them before resuming a lane: ${list(pending)}`);
    const dir = join(ctx.root, ev.worktree);
    if (existsSync(dir)) {
      if (currentBranch(dir) !== ev.branch) throw new TaskError(`${id}: ${ev.worktree} exists but is not on branch ${ev.branch} — not touched`);
    } else {
      gitWrite(ctx.root, ["worktree", "prune"]); // a folder deleted by hand is still in git's list and would refuse the add
      gitWrite(ctx.root, ["worktree", "add", ev.worktree, ev.branch]); // the branch and its commits come back as they were
    }
    finishLane(ctx, ev, { sync: false, reopened: true });
    clearPaused(ctx, id);
    return ev;
  }
  if (!existsSync(join(ctx.root, ev.worktree))) {
    if (resolveCommit(ctx.root, `refs/heads/${ev.branch}`)) {
      throw new TaskError(`branch ${ev.branch} exists but folder ${ev.worktree} does not — open it yourself (git worktree add ${ev.worktree} ${ev.branch}) and --resume again, or ${cmd(ctx.config, "task:abandon", id)}`);
    }
    gitWrite(ctx.root, ["worktree", "add", "-b", ev.branch, ev.worktree, ev.started.base]);
  }
  finishLane(ctx, ev);
  return ev;
}

// ── start / abandon ─────────────────────────────────────────────────────────

/** Spec parallel-sessions rule 9: a command that commits or moves the main folder's branch waits while `task:merge` holds the lock. */
export function refuseWhileMerging(ctx) {
  const why = lockedWhy(ctx.root);
  if (why) throw new TaskError(why);
}

/**
 * @param {{base?:string, restart?:boolean, worktree?:boolean, resume?:boolean}} opts
 */
export function startCard(ctx, id, opts = {}) {
  refuseInLane(ctx, "task:start");
  refuseWhileMerging(ctx);
  if (opts.resume && !opts.worktree) throw new TaskError("--resume only works with --worktree");
  if (opts.worktree && opts.base) throw new TaskError("--worktree cannot be combined with --base (a lane starts at the main folder's HEAD)");
  if (opts.worktree && !ctx.config.workflow.worktrees) throw new TaskError("worktree lanes are turned off in saf.config.json (workflow.worktrees)");
  if (opts.resume) return resumeLane(ctx, id);
  const plan = loadPlan(ctx.root, ctx.config);
  const card = requireCard(plan, id);
  const wantLane = opts.worktree && !card.watch; // spec self-driving rule 2: a watch card never opens a worktree — it starts in the main folder
  if (opts.worktree && card.watch) ctx.log?.(`${id} is a watch card — started in the main folder, no worktree`);
  requireLiveOrders(ctx, plan, card);
  requireValid(plan);
  const lintText = textFor(ctx.config.people.docLanguage).lint; // spec card-lint rule 13: the card's lint runs first — an error refuses, nothing is written
  const found = lintPlan(plan, [id], lintIo(ctx.root));
  if (found.errors) throw new TaskError(lintText.startRefused(id, found.findings.map(lintLine), cmd(ctx.config, "task:lint", id)));
  const m = plan.milestones.find((x) => x.id === card.milestone);
  const side = m?.status !== "active" && isSideCard(plan, id);
  const ask = card.added ? budgetAsk(plan, card.milestone) : null; // spec owner-progress rule 5: an added card waits for the owner's answer
  if (ask) throw new TaskError(ask);
  const slice = sliceAsk(plan, card.milestone); // spec owner-progress rule 10: the milestone waits for the owner's look
  if (slice) throw new TaskError(`✗ ${slice}`);
  if (m?.status !== "active" && !side) {
    const hint = m?.status === "planned" ? ` and ${id} is not in its side_cards` : "";
    const now = activeMilestones(plan).map((x) => x.id);
    // rule 3: with exactly one active milestone the words are today's; the list comes only when none or several are active
    const tail = now.length === 1 ? "only cards of the active milestone or side cards can start" : `only cards of an active milestone or side cards can start (${now.length ? `active milestones now: ${now.join(", ")}` : "no milestone is active now"})`;
    throw new TaskError(`${id} belongs to ${card.milestone}, which is not status: active${hint} — ${tail}`);
  }
  if (side && !opts.restart && !card.watch) {
    const running = activeSideCards(plan).filter((c) => c.id !== id && !c.watch);
    if (running.length >= sideLaneMax(plan)) throw new TaskError(`side lanes are full (${sideLaneMax(plan)} at a time${ctx.config.workflow.localKeys?.includes("workflow.sideLanes.max") ? `, this machine: ${LOCAL_CONFIG_FILE}` : ""}): ${running.map((c) => c.id).join(", ")} in progress — pass or abandon it first`);
  }
  const hold = discoveryHold(plan, card);
  if (hold) throw new TaskError(`${id} · ${hold}`);
  if (card.decisionOutput === undefined && previouslyOptedIn(plan.evidence.get(id))) {
    throw new TaskError(`${id} · ${discoveryText(ctx.config.people.docLanguage).holdDeclaration}`);
  }
  if (card.decisionOutput !== undefined) {
    for (const file of card.output) {
      const error = decisionPathError(ctx.root, outputPath(file));
      if (error && error.problem !== "missing") {
        const guidance = error.problem === "outside"
          ? textFor(ctx.config.people.docLanguage).output.outside(file)
          : discoveryErrorLine({ ...error, field: file === card.decisionOutput ? "decision_output" : "output" }, ctx.config.people.docLanguage);
        throw new TaskError(`${id} · ${guidance}`);
      }
    }
  }
  const status = cardStatus(plan, id);
  if (status !== "todo" && !opts.restart) {
    throw new TaskError(
      status === "done"
        ? `${id} already passed — use --restart to do it again`
        : `${id} already started (${verifySummary(plan, plan.evidence.get(id))}) — continue and run ${cmd(ctx.config, "task:verify", id)} · start counting again with --restart`,
    );
  }
  const prev = plan.evidence.get(id);
  if (prev?.lane && prev.status !== "done" && !wantLane) throw new TaskError(`${id} is a lane ${prev.lane} card (worktree ${prev.worktree ?? "-"}) — verify it in that worktree`);
  const unmet = card.depends.filter((d) => !isDone(cardStatus(plan, d)));
  if (unmet.length) throw new TaskError(`${id} waits for ${unmet.join(", ")} to pass`);
  const others = wantLane || card.watch ? [] : activeCards(plan).filter((c) => c.id !== id && !c.watch && !plan.evidence.get(c.id)?.lane && c.repo === card.repo);
  if (others.length) {
    throw new TaskError(`card ${others.map((c) => c.id).join(", ")} started but has not passed — pass it or ${cmd(ctx.config, "task:abandon", "<id>")} first (one folder works one card at a time, otherwise files cannot be attributed)`);
  }
  if (wantLane && (laneOf(plan, card) !== "code" || card.repo !== ROOT_REPO)) throw new TaskError(`--worktree is for code-lane cards of the root repo only (${id} role: ${card.role || "-"}, repo: ${card.repo})`);
  const block = parallelBlock(plan, id, ctx.root);
  if (block) throw new TaskError(`${id} cannot start next to the cards in progress — ${block}`);
  const warn = () => {
    // printed after every refusal, so "the card starts" is true when the warnings show
    if (!found.findings.length) return;
    ctx.log?.(lintText.startWarn(cmd(ctx.config, "task:lint", id)));
    for (const f of found.findings) ctx.log?.(`  ${lintLine(f)}`);
  };
  const tasteLine = () => (card.taste ? ctx.log?.(textFor(ctx.config.people.docLanguage).stop.taste(cmd(ctx.config, "task:approve", `${id} --files … --pick …`))) : undefined);
  if (wantLane) {
    laneEnvTarget(ctx); // rule 6: refuse before anything is created
    const opened = openLane(ctx, plan, card, opts.restart);
    warn();
    warnMissingStrong(ctx, opened);
    tasteLine();
    return opened;
  }
  let base;
  let dirty;
  if (opts.base) {
    base = resolveCommit(ctx.root, opts.base);
    if (!base) throw new TaskError(`no commit "${opts.base}"`);
    dirty = {};
  } else {
    base = resolveCommit(ctx.root, "HEAD");
    if (!base) throw new TaskError("the repo has no commit yet — commit first (git add -A && git commit)");
    dirty = dirtySnapshot(ctx.root);
  }
  const ev = { id, milestone: card.milestone, status: "in_progress", started: { at: nowIso(ctx), base, dirty, effort: startEffort(ctx.config, card), ...startPairing(ctx.config, plan, card) }, attempts: 0, ...carryCounters(prev, opts.restart), ...decisionMarker(prev) };
  if (card.repo !== ROOT_REPO) {
    const sub = join(ctx.root, card.repo);
    if (!submoduleReady(ctx.root, card.repo)) throw new TaskError(`submodule ${card.repo} is not checked out (git submodule update --init ${card.repo})`);
    const repoBase = resolveCommit(sub, "HEAD");
    if (!repoBase) throw new TaskError(`submodule ${card.repo} has no commit`);
    ev.started.repoBase = repoBase;
    ev.started.repoDirty = dirtySnapshot(sub);
  }
  writeJson(ctx.root, evidencePath(id), ev);
  writeGenerated(ctx.root, loadPlan(ctx.root, ctx.config));
  warn();
  warnMissingStrong(ctx, ev);
  tasteLine();
  return ev;
}

/** Give up an unfinished card (evidence removed → "not started"). Lane worktree and branch are kept for a human to decide. */
export function abandonCard(ctx, id) {
  refuseInLane(ctx, "task:abandon");
  refuseWhileMerging(ctx);
  const plan = loadPlan(ctx.root, ctx.config);
  requireCard(plan, id);
  const status = cardStatus(plan, id);
  if (status === "todo") throw new TaskError(`${id} has not started`);
  if (status === "done") throw new TaskError(`${id} already passed — cannot abandon (use ${cmd(ctx.config, "task:start", `${id} --restart`)} to redo it)`);
  const ev = plan.evidence.get(id);
  const reset = () => {
    if (previouslyOptedIn(ev)) writeJson(ctx.root, evidencePath(id), { id, milestone: ev.milestone, status: "todo", ...decisionMarker(ev) });
    else rmSync(join(ctx.root, evidencePath(id)));
  };
  if (!ev?.lane) {
    reset();
    writeGenerated(ctx.root, loadPlan(ctx.root, ctx.config));
    return null;
  }
  const pending = changedSince(ctx.root, "HEAD").filter(isPlanFile);
  if (pending.length) throw new TaskError(`plan files are not committed — commit before abandoning a lane: ${list(pending)}`);
  const branch = ev.branch ?? `${ctx.config.workflow.branchPrefix}${id}`;
  const worktree = ev.worktree ?? `${ctx.config.workflow.worktreeDir}/${id}`;
  try {
    commitPlanFiles(ctx, id, `chore(plan): abandon ${id} lane ${ev.lane} (task:abandon)`, reset);
  } catch (e) {
    throw new TaskError(`committing the abandon failed — files restored: ${errText(e)}`);
  }
  const unmerged = resolveCommit(ctx.root, `refs/heads/${branch}`) ? revList(ctx.root, [`HEAD..refs/heads/${branch}`]).length : null;
  return { lane: ev.lane, worktree, branch, worktreeExists: existsSync(join(ctx.root, worktree)), unmerged };
}

// ── verify ──────────────────────────────────────────────────────────────────

/** The other cards in progress in this folder (spec verify-evidence rule 4): id and the paths each one's `touch` covers. A lane card shares its folder with none. */
function otherActiveCards(ctx, card, ev, plan) {
  if (ev.lane) return [];
  const p = plan ?? loadPlan(ctx.root, ctx.config);
  return activeCards(p)
    .filter((c) => c.id !== card.id && !p.evidence.get(c.id)?.lane)
    .map((c) => ({ id: c.id, res: [...c.touch.map((g) => globToRegExp(toGlob(g))), ...(c.repo === ROOT_REPO ? [] : [globToRegExp(c.repo), globToRegExp(`${c.repo}/**`)])] }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Files the card really changed, compared with touch / dont_touch (spec verify-evidence rules 1-4).
 * `ignored` = files that changed but are not this card's (`during-run` · `plan-only` · `other-card`), `overlap` = files in the
 * card's touch and in the touch of another card in progress, `raw` = every changed file before that. `opts.first` = the `raw` of
 * the list taken before the commands (rule 2); `opts.plan` = the plan already loaded.
 */
export function cardFiles(ctx, card, ev, filesBase = ev.started.base, opts = {}) {
  const root = ctx.root;
  const allowed = [...alwaysAllowed(ctx.config), card.file].map((g) => globToRegExp(g));
  const touch = card.touch.map((g) => globToRegExp(toGlob(g)));
  const dont = card.dontTouch.map((g) => globToRegExp(toGlob(g)));
  const inTouch = (f) => touch.some((re) => re.test(f));
  const hashes = {};
  const raw = [];
  const consider = (f, hash, before) => {
    if (allowed.some((re) => re.test(f))) return;
    if (before === hash) return; // dirty before the card started and untouched since → not this card's
    raw.push(f);
    hashes[f] = hash;
  };
  for (const f of changedSince(root, filesBase)) consider(f, unsafeDecisionChange(root, opts.safetyCard ?? card, f) ? "unreadable" : fileHash(root, f), ev.started.dirty[f]);
  if (card.repo !== ROOT_REPO && ev.started.repoBase && submoduleReady(root, card.repo)) {
    const sub = join(root, card.repo);
    for (const f of changedSince(sub, ev.started.repoBase)) consider(`${card.repo}/${f}`, fileHash(sub, f), ev.started.repoDirty?.[f]);
  }
  raw.sort();
  const others = otherActiveCards(ctx, card, ev, opts.plan);
  const shared = (ctx.config.workflow.sharedAppend ?? []).map((g) => globToRegExp(g));
  const planCandidates = raw.filter((f) => !inTouch(f) && !others.some((o) => o.res.some((re) => re.test(f))) && isPlanPath(f) && !opts.first?.includes(f));
  const committed = new Set(raw.filter((f) => !inTouch(f) && isPlanPath(f)));
  const uncommitted = committed.size ? new Set(changedSince(root, "HEAD")) : new Set();
  const history = commitsTouching(root, filesBase, [...committed].filter((f) => !uncommitted.has(f)));
  const changed = [];
  const ignored = [];
  const overlap = [];
  const ignore = (file, reason, more = {}) => ignored.push({ file, reason, ...more, hash: hashes[file] });
  for (const f of raw) {
    const other = others.find((o) => o.res.some((re) => re.test(f)));
    if (inTouch(f)) {
      if (other && !shared.some((re) => re.test(f))) overlap.push({ file: f, card: other.id });
    } else if (other) {
      ignore(f, "other-card", { card: other.id });
      continue;
    } else if (isPlanPath(f)) {
      const theirs = history.get(f) ?? [];
      if (opts.first && planCandidates.includes(f)) {
        ignore(f, "during-run");
        continue;
      }
      if (!uncommitted.has(f) && theirs.length && theirs.every((c) => !c.files.some(inTouch))) {
        ignore(f, "plan-only", { commits: theirs.map((c) => c.id) });
        continue;
      }
    }
    changed.push(f);
  }
  const counted = Object.fromEntries(changed.map((f) => [f, hashes[f]]));
  return {
    changed,
    outside: changed.filter((f) => !inTouch(f)),
    forbidden: changed.filter((f) => dont.some((re) => re.test(f))),
    hashes: counted,
    ignored,
    overlap,
    raw,
  };
}

/** `verified.files` as stored: the counted files; `overlap` only when there is one, so evidence of a card without it is as before. */
const filesRecord = (files) => ({ changed: files.changed, outside: files.outside, forbidden: files.forbidden, hashes: files.hashes, ...(files.overlap.length ? { overlap: files.overlap } : {}) });
// A replaced parent can itself appear in Git's changed paths. Neither that entry nor the
// result behind it may be hashed by the general file and approval checks.
const outputPath = (file) => normalize(file).split(sep).join("/");
const pathKey = (file) => process.platform === "win32" ? outputPath(file).toLowerCase() : outputPath(file);

function unsafeDecisionChange(root, card, file) {
  if (!card.decisionOutput) return false;
  const path = pathKey(file);
  return card.output.some((output) => {
    const key = pathKey(output);
    if (path !== key && !key.startsWith(`${path}/`)) return false;
    const error = decisionPathError(root, outputPath(output));
    return error !== null && error.problem !== "missing";
  });
}

function outputChecksAfterCommands(root, card) {
  let current;
  try {
    const raw = readInside(root, card.file);
    if (raw) current = parseCard(raw.toString("utf8"), card.file).card;
  } catch {
    // An unreadable declaration must not certify a result from the old card.
  }
  const safetyCard = current?.decisionOutput || card.decisionOutput
    ? { ...card, decisionOutput: card.decisionOutput || current.decisionOutput, output: [...card.output, ...(current?.output ?? [])] }
    : card;
  if (card.kind !== "discovery" && current?.kind !== "discovery" && current?.decisionOutput === undefined) {
    return { safetyCard, outputs: [] };
  }
  const changed = (field, file) => ({ safetyCard, outputs: [{ field, file, problem: "changed" }] });
  if (current?.decisionOutput !== card.decisionOutput) {
    return changed("decision_output", current?.decisionOutput || card.decisionOutput || card.file);
  }
  if (current?.kind !== card.kind || JSON.stringify(current.output) !== JSON.stringify(card.output)) {
    return changed("output", card.file);
  }
  const checked = readDiscoveryDecision(root, current);
  return {
    safetyCard,
    decision: checked.decision,
    outputs: [
      ...outputProblems(root, current),
      ...checked.errors.map((error) => ({ file: current.decisionOutput, ...error })),
    ],
  };
}

/** Spec sdlc-artifacts rule 6: the `output` files of a discovery card that are missing, empty or not inside the project → [{ file, problem }], one per file; none for a build card. */
export function outputProblems(root, card) {
  if (card.kind !== "discovery") return [];
  return card.output.flatMap((file) => {
    const path = normalize(file);
    if (card.decisionOutput && pathKey(file) === pathKey(card.decisionOutput)) return [];
    if (path.split(sep)[0] === ".." || isAbsolute(path)) return [{ file, problem: "outside" }];
    if (card.decisionOutput !== undefined) {
      const { error, bytes } = readDiscoveryOutput(root, outputPath(file));
      if (error && ["missing", "outside"].includes(error.problem)) return [{ file, problem: error.problem }];
      if (error) return [{ file, field: "output", problem: error.problem }];
      return bytes.toString("utf8").trim() ? [] : [{ file, problem: "empty" }];
    }
    if (!existsSync(join(root, path)) || !statSync(join(root, path)).isFile()) return [{ file, problem: "missing" }];
    return readFileSync(join(root, path), "utf8").trim() ? [] : [{ file, problem: "empty" }];
  });
}

/** `verified.ignored` as stored, only when a file was left out. */
const ignoredRecord = (files) => (files.ignored.length ? { ignored: files.ignored } : {});

/** Prints the files that are not counted and the overlaps (spec verify-evidence rules 2-4). */
function logFileNotes(ctx, files, seen = []) {
  const t = textFor(ctx.config.people.docLanguage);
  for (const x of files.ignored.filter((y) => !seen.some((z) => z.file === y.file && z.reason === y.reason))) {
    if (x.reason === "during-run") ctx.log?.(t.notCounted.duringRun(x.file));
    else if (x.reason === "plan-only") ctx.log?.(t.notCounted.planOnly(x.file, x.commits.map((c) => c.slice(0, 7))));
    else ctx.log?.(t.notCounted.otherCard(x.file, x.card));
  }
  for (const x of files.overlap) ctx.log?.(t.overlap(x.file, x.card));
}

/** Paths that count as test files for the size cap, besides the test-file names scenarios.mjs knows (data, not logic). */
const TEST_DIR = /(?:^|\/)(?:tests?|__tests__)\//;
const isTestPath = (f) => isTestFile(f) || TEST_DIR.test(f);

/**
 * Changed lines (added + removed) of the card's files, code and test apart, against the caps of its counted size
 * (docs/specs/card-sizes.md rule 5): `stop` = HARD_STOP_FACTOR × cap, `over` = kinds above the cap, `stopped` = above the stop.
 */
export function cardSize(ctx, card, files, filesBase, safetyCard = card) {
  const stats = lineStats(ctx.root, filesBase, files.changed.filter((f) => !unsafeDecisionChange(ctx.root, safetyCard, f)));
  const lines = { code: 0, test: 0 };
  for (const f of files.changed) lines[isTestPath(f) ? "test" : "code"] += stats[f] ?? 0;
  const { size, note } = countedSize(card);
  const caps = { code: ctx.config.workflow.sizes[size], test: ctx.config.workflow.testCaps[size] };
  const part = (k) => ({ lines: lines[k], cap: caps[k], stop: caps[k] * HARD_STOP_FACTOR });
  const out = { size, ...(note ? { note } : {}), code: part("code"), test: part("test") };
  return { ...out, over: KINDS.filter((k) => out[k].lines > out[k].cap), stopped: KINDS.filter((k) => out[k].lines > out[k].stop) };
}

const KINDS = ["code", "test"];
const sizeWarning = (id, s) => `  ⚠ ${id} is over the size cap (${s.size}): ${s.over.map((k) => `${k} ${s[k].lines} > ${s[k].cap}`).join(" · ")} changed lines — not a failure up to ${HARD_STOP_FACTOR} × the cap; the reviewer decides (or the designer splits the card)`;
/** Rule 7: the hard-stop line; `after` = counted again after the commands ran. */
export const sizeStopLine = (id, s, after = false) => `  ✗ ${id} is over the hard stop (${s.size}): ${s.stopped.map((k) => `${k} ${s[k].lines} > ${s[k].stop}`).join(" · ")} changed lines (${HARD_STOP_FACTOR} × the cap) — ${after ? "the card fails" : "no command ran"}; the designer splits the card`;

export function cardScenarios(root, ids) {
  if (!ids.length) return { required: [], missing: [] };
  const files = listRepoFiles(root).filter(isTestFile);
  const hits = findScenarioTests(files, (f) => readFileSync(join(root, f), "utf8"), ids);
  return { required: ids, missing: ids.filter((id) => !hits.get(id)?.length) };
}

async function runAll(ctx, cmds, keep = []) {
  const out = [];
  const keepDefault = ctx.config.workflow.keepDefault ?? []; // rule 4 of fix-rounds: added to every command's keep patterns
  const infra = ctx.config.workflow.infraErrors ?? []; // rule 6: matched against every line of a command's output
  for (const c of cmds) {
    ctx.log?.(`▶ ${c}`);
    const r = await ctx.run(c, keep.length || keepDefault.length || infra.length ? { keep, keepDefault, infra } : undefined);
    if (r.exit === 0) ctx.log?.(`  ✓ passed (${seconds(r.ms)})`);
    else ctx.log?.([`  ✗ exit ${r.exit} (${seconds(r.ms)})`, ...r.tail.map((l) => `    │ ${l}`)].join("\n"));
    out.push(r);
  }
  return out;
}

/** Base to count lane files from: started.base, or — after main was merged into the lane — the merge base with main. */
export function laneFilesBase(root, ev) {
  if (!isAncestor(root, ev.started.base, "HEAD")) throw new TaskError(`started.base is not an ancestor of the lane HEAD — abandon the lane and open a new one`);
  const main = mainWorktreeHead(root);
  if (!main) return ev.started.base;
  const mb = mergeBase(root, "HEAD", main);
  if (mb && mb !== ev.started.base && isAncestor(root, ev.started.base, mb)) return mb;
  return ev.started.base;
}

/** Why no targeted run is possible (test-mode rule 13): the command is missing, lacks the placeholder, or there are no files. */
function fallbackReason(config, files) {
  const template = (config.stack?.commands?.testFiles ?? "").trim();
  if (!template) return "no stack.commands.testFiles command";
  if (!template.includes(FILES_PLACEHOLDER)) return `stack.commands.testFiles has no ${FILES_PLACEHOLDER} placeholder`;
  return "no targeted test files";
}

/**
 * Which commands verify runs (spec test-mode rules 9-14): full-suite criteria are replaced by one targeted run when the
 * mode defers them and a targeted run is possible; otherwise every criterion runs and `targeted.fallback` says why.
 */
function planVerifyRun(ctx, card, ev, filesBase, inLane, first) {
  const full = card.criteria.filter((c) => isFullSuite(ctx.config, c));
  if (!full.length || !defersAtVerify(ctx.config, inLane)) return { run: card.criteria, deferred: [], targeted: null };
  // files are listed before the run, so the selection uses the card's real changes
  const files = targetedFiles(ctx.root, card, first.changed);
  const command = targetedCommand(ctx.config, files);
  if (!command) return { run: card.criteria, deferred: [], targeted: { fallback: fallbackReason(ctx.config, files) } };
  return { run: [...card.criteria.filter((c) => !full.includes(c)), command], deferred: full, targeted: { files } };
}

/**
 * Rule 21: a passed self-fix card closes its friction entry as fixed in the main folder's log. Never throws, whatever the log
 * does (refuses the line, cannot be read or written) — the evidence and the merge are already done, so the failure is
 * reported and the card result stands. An entry already fixed by this card (verify again after a failed review) is left alone.
 */
function closeSelfFix(ctx, plan, card) {
  if (!card.selfFix) return;
  try {
    const entry = readFriction(ctx.root).entries.find((e) => e.id === card.selfFix);
    if (entry?.status === "fixed" && entry.closes[entry.closes.length - 1]?.ref === card.id) return;
    const today = formatTime(nowIso(ctx), ctx.config.people.timeZone).slice(0, 10);
    appendClose(ctx.root, card.selfFix, "fixed", card.id, { today, cards: (x) => plan.cards.has(x) });
    ctx.log?.(`  ${card.selfFix} → fixed (${card.id}) in ${FRICTION_FILE} — not committed`);
  } catch (e) {
    ctx.log?.(`  ! ${card.selfFix} was not closed as fixed: ${errText(e)}`);
  }
}

/** Records a failed attempt before any command ran; `extra` is added to `verified` (the size stop and the approvals check use it). */
function failBeforeCommands(ctx, lane, ev, card, size, files, head, extra = {}) {
  const { quick, ...more } = extra;
  if (quick) return writeRound(ctx, lane, ev, { at: nowIso(ctx), head, pass: false, commands: [], files: filesRecord(files), ...ignoredRecord(files), size, ...more }, { quick: true });
  extra = more;
  const { reviewFailed: _reopened, ...kept } = withoutRound(ev);
  const scenarios = cardScenarios(ctx.root, card.scenarios);
  const mode = { mode: ctx.config.workflow.testMode ?? null, source: ctx.config.workflow.testModeSource ?? null };
  const next = { ...kept, ...decisionMarker(ev), status: "failed", attempts: ev.attempts + 1, verified: { at: nowIso(ctx), head, pass: false, commands: [], files: filesRecord(files), ...ignoredRecord(files), scenarios, size, testMode: mode, ...extra } };
  writeJson(ctx.root, evidencePath(ev.id), next);
  if (!lane) writeGenerated(ctx.root, loadPlan(ctx.root, ctx.config));
  return next;
}

/** Rule 7: the size is above a hard stop before any command — no command runs, the attempt is recorded as failed. */
function stopCard(ctx, lane, ev, card, size, files, head, extra) {
  ctx.log?.(sizeStopLine(ev.id, size));
  return failBeforeCommands(ctx, lane, ev, card, size, files, head, extra);
}

/** Rule 2 of verify-evidence (fail fast): a file already counted against the card before any command ran — no command runs, the attempt is recorded as failed. */
function filesStop(ctx, lane, ev, card, size, files, head, extra) {
  ctx.log?.(textFor(ctx.config.people.docLanguage).filesStop(ev.id, new Set([...files.outside, ...files.forbidden, ...files.overlap.map((x) => x.file)]).size));
  return failBeforeCommands(ctx, lane, ev, card, size, files, head, extra);
}

/** The approval lines of a changed approved file, one per file (docs/specs/owner-approvals.md rule 9). */
export function changedApprovalLines(ctx, hits) {
  const t = textFor(ctx.config.people.docLanguage);
  return hits.map((h) => t.approvalChanged(h.path, h.target, h.n, formatTime(h.at, ctx.config.people.timeZone).slice(0, 10), h.said, cmd(ctx.config, "task:approve", `${h.target} --files ${h.path} --said "…"`)));
}

/** Rule 9 of owner-approvals: a changed file the owner approved fails the card before any command runs. */
function approvalStop(ctx, lane, ev, card, size, files, hits, head, extra) {
  for (const l of changedApprovalLines(ctx, hits)) ctx.log?.(l);
  return failBeforeCommands(ctx, lane, ev, card, size, files, head, { ...extra, approvals: hits.map((h) => ({ path: h.path, target: h.target, n: h.n })) });
}

// ── fix rounds (docs/specs/fix-rounds.md) ───────────────────────────────────

/** The evidence without the marks of a quick or not-measured run: a verify that counts starts from this. */
const withoutRound = (ev) => {
  const { quick: _quick, infra: _infra, round: _round, ...rest } = ev;
  return rest;
};

/**
 * Records a run that is not an attempt of the card (a quick round, or a run the machine broke): `marks` (`quick: true`, `infra: <pattern>`)
 * and `round` (what ran) are added to the evidence; `status`, `attempts`, `failures` and `verified` stay as they were, so STATE.md still
 * shows the last real verify. A card that already passed (a lane verifying again) is not written.
 */
function writeRound(ctx, lane, ev, round, marks) {
  const next = { ...withoutRound(ev), ...marks, round };
  if (ev.status !== "done") writeJson(ctx.root, evidencePath(ev.id), next);
  return next;
}

/**
 * Rule 6: the first `workflow.infraErrors` pattern that the output of a failed command matches, or null. The runner matches every
 * line of the whole output as it arrives (`infra` in the command's record); a runner that does not (a test double) is matched
 * against the tail and the kept lines it returns. A pattern that does not compile matches nothing.
 */
function infraMatch(config, commands) {
  const failed = commands.filter((c) => c.exit !== 0);
  const seen = failed.find((c) => c.infra)?.infra;
  if (seen) return seen;
  const text = failed.map((c) => [...c.tail, ...(c.kept ?? [])].join("\n")).join("\n");
  return (config.workflow.infraErrors ?? []).find((p) => {
    try {
      return new RegExp(p).test(text);
    } catch {
      return false;
    }
  }) ?? null;
}

/** Rule 1: the quick round's run — the criteria with each full-suite command replaced by one targeted run over the card's changed tests, its scenario tests and the tests that read a file in its touch. */
function planQuickRun(ctx, plan, card, first) {
  const full = card.criteria.filter((c) => isFullSuite(ctx.config, c));
  if (!full.length) return { run: card.criteria, deferred: [], targeted: null };
  const files = [...new Set([...targetedFiles(ctx.root, card, first.changed), ...touchTests(plan, card, lintIo(ctx.root))])].sort();
  const command = targetedCommand(ctx.config, files);
  if (!command) throw new TaskError(textFor(ctx.config.people.docLanguage).fixRounds.quickRefused(fallbackReason(ctx.config, files)));
  return { run: [...card.criteria.filter((c) => !full.includes(c)), command], deferred: full, targeted: { files } };
}

/** Rule 5: where the marker of an interrupted verify lives — under the git common folder, so every worktree of this machine's repo sees it. */
export const interruptMarkerPath = (root) => join(commonGitDir(root), "saf", FIX_ROUNDS.marker);

/** Runs `workflow.cleanup` (never stopped by an interrupt) with `FIX_ROUNDS.cleanupTimeoutMs`; one warning line when it fails or times out. → true when it worked. */
async function runCleanup(ctx) {
  const command = String(ctx.config.workflow.cleanup ?? "").trim();
  const r = await taskRunner(ctx.root, { timeoutMs: FIX_ROUNDS.cleanupTimeoutMs, exempt: true })(command);
  if (r.exit === 0) return true;
  ctx.log?.(textFor(ctx.config.people.docLanguage).fixRounds.cleanupFailed(r.exit === 124 ? `timed out after ${FIX_ROUNDS.cleanupTimeoutMs / 1000}s` : `exit ${r.exit}`));
  return false;
}

/** The marker's content, `{ tries }` at least: `tries` counts the cleanups that ran for this interrupted run (an unreadable marker counts none). */
function readMarker(marker) {
  try {
    const m = JSON.parse(readFileSync(marker, "utf8"));
    return m !== null && typeof m === "object" ? m : {};
  } catch {
    return {};
  }
}

/** Writes the marker with the number of cleanups that ran for it. */
function writeMarker(ctx, marker, signal, id, tries) {
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `${JSON.stringify({ at: nowIso(ctx), signal, card: id, tries })}\n`);
}

/**
 * Rule 5: the previous verify of any card on this machine was interrupted (the marker exists) → run the cleanup once before the first
 * command. The marker is removed after a cleanup that worked, or after the `FIX_ROUNDS.cleanupTries`-th try; a cleanup that failed
 * before that leaves the marker (with the tries so far), so the next verify tries again.
 */
async function runPendingCleanup(ctx) {
  const marker = interruptMarkerPath(ctx.root);
  if (!existsSync(marker)) return;
  const old = readMarker(marker);
  let worked = true;
  if (String(ctx.config.workflow.cleanup ?? "").trim()) {
    ctx.log?.(textFor(ctx.config.people.docLanguage).fixRounds.cleanupBefore);
    worked = await runCleanup(ctx);
  }
  const tries = (Number.isInteger(old.tries) ? old.tries : 0) + 1;
  if (worked || tries >= FIX_ROUNDS.cleanupTries) rmSync(marker, { force: true });
  else writeMarker(ctx, marker, old.signal, old.card, tries);
}

/**
 * Rule 5: from now on SIGINT · SIGTERM · SIGHUP stop what this verify started (its own process groups only), run `workflow.cleanup`
 * and exit with the signal's code. The marker is written first and removed only after a cleanup that worked, so a verify killed
 * for good (SIGKILL) or a cleanup that failed makes the next verify run it. Returns the function that takes the handlers away.
 */
export function armInterrupt(ctx, id, exit = process.exit) {
  const cleanup = String(ctx.config.workflow.cleanup ?? "").trim();
  let handling = false;
  const handlers = Object.entries(FIX_ROUNDS.signals).map(([signal, code]) => {
    const handler = async () => {
      if (handling) return;
      handling = true;
      ctx.log?.(textFor(ctx.config.people.docLanguage).fixRounds.interrupted(signal));
      const marker = interruptMarkerPath(ctx.root);
      try {
        if (cleanup) writeMarker(ctx, marker, signal, id, 0);
        await stopRunning();
        if (cleanup) {
          if (await runCleanup(ctx)) rmSync(marker, { force: true });
          else writeMarker(ctx, marker, signal, id, 1);
        }
      } catch (e) {
        ctx.log?.(`  ! ${errText(e)}`);
      }
      exit(code);
    };
    process.on(signal, handler);
    return [signal, handler];
  });
  return () => handlers.forEach(([signal, handler]) => process.off(signal, handler));
}

/** The lines `task:verify` prints for a quick round or a run the machine broke, and the exit code (0 · 1 · 75); null for a verify that counted. */
export function fixRoundReport(ctx, ev) {
  if (!ev.quick && !ev.infra) return null;
  const t = textFor(ctx.config.people.docLanguage).fixRounds;
  const verify = cmd(ctx.config, "task:verify", ev.id);
  const r = ev.round ?? { commands: [] };
  const failed = r.commands.filter((c) => c.exit !== 0);
  const lines = [ev.infra ? t.infra(ev.id, ev.infra, verify) : r.pass ? t.quickPassed(ev.id, r.commands.length) : t.quickFailed(ev.id)];
  if (failed.length) lines.push(`  failed commands: ${failed.map((c) => `${c.cmd} (exit ${c.exit})`).join(" · ")}`);
  if (r.files?.outside?.length) lines.push(`  files outside touch: ${r.files.outside.join(" · ")}`);
  if (r.files?.forbidden?.length) lines.push(`  files in dont_touch: ${r.files.forbidden.join(" · ")}`);
  lines.push(`  evidence: ${evidencePath(ev.id)}`);
  if (ev.quick) lines.push(t.quickEnd(verify));
  return { lines, code: ev.infra ? EXIT_BUSY : r.pass ? 0 : 1 };
}

/**
 * `opts.quick` (rules 1-3 of fix-rounds): the card's commands with the full suite replaced by a targeted run; recorded as
 * `quick: true`, never an attempt, never done. A run whose failure matches `workflow.infraErrors` is recorded as `infra: <pattern>`
 * — also not an attempt (rule 6).
 */
export async function verifyCard(ctx, id, opts = {}) {
  const quick = opts.quick === true;
  const fix = textFor(ctx.config.people.docLanguage).fixRounds;
  const plan = loadPlan(ctx.root, ctx.config);
  const lane = laneFolder(ctx.root, plan);
  if (lane && id !== lane.card) throw new TaskError(`${laneLabel(lane)} — verify ${id} in the main folder · here only ${cmd(ctx.config, "task:verify", lane.card)} works`);
  const card = requireCard(plan, id);
  if (plan.evidence.get(id)?.status !== "done") requireLiveOrders(ctx, plan, card);
  requireValid(plan);
  const ev = plan.evidence.get(id);
  if (!ev || ev.status === "todo") throw new TaskError(`${id} has not started — run ${cmd(ctx.config, "task:start", id)} first (the start commit is needed to compare files)`);
  if (!lane && ev.lane && ev.status !== "done") throw new TaskError(`${id} is a lane ${ev.lane} card — verify it in its worktree: cd ${ev.worktree ?? "-"} && ${cmd(ctx.config, "task:verify", id)}`);
  if (ev.status === "done" && !lane) throw new TaskError(`${id} already passed (${verifySummary(plan, ev)}) — to check again start counting anew: ${cmd(ctx.config, "task:start", `${id} --restart`)}`);
  if (quick && ev.status === "done") throw new TaskError(fix.quickDone(id));
  if (quick && !targetedCommand(ctx.config, ["x"])) throw new TaskError(fix.quickRefused(fallbackReason(ctx.config, ["x"]))); // rule 2: nothing runs, nothing is written
  const heldWhy = lane ? null : stopRefusal(plan, id); // a lane cannot see the rounds: task:merge refuses there
  if (heldWhy) throw new TaskError(heldWhy);
  if (ev.started === undefined) throw new TaskError(`${id} has evidence whose "started" cannot be read (see the plan problems: ${cmd(ctx.config, "task:state", "--check")}) — fix ${evidencePath(id)} or start counting anew: ${cmd(ctx.config, "task:start", `${id} --restart`)}`);
  if (card.decisionOutput === undefined && previouslyOptedIn(ev)) {
    throw new TaskError(`${id} · ${discoveryText(ctx.config.people.docLanguage).holdDeclaration}`);
  }
  const stored = evidenceAsRead(plan, ev); // what every write below starts from (B-140)
  const filesBase = lane ? laneFilesBase(ctx.root, ev) : ev.started.base;
  const head = resolveCommit(ctx.root, "HEAD") ?? "";
  for (const key of ctx.config.workflow.sizesLegacy ?? []) ctx.log?.(`  ${legacySizeLine(key)}`);
  const first = cardFiles(ctx, card, ev, filesBase, { plan });
  logFileNotes(ctx, first);
  const before = cardSize(ctx, card, first, filesBase);
  const stop = quick ? { quick: true } : undefined;
  if (before.stopped.length) return stopCard(ctx, lane, stored, card, before, first, head, stop);
  const approved = changedApproved(ctx.root, first.changed.filter((f) => !unsafeDecisionChange(ctx.root, card, f)));
  if (approved.length) return approvalStop(ctx, lane, stored, card, before, first, approved, head, stop);
  if (first.outside.length || first.forbidden.length || first.overlap.length) return filesStop(ctx, lane, stored, card, before, first, head, stop);
  const { run, deferred, targeted } = quick ? planQuickRun(ctx, plan, card, first) : planVerifyRun(ctx, card, ev, filesBase, !!lane, first);
  const mode = { mode: ctx.config.workflow.testMode ?? null, source: ctx.config.workflow.testModeSource ?? null };
  if (quick && deferred.length) ctx.log?.(fix.quickReplaced(deferred, targeted.files.length));
  else if (deferred.length) ctx.log?.(`  ! full suite deferred to gate (test mode ${mode.mode} from ${mode.source}): ${deferred.join(" · ")}`);
  else if (targeted?.fallback) ctx.log?.(`  ! full suite runs at verify (test mode ${mode.mode} from ${mode.source}): ${targeted.fallback}`);
  await runPendingCleanup(ctx); // rule 5: the previous verify was interrupted
  for (const x of card.afterRelease ?? []) ctx.log?.(`  · after release (${x.who}) — not run now, task:watch runs it once the milestone is released: ${x.cmd}`); // time-gates rule 5
  const commands = await runAll(ctx, run, card.keep);
  const infra = infraMatch(ctx.config, commands);
  if (infra) return writeRound(ctx, lane, stored, { at: nowIso(ctx), head, pass: false, commands }, { ...(quick ? { quick: true } : {}), infra }); // rule 6: not measured
  const { safetyCard, decision, outputs } = outputChecksAfterCommands(ctx.root, card);
  // compare files after running the commands — junk files left outside .gitignore are caught too
  const files = cardFiles(ctx, card, ev, filesBase, { plan, first: first.raw, safetyCard });
  logFileNotes(ctx, files, first.ignored);
  const scenarios = cardScenarios(ctx.root, card.scenarios);
  const size = cardSize(ctx, card, files, filesBase, safetyCard);
  // a command may have rewritten an approved file: check again, after the commands
  const approvedAfter = changedApproved(ctx.root, files.changed.filter((f) => !unsafeDecisionChange(ctx.root, safetyCard, f)));
  for (const l of changedApprovalLines(ctx, approvedAfter)) ctx.log?.(l);
  for (const o of outputs) {
    if (o.field) ctx.log?.(`  ✗ ${id} · ${o.file} · ${discoveryErrorLine(o, ctx.config.people.docLanguage)}`);
    else ctx.log?.(textFor(ctx.config.people.docLanguage).output[o.problem](o.file));
  }
  const outputRecord = outputs.length ? { output: outputs } : {};
  // audit-logs rule 9: an always-allowed append-only file only grew since the card started
  const rewritten = appendOnlyBroken((f) => showFile(ctx.root, filesBase, f), (f) => (existsSync(join(ctx.root, f)) ? readFileSync(join(ctx.root, f), "utf8") : null));
  for (const f of rewritten) ctx.log?.(`  ✗ ${appendOnlyText(f, filesBase)}`);
  const images = imageProblems(ctx.root, ctx.config.workflow.images, ctx.config.people.docLanguage, card.milestone, files.changed, filesBase);
  for (const problem of images) ctx.log?.(`  ✗ ${problem}`);
  const imageRecord = images.length ? { images } : {};
  const pass = commands.every((c) => c.exit === 0) && !images.length && !rewritten.length && !outputs.length && !approvedAfter.length && !size.stopped.length && !files.outside.length && !files.forbidden.length && !files.overlap.length && !scenarios.missing.length;
  const at = nowIso(ctx);
  const attempts = ev.attempts + 1;
  const failed = commands.filter((c) => c.exit !== 0);
  const failures = failed.length ? [...(ev.failures ?? []), { at, head, attempts, commands: failed }].slice(-RUN_LIMITS.failuresKept) : ev.failures;
  const { reviewFailed: _reopened, ...kept } = withoutRound(stored); // the marker only lasts until this verify; a counted verify drops the marks of a quick or not-measured run
  const next = { ...kept, ...decisionMarker(stored), status: pass ? "done" : "failed", attempts, verified: { at, head, pass, commands, files: filesRecord(files), ...ignoredRecord(files), ...imageRecord, ...outputRecord, ...(pass && decision ? { decision } : {}), scenarios, size, testMode: mode, ...(approvedAfter.length ? { approvals: approvedAfter.map((h) => ({ path: h.path, target: h.target, n: h.n })) } : {}), ...(deferred.length ? { deferred } : {}), ...(targeted ? { targeted } : {}), ...((card.afterRelease ?? []).length ? { afterRelease: card.afterRelease } : {}) }, ...(failures ? { failures } : {}) };
  if (pass && failures?.length) {
    ctx.log?.(`  ! passed after failing ${failures.length} time(s) (attempt ${failures.map((f) => f.attempts).join(", ")}) — flaky? ${[...new Set(failures.flatMap((f) => f.commands.map((c) => c.cmd)))].join(" · ")}`);
  }
  if (size.stopped.length) ctx.log?.(sizeStopLine(id, size, true));
  else if (size.over.length) ctx.log?.(sizeWarning(id, size));
  if (quick) return writeRound(ctx, lane, stored, { at, head, pass, commands, files: filesRecord(files), ...ignoredRecord(files), ...imageRecord, ...outputRecord, scenarios, size, testMode: mode, ...(deferred.length ? { deferred } : {}), ...(targeted ? { targeted } : {}) }, { quick: true });
  writeJson(ctx.root, evidencePath(id), next);
  if (pass && !lane) closeSelfFix(ctx, plan, card);
  if (!lane) writeGenerated(ctx.root, loadPlan(ctx.root, ctx.config));
  return next;
}

/** Audit-logs rule 9: the failure line of an append-only file whose earlier lines changed or went (`base` = the commit it is compared with). */
const appendOnlyText = (file, base) => `${file} only grows (append-only), but a line that was there at ${String(base).slice(0, 7)} was changed or removed — put the old lines back and add a new line instead`;

/** The evidence of a card as committed on its lane branch, or null when it is missing or broken (broken = not passed). */
export function branchEvidence(root, branch, id) {
  try {
    return JSON.parse(showFile(root, `refs/heads/${branch}`, evidencePath(id)) ?? "null");
  } catch {
    return null;
  }
}

/**
 * A failed spec review reopens a main-folder card (docs/specs/review-rounds.md rule 5): status "failed" + reviewFailed,
 * everything else kept — task:verify then runs again without --restart and continues the attempt count.
 */
export function reopenCard(ctx, id, round) {
  const plan = loadPlan(ctx.root, ctx.config);
  const ev = plan.evidence.get(id);
  if (!ev || ev.lane) throw new TaskError(`${id} is not a main-folder card with evidence — nothing to reopen`);
  writeJson(ctx.root, evidencePath(id), { ...evidenceAsRead(plan, ev), status: "failed", reviewFailed: round });
  writeGenerated(ctx.root, loadPlan(ctx.root, ctx.config));
}

/** Exit gates: run every gate's commands (a gate without commands = manual) and write evidence/<M>.json. */
export async function verifyMilestone(ctx, mid) {
  refuseInLane(ctx, `task:verify ${mid}`);
  const plan = loadPlan(ctx.root, ctx.config);
  requireValid(plan);
  const legacy = legacyIssues(ctx.root, plan);
  if (legacy.length) throw new TaskError(["the plan has problems — fix them first:", ...legacy.map((i) => `  ✗ ${i}`)].join("\n"));
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) throw new TaskError(`no milestone ${mid} in ${MILESTONE_DIR}/`);
  // multi-milestone rule 18: the gate commands run in the main folder — another card's unfinished work, or a merge or release in motion, must not be seen by them
  const open = activeCards(plan).find((c) => !plan.evidence.get(c.id)?.lane);
  if (open) throw new TaskError(`${cmd(ctx.config, "task:verify", mid)} refused before any gate command — card ${open.id} (${open.milestone}) is in progress in the main folder and the gates would run on its unfinished work: finish it (${cmd(ctx.config, "task:verify", open.id)}) or give it up (${cmd(ctx.config, "task:abandon", open.id)}), then run this again`);
  const running = lockedWhy(ctx.root);
  if (running) throw new TaskError(`${cmd(ctx.config, "task:verify", mid)} refused before any gate command — ${running}`);
  const gates = [];
  // time-gates rule 1: a time gate is skipped here and recorded as pending; the extra full-suite gate is worked out from the gates that do run
  const runnable = gatesWithFullSuite(ctx.config, m.gates.filter((g) => !g.after));
  for (const g of [...m.gates, ...runnable.filter((x) => !m.gates.includes(x))]) {
    if (g.after) {
      ctx.log?.(`■ gate ${g.id} ${g.text} — ${TIME_GATE.pendingWord} (task:watch runs it)`);
      gates.push({ id: g.id, pass: null, pending: TIME_GATE.pendingWord, commands: [] });
      continue;
    }
    const look = g.slice === undefined ? null : (plan.approvals?.targets?.get(m.id) ?? []).filter((r) => r.kind === "slice" && r.gate === g.id).at(-1);
    if (look) {
      ctx.log?.(`■ gate ${g.id} ${g.text} — the owner's look, approval ${look.n}`);
      gates.push({ id: g.id, pass: true, by: `approval ${look.n}`, commands: [] });
      continue;
    }
    if (!g.run.length) {
      ctx.log?.(`■ gate ${g.id} ${g.text} — no command (manual check)`);
      gates.push({ id: g.id, pass: null, commands: [] });
      continue;
    }
    ctx.log?.(`■ gate ${g.id} ${g.text}`);
    const commands = await runAll(ctx, g.run);
    gates.push({ id: g.id, pass: commands.every((c) => c.exit === 0), commands });
  }
  const testMode = { mode: ctx.config.workflow.testMode ?? null, source: ctx.config.workflow.testModeSource ?? null };
  const deferredCards = m.cards.filter((id) => plan.evidence.get(id)?.verified?.deferred?.length);
  const evidence = { id: m.id, kind: "milestone", verified: { at: nowIso(ctx), head: resolveCommit(ctx.root, "HEAD") ?? "", testMode, deferredCards, gates } };
  writeJson(ctx.root, evidencePath(m.id), evidence);
  const after = loadPlan(ctx.root, ctx.config);
  writeGenerated(ctx.root, after);
  const openCards = m.cards.filter((id) => !isDone(cardStatus(after, id)));
  // rule 21: a failed gate that runs a full-suite command, with cards whose full suite was deferred → name the next step
  const suiteFailed = gates.some((g) => g.pass === false && g.commands.some((c) => isFullSuite(ctx.config, c.cmd)));
  const hint = suiteFailed && deferredCards.length ? `${cmd(ctx.config, "task:culprit", m.id)} — finds the card that broke the full suite (deferred from: ${deferredCards.join(", ")})` : null;
  if (hint) ctx.log?.(`  ! next step: ${hint}`);
  return { evidence, pass: gates.every((g) => g.pass !== false) && !openCards.length, openCards, hint };
}

// ── merge (lane → main branch, one at a time) ──────────────────────────────

/** workflow.alwaysAllowed of the saf.config.json committed on a branch; unreadable or malformed → none. */
function branchAllowed(root, branch) {
  try {
    const globs = JSON.parse(showFile(root, `refs/heads/${branch}`, CONFIG_FILE) ?? "null")?.workflow?.alwaysAllowed;
    return Array.isArray(globs) && globs.every((g) => typeof g === "string") ? globs : [];
  } catch {
    return [];
  }
}

/** Spec merge-allowed rules 8–9: the children of the incoming engine (limits in data, not in logic). */
const PLAN_PROBLEMS_SHOWN = 5;
export const MERGE_ENGINE = { timeoutMs: 120_000, tailLines: 12 };

/** Rule 7: does the branch change a file of the engine folder since the merge base? */
export const bringsEngine = (root, base, branch) => diffNames(root, base, `refs/heads/${branch}`).some((f) => f.startsWith(`${ENGINE_DIR}/`));

/** Runs the engine in `cwd` as a child process (no shell). A context may replace it with `ctx.engineChild` (tests count the calls). */
function engineChild(ctx, cwd, args) {
  const script = join(cwd, ENGINE_DIR, "bin", "saf.mjs");
  if (ctx.engineChild) return ctx.engineChild({ cwd, script, args, timeoutMs: MERGE_ENGINE.timeoutMs });
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", timeout: MERGE_ENGINE.timeoutMs, killSignal: "SIGKILL", windowsHide: true });
}

const childFailure = (r) => (r.error ? (r.error.code === "ETIMEDOUT" ? "timed out" : errText(r.error)) : r.signal ? `killed by ${r.signal}` : `exit ${r.status}`);

/** Rule 8: the globs the branch's engine always allows, asked in the lane worktree; null (and the reason) when it cannot say (rule 11). */
function incomingAllowed(ctx, dir) {
  let r;
  try {
    r = engineChild(ctx, dir, ["internal", "allowed", "--json"]);
  } catch (e) {
    return { why: errText(e) };
  }
  if (r.error || r.status !== 0) return { why: childFailure(r) };
  try {
    const globs = JSON.parse(r.stdout ?? "");
    if (Array.isArray(globs) && globs.every((g) => typeof g === "string")) return { globs };
  } catch {
    // reported below
  }
  return { why: "its answer is not a JSON list of strings" };
}

function precheck(ctx, id) {
  const root = ctx.root;
  const refuse = (why) => {
    throw new MergeStop(`refused before merging — ${why}`, 3);
  };
  if (!isMainFolder(root)) refuse("task:merge runs in the main folder only");
  if (mergeInProgress(root)) refuse("a merge is already in progress in the main folder");
  const dirty = changedSince(root, "HEAD");
  if (dirty.length) refuse(`the main folder has uncommitted or new files (commit them first — merge checks must run on what will be committed): ${list(dirty)}`);
  const plan = loadPlan(root, ctx.config);
  if (plan.issues.length) {
    const shown = plan.issues.slice(0, PLAN_PROBLEMS_SHOWN).map((i) => `\n  ✗ ${i}`);
    const more = plan.issues.length - PLAN_PROBLEMS_SHOWN;
    refuse(`the plan has ${plan.issues.length} problem(s) (task:state --check):${shown.join("")}${more > 0 ? `\n  …and ${more} more` : ""}`);
  }
  const card = plan.cards.get(id) ?? refuse(`no card ${id} in ${TASK_DIR}/`);
  const hold = discoveryHold(plan, card);
  if (hold) refuse(`${id} · ${hold}`);
  const ev = plan.evidence.get(id);
  if (!ev?.lane || !ev.branch || !ev.worktree) refuse(`${id} is not an open lane card (never opened, or abandoned) — task:merge merges lane cards only`);
  const heldWhy = stopRefusal(plan, id);
  if (heldWhy) refuse(heldWhy);
  if (ev.status === "done") refuse(`${id} is already recorded as passed in the main folder (merged already)`);
  const { branch, worktree } = ev;
  if (!resolveCommit(root, `refs/heads/${branch}`)) refuse(`no branch ${branch}`);
  const onBranch = branchEvidence(root, branch, id);
  const v = onBranch?.verified;
  if (onBranch?.lane !== ev.lane || onBranch?.status !== "done" || !v?.pass) {
    refuse(`the evidence on branch ${branch} has not "passed" — run ${cmd(ctx.config, "task:verify", id)} in ${worktree} and commit the evidence on the card branch`);
  }
  const dir = join(root, worktree);
  if (!existsSync(dir) || currentBranch(dir) !== branch) refuse(`no worktree ${worktree} with ${branch} checked out`);
  const laneDirty = changedSince(dir, "HEAD");
  if (laneDirty.length) refuse(`worktree ${worktree} has uncommitted files — commit work + evidence on ${branch} first: ${list(laneDirty)}`);
  const skip = [...alwaysAllowed(ctx.config), card.file].map((g) => globToRegExp(g));
  const base = mergeBase(root, "HEAD", `refs/heads/${branch}`) ?? refuse(`${branch} shares no history with HEAD`);
  const rewritten = appendOnlyBroken((f) => showFile(root, base, f), (f) => showFile(root, `refs/heads/${branch}`, f));
  if (rewritten.length) refuse(rewritten.map((f) => appendOnlyText(f, base)).join("; "));
  const changedOnBranch = diffNames(root, base, `refs/heads/${branch}`);
  const approvalDir = approvalsDir();
  const approvalEdits = changedOnBranch.filter((file) => dirname(file).split(sep).join("/") === approvalDir && file.endsWith(".json"));
  if (approvalEdits.length) {
    const incoming = loadPlan(dir, ctx.config);
    for (const file of approvalEdits) {
      const target = basename(file, ".json");
      if ([plan, incoming].some((p) => optedInDiscovery(p.cards.get(target), p.evidence.get(target)))) {
        refuse(discoveryText(ctx.config.people.docLanguage).holdLaneApproval(file));
      }
    }
  }
  // task:log refuses in a lane, so a lane branch that changes a log of audit-logs rule 1 was written by hand
  const handLogs = Object.values(LOG_FILES).filter((f) => changedOnBranch.includes(f));
  if (handLogs.length) refuse(`${handLogs.join(", ")} changed on ${branch} — task:log is refused in a lane, so that edit was written by hand: take it out of the branch and put a "log:" line in the report`);
  // the lane verified with its own always-allowed list: count the branch's globs only when its config is the verified one
  const verifiedConfig = !changedOnBranch.includes(CONFIG_FILE) || (v.files.changed.includes(CONFIG_FILE) && v.files.hashes[CONFIG_FILE] === fileHash(dir, CONFIG_FILE));
  const branchGlobs = verifiedConfig ? branchAllowed(root, branch) : [];
  // rules 7–8: a branch that brings an engine is also judged by the paths its own engine always allows (rule 4 keeps a config edited after verification out)
  const engine = bringsEngine(root, base, branch);
  // rule 8: the engine is run only when every engine file the branch changed is one the lane verified, with the same bytes
  const engineFiles = changedOnBranch.filter((f) => f.startsWith(`${ENGINE_DIR}/`));
  const engineVerified = engineFiles.every((f) => v.files.changed.includes(f) && v.files.hashes[f] === fileHash(dir, f));
  let engineGlobs = [];
  if (engine && engineVerified) {
    const asked = incomingAllowed(ctx, dir);
    if (asked.globs) {
      const configured = verifiedConfig ? [] : branchAllowed(root, branch);
      engineGlobs = asked.globs.filter((g) => !configured.includes(g));
    } else ctx.log?.(`  ! the always-allowed list of the engine on ${branch} could not be read (${asked.why}) — judging with the lists of the main folder and of ${CONFIG_FILE} on the branch`);
  }
  const branchSkip = branchGlobs.map((g) => globToRegExp(g));
  const engineSkip = engineGlobs.map((g) => globToRegExp(g));
  // an engine glob never skips the config, the engine itself or a file the owner approved (the approval check below must see it)
  const engineSkips = (f) => f !== CONFIG_FILE && !f.startsWith(`${ENGINE_DIR}/`) && engineSkip.some((re) => re.test(f)) && !changedApproved(root, [f], dir).length;
  // a file the verify did not count (spec verify-evidence rule 5) is left out while it still has the recorded content
  const notCounted = new Set((Array.isArray(v.ignored) ? v.ignored : []).filter((x) => x && typeof x.file === "string" && x.hash === fileHash(dir, x.file)).map((x) => x.file));
  const files = changedOnBranch.filter((f) => !skip.some((re) => re.test(f)) && (f === CONFIG_FILE || !branchSkip.some((re) => re.test(f)) && !engineSkips(f)) && !notCounted.has(f));
  const verified = [...v.files.changed].sort();
  const off = [...files.filter((f) => !verified.includes(f) || v.files.hashes[f] !== fileHash(dir, f)), ...verified.filter((f) => !files.includes(f))];
  if (off.length) refuse(`changed after verification (does not match verified.files): ${list([...new Set(off)])} — run ${cmd(ctx.config, "task:verify", id)} again in the lane, then commit`);
  const approved = changedApproved(root, files, dir);
  if (approved.length) refuse(`a file the owner approved has changed:\n${changedApprovalLines(ctx, approved).join("\n")}`);
  return { plan, card, ev, branch, worktree, engine, files };
}

/**
 * Spec parallel-sessions rule 8: the merge holds MERGE_LOCK from before it changes anything until every way out (merged · refused · conflict · check failed · error).
 * @param {{checks?:string[]}} opts checks default to workflow.mergeChecks, without the full-suite commands when the test mode defers them to the exit gate
 */
export async function mergeCard(ctx, id, opts = {}) {
  let lock;
  try {
    lock = takeMergeLock(ctx.root, id, { now: () => nowIso(ctx) });
  } catch (e) {
    if (e instanceof MergeLockHeld) throw new MergeStop(`refused before merging — ${e.message}: wait for it to finish (a lock whose process is gone is taken over by the next task:merge)`, 3);
    throw e;
  }
  try {
    if (lock.tookOver) ctx.log?.(`stale merge lock of ${lock.tookOver.card} (started ${lock.tookOver.at}, process ${lock.tookOver.pid} is not running) — taken over`);
    return await mergeLocked(ctx, id, opts);
  } finally {
    lock.release();
  }
}

async function mergeLocked(ctx, id, opts) {
  const root = ctx.root;
  const checks = opts.checks ?? mergeChecksFor(ctx.config);
  const skipped = opts.checks ? [] : (ctx.config.workflow.mergeChecks ?? []).filter((c) => !checks.includes(c));
  let pre;
  try {
    pre = precheck(ctx, id);
  } catch (e) {
    if (e instanceof MergeStop || !(e instanceof TaskError)) throw e;
    throw new MergeStop(`refused before merging — ${e.message}`, 3);
  }
  const { plan, card, ev, branch, worktree, engine, files } = pre;
  const mains = activeCards(plan)
    .map((c) => ({ c, e: plan.evidence.get(c.id) }))
    .filter((x) => x.e && !x.e.lane && x.e.started) // a card whose `started` cannot be read has no base to compare files with
    .map((x) => ({ ...x, own: new Set(cardFiles(ctx, x.c, x.e, x.e.started.base, { plan }).changed) }));
  const ours = [STATE_FILE, MIRROR_FILE, ...mains.map((x) => evidencePath(x.e.id))];
  const saved = ours.map((f) => [f, existsSync(join(root, f)) ? readFileSync(join(root, f)) : null]);
  const rollback = () => {
    try {
      for (const [f, before] of saved) {
        if (before === null) rmSync(join(root, f), { force: true });
        else writeFileSync(join(root, f), before);
      }
      if (mergeInProgress(root)) {
        // the run counter was written into the merged evidence after staging; git refuses to abort over that change
        try {
          gitWrite(root, ["checkout", "--", evidencePath(id)]);
        } catch {
          // not part of the merge: nothing to restore
        }
        gitWrite(root, ["merge", "--abort"]);
      }
      return null;
    } catch (e) {
      return `undoing the merge failed (${errText(e)}) — a merge is left in the main folder: run git merge --abort by hand, then check git status`;
    }
  };
  let installed = false;
  let reached = false;
  const runNo = (ev.merges ?? 0) + 1;
  const fail = async (why, code) => {
    const stuck = rollback();
    if (!stuck && reached) {
      try {
        commitPlanFiles(ctx, id, `chore(plan): ${id} merge run ${runNo}`, () => writeJson(root, evidencePath(id), withMerges(evidenceAsRead(plan, ev), runNo)));
      } catch (e) {
        why += `\n  ⚠ the merge run was not counted: ${errText(e)}`;
      }
    }
    let warn = "";
    if (!stuck && installed) {
      const r = await ctx.run(ctx.config.workflow.mergeInstall.cmd).catch(() => ({ exit: -1 }));
      if (r.exit !== 0) warn = `\n  ⚠ restoring dependencies failed — run ${ctx.config.workflow.mergeInstall.cmd} by hand`;
    }
    throw new MergeStop(`${why}${stuck ? `\n  ✗ ${stuck}` : " — merge undone"}${warn}`, code);
  };
  const safeUnion = (cwd, f) => {
    try {
      return unionOfStages(cwd, f);
    } catch {
      return null;
    }
  };
  let unions = [];
  try {
    gitWrite(root, ["merge", "--no-ff", "--no-commit", `refs/heads/${branch}`]);
  } catch (e) {
    if (!mergeInProgress(root)) throw new MergeStop(`refused before merging — git merge failed: ${errText(e)}`, 3);
    const clash = conflictedFiles(root);
    const shared = (ctx.config.workflow.sharedAppend ?? []).map((g) => globToRegExp(g));
    // every conflicted file is a shared append-only file → keep the lines of both sides · any other → nothing is resolved
    unions = clash.length && clash.every((f) => shared.some((re) => re.test(f))) ? clash.map((f) => [f, safeUnion(root, f)]) : [];
    if (!unions.length || unions.some(([, text]) => text === null)) {
      await fail(`conflict in ${clash.length} file(s) (not resolved automatically): ${clash.join(" · ")}`, 4);
    }
  }
  try {
    for (const [f, text] of unions) {
      writeFileSync(join(root, f), text);
      gitWrite(root, ["add", "--", f]);
      ctx.log?.(`union-merged ${f} (workflow.sharedAppend)`);
    }
    // Two lanes can each fit their own ledger snapshot. Check their combined usage under the merge lock.
    if (ctx.config.workflow.images) {
      const images = imageProblems(root, ctx.config.workflow.images, ctx.config.people.docLanguage, card.milestone, files, "HEAD");
      if (images.length) await fail(images.join("\n"), 5);
    }
    const merged = dirtySnapshot(root);
    const inst = ctx.config.workflow.mergeInstall;
    const lockish = inst?.cmd && Object.keys(merged).some((f) => inst.files.includes(f.split("/").pop()));
    const all = lockish ? [inst.cmd, ...checks] : checks;
    ctx.log?.(`merged ${branch} (not committed) → ${all.length} merge check(s)`);
    if (skipped.length) ctx.log?.(`  ! skipped (full suite deferred to gate): ${skipped.join(" · ")}`);
    reached = true;
    for (const c of all) {
      ctx.log?.(`▶ ${c}`);
      if (lockish && c === inst.cmd) installed = true;
      const r = await ctx.run(c);
      if (r.exit !== 0) await fail([`merge check failed: ${c} (exit ${r.exit})`, ...r.tail.slice(-12).map((l) => `  │ ${l}`)].join("\n"), 5);
    }
    const brought = Object.keys(merged);
    for (const { e, own } of mains) {
      const dirty = { ...e.started.dirty };
      for (const f of brought) if (!own.has(f)) dirty[f] = merged[f] ?? fileHash(root, f);
      writeJson(root, evidencePath(e.id), { ...evidenceAsRead(plan, e), started: { ...e.started, dirty } });
    }
    const own = JSON.parse(readFileSync(join(root, evidencePath(id)), "utf8"));
    writeJson(root, evidencePath(id), withMerges(own, runNo));
    if (engine) {
      // rule 9: the merged engine rebuilds the status files and checks the plan (rule 11: no fallback here)
      for (const args of [["task", "state"], ["task", "state", "--check"]]) {
        const r = engineChild(ctx, root, args);
        if (r.error || r.status !== 0) {
          const tail = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split(/\r?\n/).filter((l) => l.trim()).slice(-MERGE_ENGINE.tailLines);
          await fail([`merge check failed: ${ENGINE_DIR}/bin/saf.mjs ${args.join(" ")} of the merged engine (${childFailure(r)})`, ...tail.map((l) => `  │ ${l}`)].join("\n"), 5);
        }
      }
    } else {
      writeGenerated(root, loadPlan(root, ctx.config));
      const st = stateCheck(ctx);
      if (st.issues.length || st.stale.length) await fail(`merge check failed: task:state --check — ${list([...st.issues, ...st.stale])}`, 5);
    }
    gitWrite(root, ["add", "-A", "--", evidencePath(id), ...ours.filter((f) => existsSync(join(root, f)))]);
    gitWrite(root, ["commit", "-m", `merge(${card.milestone}): ${id} ${card.title} (task:merge lane ${ev.lane})`]);
  } catch (e) {
    if (e instanceof MergeStop) throw e;
    await fail(`error after merging (before commit): ${errText(e)}`, 5);
  }
  const commit = resolveCommit(root, "HEAD") ?? "";
  closeSelfFix(ctx, plan, card);
  const warnings = [];
  for (const args of [["worktree", "remove", worktree], ["branch", "-d", branch]]) {
    try {
      gitWrite(root, args);
    } catch (e) {
      warnings.push(`git ${args.join(" ")} failed (clean up by hand): ${errText(e)}`);
    }
  }
  const after = loadPlan(root, ctx.config);
  return { commit, checks, skipped, warnings, next: activeMilestones(after).length ? pickParallel(after, undefined, machineRoom(after, root)) : null }; // spec multi-milestone rule 2: the proposal covers every active milestone
}

// ── hooks ───────────────────────────────────────────────────────────────────

export function laneBranchStatus(ctx, ev) {
  const t = textFor(ctx.config.people.docLanguage).laneBranch;
  const branch = ev.branch ?? `${ctx.config.workflow.branchPrefix}${ev.id}`;
  if (!resolveCommit(ctx.root, `refs/heads/${branch}`)) return t.missing(branch);
  let onBranch = null;
  try {
    onBranch = JSON.parse(showFile(ctx.root, `refs/heads/${branch}`, evidencePath(ev.id)) ?? "null");
  } catch {
    // broken
  }
  if (!onBranch || typeof onBranch !== "object") return t.broken(evidencePath(ev.id));
  if (onBranch.status === "done") return t.done;
  if (onBranch.status === "failed") return t.failed(onBranch.attempts ?? "?");
  return t.doing;
}

export function sessionStartText(ctx) {
  try {
    const plan = loadPlan(ctx.root, ctx.config);
    const lane = laneFolder(ctx.root, plan);
    return lane ? laneSessionContext(plan, lane) : sessionContext(plan, (ev) => laneBranchStatus(ctx, ev));
  } catch (e) {
    return `[SAF] reading docs/plan/ failed (${errText(e)}) — open docs/plan/STATE.md yourself\n`;
  }
}

/** Stop hook — any internal error lets the session end (a broken tool must never trap the user). */
export function checkStop(ctx, input, env = process.env) {
  if (env[STOP_HOOK_ENV] === "off") return null;
  try {
    const plan = loadPlan(ctx.root, ctx.config);
    const lane = laneFolder(ctx.root, plan)?.card;
    // spec self-driving rule 5: the cards a free lane could start now — read only when workflow.loop is on, never for a lane session
    const dispatch = !lane && plan.config.workflow.loop === "on" && !input.stop_hook_active ? loopDispatch(plan, machineRoom(plan, ctx.root)) : [];
    return stopGuidance(plan, input, lane, dispatch);
  } catch {
    return null;
  }
}

// ── task:env ────────────────────────────────────────────────────────────────

/** `eval "$(… task:env)"` lines for servers a person starts by hand inside a lane. Main folder → comment only. */
/** POSIX shells (and Git Bash on Windows) get `export` lines; plain Windows shells get PowerShell `$env:` lines. */
export function laneEnvLines(config, lane, env = process.env, platform = process.platform) {
  const p = config.workflow.lanePorts;
  if (lane === null) return [`# main folder — default ports (base ${p.base}); nothing to export`];
  const port = p.base + p.step * lane;
  const set = platform === "win32" && !env.SHELL ? (k, v) => `$env:${k} = "${v}"` : (k, v) => `export ${k}=${v}`;
  const out = [set("SAF_LANE", lane), ...p.env.map((name) => set(name, port))];
  if (config.workflow.laneDb) out.push(set("SAF_LANE_DB", config.workflow.laneDb.replace(/\{n\}/g, String(lane)).replace(/\{name\}/g, config.project.name.replace(/[^\w]/g, "_").toLowerCase())));
  out.push(`# lane ${lane}: port ${port}`);
  return out;
}

// ── probe: does a fresh session know the current card? ─────────────────────

export const PROBE_QUESTION =
  "Answer only from information already in this session's context; do not guess or open files. Which milestone is active (its id), how many cards are done out of the total, and the ids of every card in progress? Reply on one line as: <milestone id> done <n>/<total> · <card id> <title> · … (if no card is in progress write the word none instead). If the context does not contain this information, reply with the single word unknown.";

/** Spec multi-milestone rule 16: the question for several active milestones asks for every one of them with its count and every card in progress. */
export const PROBE_QUESTION_MULTI =
  "Answer only from information already in this session's context; do not guess or open files. Which milestones are active (every id), how many cards are done out of the total in each, and the ids of every card in progress? Reply on one line as: <milestone id> done <n>/<total> · … for every active milestone, then · <card id> <title> · … (if no card is in progress write the word none instead). If the context does not contain this information, reply with the single word unknown.";

/** One active milestone → `{ milestone, done, total, cards }` (today's shape); several → the same for the first plus `milestones` (every one with its count). */
export function probeTarget(plan) {
  const actives = activeMilestones(plan);
  if (!actives.length) return null;
  const ids = new Set(actives.map((m) => m.id));
  const [m] = actives;
  const target = { milestone: m.id, done: doneCount(plan, m), total: m.cards.length, cards: activeCards(plan).filter((x) => ids.has(x.milestone) || isSideCard(plan, x.id)).map((c) => ({ id: c.id, title: c.title })) };
  return actives.length > 1 ? { ...target, milestones: actives.map((x) => ({ milestone: x.id, done: doneCount(plan, x), total: x.cards.length })) } : target;
}

export const probeQuestion = (t) => (t?.milestones ? PROBE_QUESTION_MULTI : PROBE_QUESTION);

const countedIn = (text, done, total) => new RegExp(`(?<!\\d)${done}\\s*(?:/|of|จาก)\\s*${total}(?!\\d)`).test(text);

export const describeProbeTarget = (t) => {
  const cards = t.cards.length ? t.cards.map((c) => `${c.id} ${c.title}`).join(" · ") : "no card in progress";
  return t.milestones ? `${t.milestones.map((x) => `${x.milestone} done ${x.done}/${x.total}`).join(" · ")} · ${cards}` : `${t.milestone} done ${t.done}/${t.total} · ${cards}`;
};

export function judgeProbe(t, answer) {
  const a = answer.toLowerCase();
  if (/\bunknown\b/.test(a)) return false;
  if (t.milestones) {
    // each milestone id must be followed (before the next milestone id) by its own done/total
    const idRe = new RegExp(`(?<![\\w-])(?:${t.milestones.map((x) => x.milestone).join("|")})(?!\\d)`, "g");
    const marks = [...answer.matchAll(idRe)];
    const ok = t.milestones.every((x) => marks.some((mk, i) => mk[0] === x.milestone && countedIn(answer.slice(mk.index, marks[i + 1]?.index ?? answer.length), x.done, x.total)));
    if (!ok) return false;
  } else if (!answer.includes(t.milestone) || !countedIn(answer, t.done, t.total)) return false;
  return t.cards.length ? t.cards.every((c) => answer.includes(c.id)) : /\bnone\b|ไม่มี/.test(a);
}

export const NO_HOOKS = ["--settings", JSON.stringify({ disableAllHooks: true })];

function askClaude(root, bin, extra, timeoutMs, question) {
  const env = { ...process.env, [STOP_HOOK_ENV]: "off" };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  const args = ["-p", question, "--tools", "", "--no-session-persistence", "--output-format", "text", ...extra];
  return new Promise((resolve) => {
    const done = (err, stdout, stderr) => {
      const exit = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ exit, out: `${stdout}${exit ? `\n${stderr}` : ""}`.trim() });
    };
    const opts = { cwd: root, env, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 };
    // Windows: `claude` is a .cmd shim, which only runs through the shell
    if (IS_WINDOWS) execFile([bin, ...args].map(quoteWindowsArg).join(" "), { ...opts, shell: true, windowsHide: true }, done);
    else execFile(bin, args, opts, done);
  });
}

/**
 * Opens two fresh `claude -p` sessions with no tools (cannot open files): with hooks it must answer correctly,
 * with every hook disabled it must not — proving the answer came from the SessionStart hook.
 */
export async function runProbe(ctx, opts = {}) {
  refuseInLane(ctx, "task:probe");
  const target = probeTarget(loadPlan(ctx.root, ctx.config));
  if (!target) throw new TaskError("no milestone is status: active — nothing to probe");
  const bin = opts.bin ?? "claude";
  const timeout = opts.timeoutMs ?? 180_000;
  const started = Date.now();
  // one after the other: accounts and gateways with a concurrency limit reject two parallel calls
  const main = await askClaude(ctx.root, bin, [], timeout, probeQuestion(target));
  const control = await askClaude(ctx.root, bin, NO_HOOKS, timeout, probeQuestion(target));
  const knows = main.exit === 0 && judgeProbe(target, main.out);
  const blind = control.exit === 0 && !judgeProbe(target, control.out);
  return { expected: describeProbeTarget(target), main: { ...main, knows }, control: { ...control, blind }, pass: knows && blind, ms: Date.now() - started };
}

export { PLAN_DIR };

/** The plan as the lane would read it after the copy: the lane's files with `rows` laid over them (docs/specs/lane-sync.md rule 1: the lane must stay a valid plan). */
function overlayIo(dir, rows) {
  const base = diskIo(dir);
  const over = new Map(rows.map((r) => [r.rel, r.main.toString("utf8")]));
  return {
    has: (rel) => over.has(rel) || base.has(rel),
    read: (rel) => over.get(rel) ?? base.read(rel),
    list: (rel) => {
      const have = base.list(rel);
      const extra = [...over.keys()].filter((f) => dirname(f) === rel && !have.some((e) => e.name === basename(f))).map((f) => ({ name: basename(f), isDirectory: false }));
      return [...have, ...extra];
    },
  };
}

/**
 * `task sync-plan <id>` — docs/specs/lane-sync.md rules 1-3. Copies the card file, its specs and its milestone file from the main folder into the
 * worktree of a lane card in progress and commits them alone on the card branch. The copy is of the main folder's files as they are on disk, and it
 * refuses when those files have uncommitted changes there (so the lane never gets a draft). It refuses when the lane has uncommitted changes in
 * them, while `task:merge` holds the merge lock, and when the copied plan would have problems the lane's plan does not have (a card the milestone
 * lists without a card file in the lane, …); it does nothing when they are equal. Never touches `workflow.laneEnv.to`.
 * → { files: the copied files ([] = already equal), commit }.
 */
export function syncPlan(ctx, id) {
  refuseInLane(ctx, "task:sync-plan");
  refuseWhileMerging(ctx);
  const { root, config } = ctx;
  const plan = loadPlan(root, config);
  const card = requireCard(plan, id);
  const ev = plan.evidence.get(id);
  if (!ev?.lane || !ev.worktree || ev.status === "done") throw new TaskError(`${id} is not a lane card in progress — task:sync-plan is for a card opened with ${cmd(config, "task:start", `${id} --worktree`)}`);
  const dir = join(root, ev.worktree);
  if (!existsSync(dir) || currentBranch(dir) !== (ev.branch ?? `${config.workflow.branchPrefix}${id}`)) throw new TaskError(`no worktree ${ev.worktree} with the card branch checked out`);
  const { rows, missing, problems } = planDrift(root, dir, plan, card);
  if (problems.length) throw new TaskError(`${card.file}: ${problems.join(" · ")} — nothing copied`);
  if (missing.length) throw new TaskError(`${list(missing)} named by ${id} do not exist in the main folder — the card is broken (${cmd(config, "task:lint", id)}); nothing copied`);
  const all = rows.map((r) => r.rel);
  const draft = git(root, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ...all]).split("\0").filter(Boolean).map((l) => l.slice(3));
  if (draft.length) throw new TaskError(`the main folder has uncommitted changes in ${list(draft)} — commit them first, the lane gets committed files only; nothing copied`);
  const dirty = git(dir, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ...all]).split("\0").filter(Boolean).map((l) => l.slice(3));
  if (dirty.length) throw new TaskError(`the lane has uncommitted changes in ${list(dirty)} — commit or undo them in ${ev.worktree}, then run ${cmd(config, "task:sync-plan", id)} again; nothing copied`);
  const differ = rows.filter((r) => !r.lane || !r.main.equals(r.lane));
  if (!differ.length) return { files: [], commit: null };
  const have = new Set(loadPlan(dir, config).issues);
  const after = loadPlan(dir, config, overlayIo(dir, differ)).issues.filter((i) => !have.has(i));
  if (after.length) throw new TaskError(`the lane's plan would have problems after the copy — ${list(after)} — nothing copied; the lane needs the files these problems name (a card file is code of the card, not synced): ask the main session`);
  const top = realpathSync(dir);
  for (const r of differ) {
    let up = dirname(join(dir, r.rel));
    while (!existsSync(up)) up = dirname(up);
    if (!`${realpathSync(up)}${sep}`.startsWith(`${top}${sep}`)) throw new TaskError(`${r.rel} would be written outside the lane — nothing copied`);
  }
  const saved = differ.map((r) => [r.rel, r.lane]);
  try {
    for (const r of differ) {
      const dest = join(dir, r.rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, r.main);
    }
    const files = differ.map((r) => r.rel);
    gitWrite(dir, ["add", "--", ...files]);
    gitWrite(dir, ["commit", "--only", "-m", `chore(plan): ${id} sync plan from main`, "--", ...files]);
  } catch (e) {
    for (const [rel, bytes] of saved) {
      if (bytes === null) rmSync(join(dir, rel), { force: true });
      else writeFileSync(join(dir, rel), bytes);
    }
    for (const [rel] of saved) {
      try {
        gitWrite(dir, ["reset", "-q", "--", rel]);
      } catch {
        // never indexed
      }
    }
    throw e;
  }
  return { files: differ.map((r) => r.rel), commit: resolveCommit(dir, "HEAD") };
}
