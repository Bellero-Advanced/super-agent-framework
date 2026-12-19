import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import nativePath, { basename, dirname, join, resolve } from "node:path";
import { findRoot, loadConfig } from "./config.mjs";
import { globToRegExp, toGlob } from "./glob.mjs";
import { activeCards, alwaysAllowed, EVIDENCE_DIR, loadPlan } from "./plan.mjs";
import { commonDirOf, worktreeOf } from "./mergelock.mjs";

/**
 * `saf hook pre-edit` (docs/specs/extension-points.md rules 10-13): an edit of a file outside the card's `touch`, or inside its `dont_touch`,
 * is refused when it happens (exit 2) instead of at `task:verify`. The hook reads the config, the plan, the evidence, the lane label and the git
 * folder links of the worktrees (no process is started), runs nothing, and never blocks because of its own bug (rule 13): whatever it cannot read
 * is one line on stderr and exit 0. The lane is found from the edited file's real path (the hook itself runs from the main folder).
 */

/** Data, not logic: the values of `workflow.editGuard` (the default is warn) · what a lane may not edit besides outside-touch files (rule 11, E40) · the input field that names the file, per tool. */
export const EDIT_GUARD_MODES = ["off", "warn", "strict"];
export const LANE_RECORDS = [`${EVIDENCE_DIR}/**`];
export const LANE_LABEL = ".saf-lane.json";
export const PATH_FIELDS = ["file_path", "notebook_path"];
/** Data, not logic: the platforms whose file systems ignore case (a path then matches a glob whatever its case). */
export const CASE_INSENSITIVE_PLATFORMS = ["win32", "darwin"];
/** Data, not logic: how many links one path may go through before it counts as unreadable. */
const LINK_LIMIT = 40;

