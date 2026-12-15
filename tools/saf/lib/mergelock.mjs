import { randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { commonGitDir } from "./git.mjs";

/**
 * The merge lock (docs/specs/parallel-sessions.md rules 8-11): `task:merge` holds `MERGE_LOCK` in the git common folder while it works,
 * so SAF's commands and the `PreToolUse` hook can keep a commit in the main folder from swallowing the half-done merge.
 * This module reads nothing but files and uses no signal: process liveness is `process.kill(pid, 0)`, which Windows has too.
 */

/** Data, not logic: the lock file's name (in the git common folder) · the git sub-commands that write the main folder's branch, index or stash (rule 10). */
export const MERGE_LOCK = "MERGE_LOCK";
export const MERGE_LOCK_GIT = ["commit", "merge", "rebase", "stash", "reset", "checkout", "switch", "cherry-pick", "revert", "pull", "am"];
/** git options that come before the sub-command and take the next word as their value (the others are single words). */
const GIT_VALUE_OPTIONS = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"];

/** Data, not logic: how many times a take-over of a stale lock is tried before the lock counts as held. */
export const TAKE_ATTEMPTS = 3;
/** Data, not logic: a lock holder that starts with this is a release (`release <M>`, multi-milestone rule 20), not the merge of a card. */
export const RELEASE_HOLDER = "release ";
const byRelease = (card) => String(card).startsWith(RELEASE_HOLDER);
/** The holder as a sentence part and the command that runs: `a merge of T-M1-01` · `task:merge`, or `a release M1` · `task:release`. */
const holderOf = (card) => (byRelease(card) ? { what: `a ${card}`, command: "task:release", noun: "release" } : { what: `a merge of ${card}`, command: "task:merge", noun: "merge" });

/** Raised when another `task:merge` (or a release) holds the lock. */
export class MergeLockHeld extends Error {
  constructor(lock, path) {
    super(`${holderOf(lock.card).what} has been running since ${lock.at} (process ${lock.pid}; lock file ${path})`);
    this.lock = lock;
  }
}

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** The nearest folder from `start` up that has a `.git` entry (a folder = the main folder, a file = a linked worktree), without running git. */
export function worktreeOf(start) {
  let dir = resolve(start);
  for (;;) {
    const dot = join(dir, ".git");
    if (existsSync(dot)) return { root: dir, main: isDir(dot), dot };
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The git common folder of the work tree that holds `start`, read from `.git` and `commondir` files (no process started). Null when it cannot be read. */
export function commonDirOf(start) {
  const wt = worktreeOf(start);
  if (!wt) return null;
  if (wt.main) return wt.dot;
  try {
    const gitdir = readFileSync(wt.dot, "utf8").match(/^gitdir:\s*(.+?)\s*$/m)?.[1];
    if (!gitdir) return null;
    const own = resolve(wt.root, gitdir);
    return resolve(own, readFileSync(join(own, "commondir"), "utf8").trim());
  } catch {
    return null;
  }
}

/** Where the lock file lives for the project at `root`. */
export const lockPath = (root) => join(realOf(commonDirOf(root) ?? commonGitDir(root)), MERGE_LOCK);

/** The lock's content `{ card, pid, at, token }`; null when there is no file; `{ broken: true }` for a file that cannot be read. */
export function readLock(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    return e?.code === "ENOENT" ? null : { broken: true };
  }
  try {
    const info = JSON.parse(raw);
    return typeof info.card === "string" && Number.isInteger(info.pid) && typeof info.at === "string" && typeof info.token === "string" ? info : { broken: true };
  } catch {
    return { broken: true };
  }
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM"; // the process exists, it is another user's
  }
}

/** `{ state: "none" }` · `{ state: "held", card, at, pid }` · `{ state: "stale", … }` (a lock whose process is not running, or that cannot be read). */
export function lockState(root, alive = pidAlive) {
  let path;
  try {
    path = lockPath(root);
  } catch {
    return { state: "none" }; // not a git repository: no merge can be running here
  }
  const info = readLock(path);
  if (!info) return { state: "none" };
  if (info.broken) return { state: "stale", card: "?", at: "?", pid: 0 };
  return { state: alive(info.pid) ? "held" : "stale", card: info.card, at: info.at, pid: info.pid };
}

/** The refusal line of a command that moves the main folder's branch, or null when no merge is running. */
export function lockedWhy(root, alive = pidAlive) {
  const s = lockState(root, alive);
  return s.state === "held" ? `${holderOf(s.card).what} is running (${holderOf(s.card).command}, started ${s.at}, process ${s.pid}; lock file ${lockPath(root)} — if that process is not a ${holderOf(s.card).command} any more, delete the file) — wait for it to finish, then run this again` : null;
}

function link(path, info) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${info.token}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(info)}\n`, { flag: "wx" });
  try {
    linkSync(tmp, path); // a complete file or nothing: no reader sees a half-written lock
    return true;
  } catch (e) {
    if (e?.code === "EEXIST") return false;
    throw e;
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      // gone
    }
  }
}

/**
 * Take the lock for `card` (exclusive create). Returns `{ release(), tookOver, token }` — `tookOver` is the stale lock that was removed, or null.
 * Throws MergeLockHeld when a live process holds it. `alive` and `now` are for tests.
 */
export function takeMergeLock(root, card, { now = () => new Date().toISOString(), alive = pidAlive } = {}) {
  const path = lockPath(root);
  const info = { card, pid: process.pid, at: now(), token: randomBytes(8).toString("hex") };
  let tookOver = null;
  for (let attempt = 0; attempt < TAKE_ATTEMPTS; attempt++) {
    if (link(path, info)) return { tookOver, token: info.token, release: () => releaseMergeLock(path, info.token) };
    const held = readLock(path);
    if (!held) continue; // released between the two calls
    if (!held.broken && alive(held.pid)) throw new MergeLockHeld(held, path);
    // stale: remove exactly what was read, then try the exclusive create again (a rival that does the same loses the create)
    const again = readLock(path);
    if (again && JSON.stringify(again) === JSON.stringify(held)) {
      try {
        unlinkSync(path);
        tookOver = held.broken ? { card: "?", at: "?", pid: 0 } : held;
      } catch {
        // someone else removed it
      }
    }
  }
  throw new MergeLockHeld(readLock(path) ?? { card: "?", at: "?", pid: 0 }, path);
}

/** Remove the lock when it is still ours (the token matches). */
export function releaseMergeLock(path, token) {
  try {
    if (readLock(path)?.token === token) unlinkSync(path);
  } catch {
    // already gone
  }
}

// ── the PreToolUse hook (rules 10-11) ───────────────────────────────────────

/** Split a shell command line into simple commands, each a list of words; quotes are honoured, `;` `&&` `||` `|` `&` and line ends separate. */
export function simpleCommands(line) {
  const out = [];
  let words = [];
  let word = "";
  let has = false;
  let quote = "";
  const endWord = () => {
    if (has) words.push(word);
    word = "";
    has = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  const text = String(line);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
      else if (ch === "\\" && quote === '"' && i + 1 < text.length) word += text[++i];
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
    } else if (ch === "\\" && i + 1 < text.length) {
      word += text[++i];
      has = true;
    } else if (/\s/.test(ch) && ch !== "\n") endWord();
    else if (ch === "\n" || ch === ";" || ch === "&" || ch === "|") endCommand();
    else if (ch === "(" || ch === ")" || ch === "{" || ch === "}") endCommand();
    else {
      word += ch;
      has = true;
    }
  }
  endCommand();
  return out;
}

const realOf = (p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
};
const sameFolder = (a, b) => !!a && !!b && realOf(a) === realOf(b);

/** What one simple command does to the main folder: `{ sub, cwd }` of a git call (after `-C` and the other global options), or null for anything else. */
function gitCall(words, cwd) {
  let i = 0;
  while (i < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || ["env", "command", "sudo", "time", "nice"].includes(words[i]))) i++;
  if (!/(^|[\\/])git(\.exe)?$/i.test(words[i] ?? "")) return null;
  let at = cwd;
  for (i++; i < words.length; i++) {
    const w = words[i];
    if (w === "-C" && words[i + 1] !== undefined) at = resolve(at, words[++i]);
    else if (GIT_VALUE_OPTIONS.includes(w)) i++;
    else if (w.startsWith("-")) continue;
    else return { sub: w, cwd: at };
  }
  return null;
}

/**
 * The hook's decision for one Bash command: the git sub-commands of MERGE_LOCK_GIT that would run in the main folder, as a list of words, or null.
 * `cwd` is where the tool runs; a leading `cd <dir>` moves it. The target must be the main folder of the project whose git common folder is `common`: its own `.git` is a folder (a linked worktree has a `.git` file) and that folder is the lock's — another repository, or one nested in the project, is not held.
 */
export function mainFolderGit(command, cwd, common = commonDirOf(cwd)) {
  let at = cwd;
  for (const words of simpleCommands(command)) {
    if (words[0] === "cd" && words[1] !== undefined) {
      at = resolve(at, words[1]);
      continue;
    }
    const call = gitCall(words, at);
    if (call && MERGE_LOCK_GIT.includes(call.sub) && worktreeOf(call.cwd)?.main && sameFolder(commonDirOf(call.cwd), common)) return `git ${call.sub}`;
  }
  return null;
}

/** `saf hook pre-bash` (rule 10): with no lock file the answer is `{ code: 0 }` before `readInput` is called; otherwise `preBashDecision` of what it returns. */
export function preBash(root, readInput, opts) {
  const common = commonDirOf(root);
  if (!common || !existsSync(join(common, MERGE_LOCK))) return { code: 0 };
  return preBashDecision(root, readInput(), opts);
}

/** The hook's answer for `input` (the JSON Claude Code sends) while a lock exists: `{ code: 2, line }` to block, `{ code: 0 }` to allow, `{ code: 0, line }` to allow with one line on stderr. */
export function preBashDecision(root, rawInput, { alive = pidAlive } = {}) {
  const lock = lockState(root, alive);
  if (lock.state !== "held") return { code: 0 };
  let input;
  try {
    input = JSON.parse(rawInput);
  } catch {
    return { code: 0, line: "saf hook pre-bash: the hook input is not JSON — nothing was checked" };
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return { code: 0, line: "saf hook pre-bash: the hook input has no tool_input.command — nothing was checked" };
  const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : root;
  const hit = mainFolderGit(command, cwd, commonDirOf(root));
  return hit ? { code: 2, line: `${holderOf(lock.card).what} is running (${holderOf(lock.card).command}, started ${lock.at}, process ${lock.pid}; lock file ${lockPath(root)}) — ${hit} in the main folder would swallow it: wait for the ${holderOf(lock.card).noun} to finish (if that process is not a ${holderOf(lock.card).command} any more, delete the lock file)` } : { code: 0 };
}
