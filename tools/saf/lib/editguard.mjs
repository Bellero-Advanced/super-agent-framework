import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { findRoot, loadConfig } from "./config.mjs";
import { globToRegExp, toGlob } from "./glob.mjs";
import { activeCards, alwaysAllowed, cardStatus, EVIDENCE_DIR, loadPlan } from "./plan.mjs";
import { commonDirOf, worktreeOf } from "./mergelock.mjs";

/**
 * `saf hook pre-edit` (docs/specs/extension-points.md rules 10-13): an edit of a file outside the card's `touch`, or inside its `dont_touch`,
 * is refused when it happens (exit 2) instead of at `task:verify`. The hook reads the config, the plan and the evidence and nothing else, runs nothing,
 * and never blocks because of its own bug (rule 13): whatever it cannot read is one line on stderr and exit 0.
 */

/** Data, not logic: the values of `workflow.editGuard` (the default is warn) · the files in a lane that only the main session writes (rule 11, E40) · the input field that names the file, per tool. */
export const EDIT_GUARD_MODES = ["off", "warn", "strict"];
export const LANE_RECORDS = [`${EVIDENCE_DIR}/approvals/**`, `${EVIDENCE_DIR}/reviews/**`];
export const PATH_FIELDS = ["file_path", "notebook_path"];
/** Data, not logic: the platforms whose file systems ignore case (a path then matches a glob whatever its case). */
export const CASE_INSENSITIVE_PLATFORMS = ["win32", "darwin"];
/** Data, not logic: how many links one path may go through before it counts as unreadable. */
const LINK_LIMIT = 40;

const MSG = {
  prefix: "saf hook pre-edit:",
  failed: (why) => `the hook failed (${why}) — nothing was checked`,
  notJson: "the hook input is not JSON — nothing was checked",
  noPath: "the hook input names no file (tool_input.file_path) — nothing was checked",
  noCard: (why) => `${why} — nothing was checked`,
  outside: (rel, ids, touch) => `${rel} is outside the touch of ${ids} (touch: ${touch.join(" · ")}) — edit only what the card lists, or ask the designer to adjust the card`,
  forbidden: (rel, ids, dont) => `${rel} is inside the dont_touch of ${ids} (dont_touch: ${dont.join(" · ")}) — leave it as it is, or ask the designer to adjust the card`,
  record: (rel) => `${rel} is an owner or review record — only the main session writes it (task:approve, task:review); ask the main session`,
  elsewhere: (rel) => `${rel} is in the main folder or another lane, outside the worktree of this lane — edit only files in this worktree`,
};

const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
const line = (text) => `${MSG.prefix} ${oneLine(text)}`;

const realOf = (p) => {
  try {
    return (realpathSync.native ?? realpathSync)(p);
  } catch {
    return null;
  }
};

/** The path with every link followed, also for a file that does not exist yet (its folder is resolved and the rest is kept). Null when it cannot be told. */
export function realTarget(abs, depth = 0) {
  if (depth > LINK_LIMIT) return null;
  const whole = realOf(abs);
  if (whole) return whole;
  let st = null;
  try {
    st = lstatSync(abs);
  } catch {
    // not there
  }
  if (st?.isSymbolicLink()) {
    try {
      return realTarget(resolve(dirname(abs), readlinkSync(abs)), depth + 1); // a link whose target is not there yet
    } catch {
      return null;
    }
  }
  const up = dirname(abs);
  if (up === abs) return null;
  const head = realTarget(up, depth + 1);
  return head === null ? null : join(head, basename(abs));
}

/** The path as `/`-separated text relative to `root`, or null when it is not inside it. */
function insideOf(root, abs) {
  const rel = relative(root, abs);
  if (rel === "" || isAbsolute(rel) || rel === ".." || rel.startsWith("..\\") || rel.startsWith("../")) return rel === "" ? "" : null;
  return rel.split(/[\\/]+/).join("/");
}

const matcher = (globs, ci) => {
  const res = globs.map((g) => {
    const re = globToRegExp(toGlob(g));
    return ci ? new RegExp(re.source, "i") : re;
  });
  return (rel) => res.some((re) => re.test(rel));
};