const MSG = {
  prefix: "saf hook pre-edit:",
  failed: (why) => `the hook failed (${why}) — nothing was checked`,
  notJson: "the hook input is not JSON — nothing was checked",
  noPath: "the hook input names no file (tool_input.file_path or tool_input.notebook_path) — nothing was checked",
  noCard: (why) => `${why} — nothing was checked`,
  outside: (rel, ids, touch) => `${rel} is outside the touch of ${ids} (touch: ${touch.join(" · ")}) — edit only what the card lists, or ask the designer to adjust the card`,
  forbidden: (rel, ids, dont) => `${rel} is inside the dont_touch of ${ids} (dont_touch: ${dont.join(" · ")}) — leave it as it is, or ask the designer to adjust the card`,
  record: (rel, id) => `${rel} is the card file or an evidence record of lane card ${id} — the engine and the main session write it (task:verify, task:approve, task:review); ask the main session`,
  elsewhere: (rel) => `${rel} is in the main folder or another lane, outside the worktree of this lane — edit only files in this worktree`,
  links: (rel) => `${rel} goes through more than ${LINK_LIMIT} links or a link that cannot be followed — refused, because where the edit lands is not known`,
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

class LinkLimit extends Error {}

/** The path with every link followed, also for a file that does not exist yet (its folder is resolved and the rest is kept). Null when it cannot be told; throws LinkLimit past LINK_LIMIT links. */
export function realTarget(abs, state = { links: 0 }) {
  const whole = realOf(abs);
  if (whole) return whole;
  let st = null;
  try {
    st = lstatSync(abs);
  } catch {
    // not there
  }
  if (st?.isSymbolicLink()) {
    if (++state.links > LINK_LIMIT) throw new LinkLimit();
    try {
      const folder = realTarget(dirname(abs), state); // a relative link is relative to the folder the link is really in
      return folder === null ? null : realTarget(resolve(folder, readlinkSync(abs)), state); // a link whose target is not there yet
    } catch (e) {
      if (e instanceof LinkLimit) throw e;
      return null;
    }
  }
  const up = dirname(abs);
  if (up === abs) return null;
  const head = realTarget(up, state);
  return head === null ? null : join(head, basename(abs));
}

/** The path as `/`-separated text relative to `root`, or null when it is not inside it (`ci`: the letters are compared in lower case, the text keeps the case it was written in). */
export function insideOf(root, abs, ci, path = nativePath) {
  const fold = (part) => (ci ? part.toLowerCase() : part);
  // Resolve dot segments with the host path rules, then compare components
  // ourselves: win32.relative compares them case-insensitively in both modes.
  const base = path.resolve(root).split(path.sep);
  const target = path.resolve(abs).split(path.sep);
  if (base.at(-1) === "") base.pop(); // a volume root ends in a separator
  if (!base.every((part, i) => target[i] !== undefined && fold(part) === fold(target[i]))) return null;
  const rel = target.slice(base.length).join("/");
  if (rel.startsWith("..\\")) return null;
  return rel.split(/[\\/]+/).join("/");
}

const matcher = (globs, ci) => {
  const res = globs.map((g) => {
    const re = globToRegExp(toGlob(g));
    return ci ? new RegExp(re.source, "i") : re;
  });
  return (rel) => res.some((re) => re.test(rel));
};

const sameFolder = (a, b, ci) => {
  const [x, y] = [realOf(a) ?? resolve(a), realOf(b) ?? resolve(b)];
  return ci ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** The lane a worktree folder is: `{ root, card }` when it is a linked worktree of the repository of `repo` with a readable lane label, `{ root, bad }` when the label is there but unreadable, else null. */
function laneAt(wt, repo, ci) {
  if (!wt || wt.main) return null;
  const mine = commonDirOf(wt.root);
  const theirs = commonDirOf(repo);
  if (!mine || !theirs || !sameFolder(mine, theirs, ci)) return null;
  let text;
  try {
    text = readFileSync(join(wt.root, LANE_LABEL), "utf8");
  } catch {
    return null; // a linked worktree without a label is not a lane
  }
  try {
    const card = JSON.parse(text)?.card;
    return typeof card === "string" ? { root: wt.root, card } : { root: wt.root, bad: "the lane label names no card" };
  } catch {
    return { root: wt.root, bad: `the lane label (${LANE_LABEL}) cannot be read` };
  }
}

/**
 * The hook's answer for the JSON Claude Code sends (`readInput` is that text, or a function that reads it): `{ code: 2, line }` to refuse, `{ code: 0 }` to allow,
 * `{ code: 0, line }` to allow with a line on stderr. `root` is the folder the hook runs from; `opts.caseInsensitive` is for tests (default: by platform).
 */
export function editDecision(root, readInput, opts = {}) {
  const ci = opts.caseInsensitive ?? CASE_INSENSITIVE_PLATFORMS.includes(process.platform);
  const here = worktreeOf(root);
  const sessionLane = laneAt(here, root, ci); // the hook runs from a lane worktree: it may only edit that one
  const config = loadConfig(root);
  const mode = config.workflow.editGuard ?? "warn";
  let input;
  try {
    input = JSON.parse(typeof readInput === "function" ? readInput() : readInput);
  } catch {
    return !sessionLane && mode === "off" ? { code: 0 } : { code: 0, line: line(MSG.notJson) };
  }
  const given = PATH_FIELDS.map((k) => input?.tool_input?.[k]).find((v) => typeof v === "string" && v !== "");
  if (given === undefined) return !sessionLane && mode === "off" ? { code: 0 } : { code: 0, line: line(MSG.noPath) };

  const base = typeof input.cwd === "string" && input.cwd ? input.cwd : root;
  const lexical = resolve(base, given);
  let real = null;
  let tooManyLinks = false;
  try {
    real = realTarget(lexical);
  } catch (e) {
    if (!(e instanceof LinkLimit)) throw e;
    tooManyLinks = true;
  }
  const mainRoot = commonDirOf(root) && basename(commonDirOf(root)) === ".git" ? dirname(commonDirOf(root)) : null;
  const outsideLane = sessionLane ? [mainRoot, mainRoot ? resolve(mainRoot, config.workflow.worktreeDir) : null].filter(Boolean).map((p) => realOf(p) ?? p) : [];
  const notes = [];

  /** What one spelling of the path gets: null (allowed) or `{ text, strict }`. */
  const verdict = (abs) => {
    let wt = null;
    try {
      wt = worktreeOf(abs);
    } catch {
      return null;
    }
    const lane = laneAt(wt, root, ci);
    if (sessionLane) {
      // a lane session edits its own worktree only: the main folder and the other lanes (wherever worktreeDir puts them) are not its files
      if (!lane || !sameFolder(lane.root, sessionLane.root, ci)) return lane || outsideLane.some((p) => insideOf(p, abs, ci) !== null) ? { text: MSG.elsewhere(abs), strict: true } : null;
    }
    if (lane) return judgeLane(lane, abs, tooManyLinks);
    if (!wt?.main) return null; // not a file of this repository's main folder (judgeMain checks it is this project's)
    return judgeMain(abs);
  };

  const rootsOf = (r) => [...new Set([realOf(r) ?? resolve(r), resolve(r)])];

  function judgeLane(lane, abs, limit) {
    let laneConfig;
    let plan;
    try {
      laneConfig = loadConfig(lane.root);
      plan = loadPlan(lane.root, laneConfig);
    } catch (e) {
      notes.push(line(MSG.failed(String(e?.message ?? e).split("\n")[0])));
      return null;
    }
    if (lane.bad) return (notes.push(line(MSG.noCard(lane.bad))), null);
    const card = plan.cards.get(lane.card);
    if (!card) return (notes.push(line(MSG.noCard(`the lane label names a card that is not in the plan (${oneLine(lane.card)})`))), null);
    if (limit) return { text: MSG.links(abs), strict: true };
    const rel = rootsOf(lane.root).map((r) => insideOf(r, abs, ci)).find((r) => r !== null);
    if (rel === undefined) return null;
    if (matcher([...LANE_RECORDS, card.file], ci)(rel)) return { text: MSG.record(rel, card.id), strict: true };
    if (matcher(alwaysAllowed(laneConfig), ci)(rel)) return null;
    const ids = `card ${card.id}`;
    if (!matcher(card.touch, ci)(rel)) return { text: MSG.outside(rel, ids, card.touch), strict: true };
    if (matcher(card.dontTouch, ci)(rel)) return { text: MSG.forbidden(rel, ids, card.dontTouch), strict: true };
    return null;
  }

  function judgeMain(abs) {
    if (mode === "off") return null;
    const plan = loadPlan(root, config);
    const cards = activeCards(plan).filter((c) => !plan.evidence.get(c.id)?.lane);
    if (!cards.length) return null;
    if (tooManyLinks) return { text: MSG.links(abs), strict: mode === "strict" };
    const rel = rootsOf(root).map((r) => insideOf(r, abs, ci)).find((r) => r !== null);
    if (rel === undefined) return null;
    if (matcher([...alwaysAllowed(config), ...cards.map((c) => c.file)], ci)(rel)) return null;
    const ids = cards.map((c) => `card ${c.id}`).join(" and ");
    const touchOk = cards.filter((c) => matcher(c.touch, ci)(rel));
    if (!touchOk.length) return { text: MSG.outside(rel, ids, [...new Set(cards.flatMap((c) => c.touch))]), strict: mode === "strict" };
    if (touchOk.every((c) => matcher(c.dontTouch, ci)(rel))) return { text: MSG.forbidden(rel, ids, [...new Set(touchOk.flatMap((c) => c.dontTouch))]), strict: mode === "strict" };
    return null;
  }

  // both spellings must pass: the path as written (a link in touch must not reach a file outside it) and the path with its links followed
  const spellings = [lexical, ...(real && real !== lexical ? [real] : [])];
  const found = spellings.map(verdict).find((v) => v !== null) ?? null;
  const extra = notes.length ? { line: notes[0] } : {};
  if (!found) return { code: 0, ...extra };
  return found.strict ? { code: 2, line: line(found.text) } : { code: 0, line: line(found.text) };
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
