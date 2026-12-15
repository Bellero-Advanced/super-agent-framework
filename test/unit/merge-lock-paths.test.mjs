import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, git, gitRepo, lib, tmp, write } from "../helpers.mjs";

/** The merge lock knows a folder by any spelling of its path (docs/specs/parallel-sessions.md rules 7-11). */
const lock = await lib("mergelock.mjs");
after(cleanup);

const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const real = (p) => realpathSync.native(p);

const hook = (cwd, command) =>
  spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd, encoding: "utf8", input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd }) });

/** A second spelling of a folder: a link to it made in the test's own temp folder ("junction" needs no rights on Windows, and is ignored elsewhere). */
const linkTo = (target) => {
  const link = join(tmp("saf-link-"), "spelled");
  symlinkSync(target, link, "junction");
  return link;
};

/** The 8.3 short name of a folder on Windows when it differs from the long one, else null. */
const shortName = (p) => {
  if (process.platform !== "win32") return null;
  const r = spawnSync("cmd", ["/c", "for", "%I", "in", `("${p}")`, "do", "@echo", "%~sI"], { encoding: "utf8" });
  const s = r.status === 0 ? r.stdout.trim() : "";
  return s && s !== p ? s : null;
};

/** A project with one commit and a linked worktree (the lane), the lock held by another process. */
function project() {
  const root = gitRepo();
  write(root, "a.txt", "a\n");
  commitAll(root, "first");
  const lane = join(tmp("saf-lane-"), "lane");
  git(root, "worktree", "add", "-q", "-b", "lane", lane);
  writeFileSync(lock.lockPath(root), `${JSON.stringify({ card: "T-M9-09", pid: process.pid, at: "2026-12-13T10:00:00.000Z", token: "other" })}\n`);
  return { root, lane };
}

test("PAR-AC-07 the lock is the same file for the main folder through any spelling of its path, and for a lane", () => {
  const { root, lane } = project();
  const want = join(real(root), ".git", "MERGE_LOCK");
  const spellings = [root, linkTo(root)];
  const short = shortName(root);
  if (short) spellings.push(short);
  for (const s of spellings) assert.equal(real(lock.lockPath(s)), real(want), s);
  for (const s of [lane, linkTo(lane)]) assert.equal(real(lock.lockPath(s)), real(want), s);
  assert.equal(lock.lockState(linkTo(lane)).state, "held");
});

test("PAR-AC-08 with the lock held, git -C <another spelling of main> exits 2 from the lane, and a commit in the lane exits 0 through either spelling", () => {
  const { root, lane } = project();
  const mains = [linkTo(root)];
  const short = shortName(root);
  if (short) mains.push(short);
  for (const m of mains) {
    const r = hook(lane, `git -C ${JSON.stringify(m)} merge x`);
    assert.equal(r.status, 2, `${m}: ${r.stderr}`);
  }
  for (const l of [lane, linkTo(lane)]) {
    const r = hook(l, "git commit -m x");
    assert.equal(r.status, 0, `${l}: ${r.stderr}`);
    assert.equal(r.stderr, "");
  }
});
