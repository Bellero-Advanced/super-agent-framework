import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** The merge lock (docs/specs/parallel-sessions.md rules 8-9): task:merge holds MERGE_LOCK; SAF's commands that move the main folder wait. */
const task = await lib("task.mjs");
const lock = await lib("mergelock.mjs");
const { loadConfig } = await lib("config.mjs");
after(cleanup);

const run = promisify(execFile);
const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const saf = (root, ...args) => run(process.execPath, [SAF, ...args], { cwd: root }).then((r) => ({ code: 0, ...r }), (e) => ({ code: e.code, stdout: e.stdout, stderr: e.stderr }));

const A = "T-M1-01";
const B = "T-M1-02";

const twoCards = () =>
  planRepo({
    config: { workflow: { lanes: { code: 3, main: 1 } } },
    cards: [
      { id: A, title: "alpha", touch: ["src/alpha.js"] },
      { id: B, title: "beta", touch: ["src/beta.js"] },
    ],
  });

/** Open a lane, change a file, verify, commit — the card is ready for task:merge. */
async function readyLane(root, config, id, file) {
  const ev = task.startCard(fakeCtx(root, config), id, { worktree: true });
  const dir = join(root, ev.worktree);
  write(dir, file, `${id}\n`);
  assert.equal((await task.verifyCard(fakeCtx(dir, loadConfig(dir)), id)).status, "done");
  commitAll(dir, `${id} work`);
}

/** A process id that is not running: the id of a child that has already exited. */
const deadPid = () => spawnSync(process.execPath, ["-e", "0"], { stdio: "ignore" }).pid;

/** Write a lock file as another `task:merge` would. */
const holdLock = (root, { card = "T-M9-09", pid = process.pid, at = "2026-12-13T10:00:00.000Z" } = {}) => {
  const path = lock.lockPath(root);
  writeFileSync(path, `${JSON.stringify({ card, pid, at, token: "other" })}\n`);
  return path;
};

test("PAR-AC-07 a held lock refuses task:merge, task:start, task:abandon and the release steps, each naming the locked card", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, "src/alpha.js");
  task.startCard(fakeCtx(root, config), B); // a started main-folder card to abandon
  const path = holdLock(root);
  const before = git(root, "rev-parse", "HEAD");
  await assert.rejects(task.mergeCard(fakeCtx(root, config), A, { checks: [] }), (e) => {
    assert.equal(e.exitCode, 3);
    assert.match(e.message, /merge of T-M9-09 has been running since 2026-12-13T10:00:00\.000Z/);
    return true;
  });
  assert.throws(() => task.startCard(fakeCtx(root, config), B, { restart: true }), /merge of T-M9-09 is running \(task:merge, started 2026-12-13T10:00:00\.000Z\)/);
  assert.throws(() => task.abandonCard(fakeCtx(root, config), B), /merge of T-M9-09 is running/);
  for (const step of ["--prepare", "--tag"]) {
    const r = await saf(root, "task", "release", "M1", step);
    assert.equal(r.code, 1, r.stderr);
    assert.match(r.stdout, /merge of T-M9-09 is running.*nothing was changed/);
  }
  assert.doesNotMatch((await saf(root, "task", "release", "M1")).stdout, /merge of T-M9-09/, "the dry run writes nothing, so the lock does not hold it");
  assert.equal(git(root, "rev-parse", "HEAD"), before);
  assert.ok(existsSync(path), "the lock of the other merge is not touched");
  assert.equal(JSON.parse(readFileSync(path, "utf8")).token, "other");
});

test("PAR-AC-07 a lock whose process is gone is taken over with one line, and does not block the other commands", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, "src/alpha.js");
  const path = holdLock(root, { card: "T-M9-09", pid: deadPid() });
  assert.equal(lock.lockedWhy(root), null, "a stale lock does not hold the commands");
  const lines = [];
  const r = await task.mergeCard(fakeCtx(root, config, { log: (l) => lines.push(l) }), A, { checks: [] });
  assert.match(r.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(lines.filter((l) => /stale merge lock/.test(l)).length, 1, lines.join("\n"));
  assert.match(lines.find((l) => /stale merge lock/.test(l)), /stale merge lock of T-M9-09 .*is not running\) — taken over/);
  assert.ok(!existsSync(path), "released after the merge");
});

test("PAR-AC-07 while the lock is held a live second take is refused and a released lock can be taken again", async () => {
  const { root } = await twoCards();
  const first = lock.takeMergeLock(root, A);
  assert.equal(first.tookOver, null);
  assert.throws(() => lock.takeMergeLock(root, B), (e) => e instanceof lock.MergeLockHeld && e.lock.card === A && e.lock.pid === process.pid);
  assert.equal(lock.lockState(root).state, "held");
  first.release();
  assert.equal(lock.lockState(root).state, "none");
  lock.takeMergeLock(root, B).release();
  assert.ok(!existsSync(lock.lockPath(root)));
});

test("PAR-AC-07 the lock lives in the git common folder, the same file for the main folder and a lane worktree", async () => {
  const { root, config } = await twoCards();
  const ev = task.startCard(fakeCtx(root, config), A, { worktree: true });
  const lane = join(root, ev.worktree);
  assert.equal(lock.lockPath(lane), lock.lockPath(root));
  assert.equal(lock.lockPath(root), join(root, ".git", "MERGE_LOCK"));
  holdLock(root);
  assert.equal(lock.lockState(lane).state, "held", "a lane sees the lock the main folder holds");
});

test("PAR-AC-10 a merge whose check fails leaves no lock", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, "src/alpha.js");
  await assert.rejects(task.mergeCard(fakeCtx(root, config), A, { checks: ["FAIL check"] }), (e) => e.exitCode === 5);
  assert.ok(!existsSync(lock.lockPath(root)), "lock removed after a failed check");
  assert.equal(git(root, "status", "--porcelain"), "", "the merge was undone");
});

test("PAR-AC-10 a merge refused after the lock was taken, and one that throws, leave no lock", async () => {
  const { root, config } = await twoCards();
  await assert.rejects(task.mergeCard(fakeCtx(root, config), "T-M1-77", { checks: [] }), (e) => e.exitCode === 3);
  assert.ok(!existsSync(lock.lockPath(root)), "lock removed after a refusal");
  holdLock(root, { pid: deadPid() });
  const boom = fakeCtx(root, config, { log: () => { throw new Error("log broke"); } });
  await assert.rejects(task.mergeCard(boom, A, { checks: [] }), /log broke/);
  assert.ok(!existsSync(lock.lockPath(root)), "lock removed after an error");
});