/** Which cards bind this folder: a lane → its own card; the main folder → the cards in progress that are not a lane's. Each `{ id, file, touch, dontTouch }`. */
function boundCards(root, plan, linked) {
  if (linked) {
    let label = null;
    try {
      label = JSON.parse(readFileSync(join(root, ".saf-lane.json"), "utf8"))?.card;
    } catch {
      return { cards: [], why: "this worktree has no readable lane label (.saf-lane.json)" };
    }
    const card = typeof label === "string" ? plan.cards.get(label) : undefined;
    if (!card) return { cards: [], why: `the lane label names a card that is not in the plan (${oneLine(label)})` };
    const s = cardStatus(plan, card.id);
    return { cards: s === "in_progress" || s === "failed" ? [card] : [] };
  }
  return { cards: activeCards(plan).filter((c) => !plan.evidence.get(c.id)?.lane) };
}

/**
 * The hook's answer for the JSON Claude Code sends (`readInput` is that text, or a function that reads it — it is not called when the guard is off): `{ code: 2, line }` to refuse, `{ code: 0 }` to allow, `{ code: 0, line }` to allow with a line on stderr.
 * `opts.caseInsensitive` is for tests (default: by platform).
 */
export function editDecision(root, readInput, opts = {}) {
  const ci = opts.caseInsensitive ?? CASE_INSENSITIVE_PLATFORMS.includes(process.platform);
  const wt = worktreeOf(root);
  const linked = !!wt && !wt.main;
  const config = loadConfig(root);
  const mode = linked ? "strict" : config.workflow.editGuard ?? "warn";
  if (mode === "off") return { code: 0 };
  let input;
  try {
    input = JSON.parse(typeof readInput === "function" ? readInput() : readInput);
  } catch {
    return { code: 0, line: line(MSG.notJson) };
  }
  const given = PATH_FIELDS.map((k) => input?.tool_input?.[k]).find((v) => typeof v === "string" && v !== "");
  if (given === undefined) return { code: 0, line: line(MSG.noPath) };
  const plan = loadPlan(root, config);
  const { cards, why } = boundCards(root, plan, linked);
  if (!cards.length) return why ? { code: 0, line: line(MSG.noCard(why)) } : { code: 0 };

  const base = typeof input.cwd === "string" && input.cwd ? input.cwd : root;
  const lexical = resolve(base, given);
  const real = realTarget(lexical);
  const rootReal = realOf(root) ?? resolve(root);
  const roots = [...new Set([rootReal, resolve(root)])];
  const mainRoot = linked && commonDirOf(root) && basename(commonDirOf(root)) === ".git" ? dirname(commonDirOf(root)) : null;
  const mainReal = mainRoot ? realOf(mainRoot) ?? mainRoot : null;

  const allowed = matcher([...alwaysAllowed(config), ...cards.map((c) => c.file)], ci);
  const records = matcher(LANE_RECORDS, ci);
  const verdict = (abs) => {
    const rel = roots.map((r) => insideOf(r, abs)).find((r) => r !== null);
    if (rel === undefined) return mainReal && insideOf(mainReal, abs) !== null ? MSG.elsewhere(abs) : null;
    if (linked && records(rel)) return MSG.record(rel);
    if (allowed(rel)) return null;
    const ids = cards.map((c) => `card ${c.id}`).join(" and ");
    const touchOk = cards.filter((c) => matcher(c.touch, ci)(rel));
    if (touchOk.length === 0) return MSG.outside(rel, ids, [...new Set(cards.flatMap((c) => c.touch))]);
    if (touchOk.every((c) => matcher(c.dontTouch, ci)(rel))) return MSG.forbidden(rel, ids, [...new Set(touchOk.flatMap((c) => c.dontTouch))]);
    return null;
  };
  // both spellings must pass: the path as written (a link in touch must not reach a file outside it) and the path with its links followed
  const refusal = [lexical, ...(real && real !== lexical ? [real] : [])].map(verdict).find((v) => v !== null) ?? null;
  if (!refusal) return { code: 0 };
  return mode === "strict" ? { code: 2, line: line(refusal) } : { code: 0, line: line(refusal) };
}

/** Entry of `saf hook pre-edit`: the hook runs from the project folder. A bug in here is one line on stderr and exit 0 (rule 13). */
export function preEdit(cwd, readInput, opts) {
  try {
    const root = findRoot(cwd);
    return editDecision(root, readInput, opts);
  } catch (e) {
    return { code: 0, line: line(MSG.failed(String(e?.message ?? e).split("\n")[0])) };
  }
}
