import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, gitRepo, lib, planRepo, tmp as tmpDir, write } from "../helpers.mjs";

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
  assert.throws(() => task.startCard(fakeCtx(root, config), B, { restart: true }), /merge of T-M9-09 is running \(task:merge, started 2026-12-13T10:00:00\.000Z, process \d+; lock file .*MERGE_LOCK/);
  assert.throws(() => task.abandonCard(fakeCtx(root, config), B), /merge of T-M9-09 is running/);
  for (const step of ["--prepare", "--tag"]) {
    const r = await saf(root, "task", "release", "M1", step);
    assert.equal(r.code, 1, r.stderr);
    assert.match(r.stderr, /merge of T-M9-09 is running.*process \d+; lock file .*MERGE_LOCK.*nothing was changed/);
    assert.equal(r.stdout, "", "the refusal goes to stderr");
  }
  const dry = (await saf(root, "task", "release", "M1")).stdout;
  assert.match(dry, /✗ G-branch — .*merge of T-M9-09 is running/, "the dry run writes nothing, but G-branch reports the held lock (multi-milestone rule 20)");
  assert.match(dry, /nothing was changed/);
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
  assert.equal(lock.lockPath(root), join(realpathSync.native(root), ".git", "MERGE_LOCK"), "the same file, spelled by its real path");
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

test("PAR-AC-10 a merge that ends in a conflict (exit 4) leaves no lock (backlog B-184)", async () => {
  // src/a.js is always-allowed: both lanes may write it without a touch overlap, and the second merge really conflicts
  const { root, config } = await planRepo({
    config: { workflow: { lanes: { code: 3, main: 1 }, alwaysAllowed: ["src/a.js"] } },
    cards: [{ id: A, title: "alpha", touch: ["src/alpha.js"] }, { id: B, title: "beta", touch: ["src/beta.js"] }],
  });
  for (const [id, file] of [[A, "src/alpha.js"], [B, "src/beta.js"]]) {
    const dir = join(root, task.startCard(fakeCtx(root, config), id, { worktree: true }).worktree);
    write(dir, "src/a.js", `from ${id}\n`);
    write(dir, file, `${id}\n`);
    assert.equal((await task.verifyCard(fakeCtx(dir, loadConfig(dir)), id)).status, "done");
    commitAll(dir, `${id} work`);
  }
  await task.mergeCard(fakeCtx(root, config), A, { checks: [] });
  await assert.rejects(task.mergeCard(fakeCtx(root, config), B, { checks: [] }), (e) => e.exitCode === 4);
  assert.ok(!existsSync(lock.lockPath(root)), "lock removed after a conflict");
});

test("MMS-AC-16 a lock held by a release never tells the reader to delete the file because it is not a task:merge", async () => {
  const { root } = await twoCards();
  const path = holdLock(root, { card: "release M1" });
  const why = lock.lockedWhy(root);
  assert.match(why, /a release M1 is running \(task:release,/);
  assert.match(why, /not a task:release any more/);
  assert.doesNotMatch(why, /task:merge/);
  const hook = lock.preBashDecision(root, JSON.stringify({ tool_input: { command: "git commit -m x" }, cwd: root }));
  assert.equal(hook.code, 2);
  assert.match(hook.line, /wait for the release to finish/);
  assert.match(hook.line, /not a task:release any more/);
  assert.doesNotMatch(hook.line, /task:merge|the merge/);
  assert.ok(existsSync(path));
});

test("PAUSE-AC-02 a lock held by task:pause is named as a task:pause run in the refusal, the take-over error and the hook, and none of them says to delete the file", async () => {
  const { root } = await twoCards();
  const path = holdLock(root, { card: lock.PAUSE_HOLDER });
  const why = lock.lockedWhy(root);
  assert.match(why, /^a task:pause run is running \(task:pause, started 2026-12-13T10:00:00\.000Z, process \d+; lock file .*MERGE_LOCK\) — wait for it to finish/);
  assert.doesNotMatch(why, /delete|task:merge|merge of/);
  assert.throws(() => lock.takeMergeLock(root, "T-M1-01"), (e) => e instanceof lock.MergeLockHeld && /^a task:pause run has been running since 2026-12-13T10:00:00\.000Z \(process \d+; lock file /.test(e.message) && !/delete|merge of/.test(e.message));
  const hook = lock.preBashDecision(root, JSON.stringify({ tool_input: { command: "git commit -m x" }, cwd: root }));
  assert.equal(hook.code, 2);
  assert.match(hook.line, /^a task:pause run is running \(task:pause, started .*wait for the pause to finish$/);
  assert.doesNotMatch(hook.line, /delete|task:merge|the merge/);
  assert.ok(existsSync(path));
});

// ── the hook (rules 10-11) ──────────────────────────────────────────────────

/** Data, not logic: how much slower than `node -e 0` one `hook pre-bash` call without a lock may be (the module load of the engine, not a git call). */
const HOOK_MARGIN_MS = 150;

const hook = (cwd, command, extra = {}) =>
  spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd, encoding: "utf8", input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd, ...extra }) });

test("PAR-AC-08 with the lock held, a git write in the main folder exits 2 with one line; a lane, another command and a stale lock exit 0", async () => {
  const { root, config } = await twoCards();
  const ev = task.startCard(fakeCtx(root, config), A, { worktree: true });
  const lane = join(root, ev.worktree);
  holdLock(root, { card: "T-M9-09" });
  const cases = [
    [root, "git commit -m x", 2],
    [root, "git -C . stash", 2],
    [root, "npm test && git commit -m x", 2],
    [root, "cd src 2>/dev/null; git -c user.name=x reset --hard", 2],
    [root, `git -C ${JSON.stringify(root)} checkout main`, 2],
    [lane, "git commit -m x", 0],
    [lane, `git -C ${JSON.stringify(root)} merge x`, 2],
    [root, `cd ${JSON.stringify(lane)} && git commit -m x`, 0],
    [root, "npm test", 0],
    [root, "git status && git log --oneline && git diff", 0],
    [root, 'echo "git commit"', 0],
  ];
  for (const [cwd, command, code] of cases) {
    const r = hook(cwd, command);
    assert.equal(r.status, code, `${command} (in ${cwd === root ? "main" : "lane"}): ${r.stderr}`);
    if (code === 2) {
      assert.equal(r.stderr.trim().split("\n").length, 1, "one line");
      assert.match(r.stderr, /merge of T-M9-09 is running .* wait for the merge to finish/);
    } else assert.equal(r.stderr, "", "allowed without a word");
  }
  // another repository (separate, or nested in the project) is not held by this project's lock
  const other = gitRepo();
  const nested = join(root, "vendor", "nested");
  mkdirSync(nested, { recursive: true });
  gitRepo(nested);
  for (const [cwd, command] of [
    [other, "git commit -m x"],
    [root, `cd ${JSON.stringify(other)} && git commit -m x`],
    [root, `git -C ${JSON.stringify(other)} stash`],
    [root, `git -C ${JSON.stringify(nested)} commit -m x`],
    [nested, "git commit -m x"],
  ]) {
    const r = hook(cwd, command);
    assert.equal(r.status, 0, `${command} (in ${cwd}): ${r.stderr}`);
  }
  assert.equal(hook(root, `git -C ${JSON.stringify(other)} stash && git commit -m x`).status, 2, "a later git write in the main folder is still seen");
  const named = hook(root, "git commit -m x").stderr;
  assert.match(named, new RegExp(`process ${process.pid}; lock file .*MERGE_LOCK`), "the line names the process id and the lock file");
  for (const sub of lock.MERGE_LOCK_GIT) assert.equal(hook(root, `git ${sub}`).status, 2, sub);
  assert.deepEqual(lock.MERGE_LOCK_GIT, ["commit", "merge", "rebase", "stash", "reset", "checkout", "switch", "cherry-pick", "revert", "pull", "am", "add", "rm", "mv", "restore", "apply"]); // the last five: extension-points rule 7
  const broken = spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd: root, encoding: "utf8", input: "{not json" });
  assert.equal(broken.status, 0, "a parse problem never blocks");
  assert.equal(broken.stderr.trim().split("\n").length, 1, "one line on stderr");
  holdLock(root, { pid: deadPid() });
  assert.equal(hook(root, "git commit -m x").status, 0, "a stale lock blocks nothing");
});

test("PAR-AC-08 a hook name the engine does not know exits 0, never 2", () => {
  const r = spawnSync(process.execPath, [SAF, "hook", "pre-sleep"], { cwd: REPO, encoding: "utf8", input: "{}" });
  assert.equal(r.status, 0);
  assert.equal(r.stderr.trim().split("\n").length, 1, "one line on stderr");
});

test("PAR-AC-08 without a lock file every input exits 0, and the input is not read", async () => {
  const { root } = await twoCards();
  for (const command of ["git commit -m x", "git -C . stash", "npm test"]) assert.equal(hook(root, command).status, 0, command);
  let read = 0;
  assert.deepEqual(lock.preBash(root, () => (read++, "{}")), { code: 0 });
  assert.equal(read, 0, "readInput was never called");
  holdLock(root);
  assert.deepEqual(lock.preBash(root, () => (read++, JSON.stringify({ tool_input: { command: "npm test" } }))), { code: 0 });
  assert.equal(read, 1, "with a lock the input is read");
  const none = spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd: tmpDir(), encoding: "utf8", input: "{}" });
  assert.equal(none.status, 0, "outside a git folder there is no lock");
});

test("PAR-AC-08 one call without a lock costs no more than node -e 0 plus the margin", async () => {
  const { root } = await twoCards();
  const best = (args, n = 7) => Math.min(...Array.from({ length: n }, () => {
    const t = process.hrtime.bigint();
    spawnSync(process.execPath, args, { cwd: root, input: "{}", stdio: ["pipe", "ignore", "ignore"] });
    return Number(process.hrtime.bigint() - t) / 1e6;
  }));
  const base = best(["-e", "0"]);
  const hooked = best([SAF, "hook", "pre-bash"]);
  assert.ok(hooked <= base + HOOK_MARGIN_MS, `pre-bash ${hooked.toFixed(0)} ms · node -e 0 ${base.toFixed(0)} ms · margin ${HOOK_MARGIN_MS} ms`);
});

test("PAR-AC-09 setup adds the PreToolUse hook (matcher Bash) once, upgrade adds it to an older install once, other hooks stay", async () => {
  const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
  const { generate, refreshKitFiles, HOOKS } = await lib("generate.mjs");
  const root = gitRepo();
  generate(root, ANSWERS, { now: new Date("2026-01-02T03:04:05Z") });
  const file = join(root, ".claude/settings.json");
  const settings = () => JSON.parse(readFileSync(file, "utf8"));
  const pre = (s) => (s.hooks.PreToolUse ?? []).filter((g) => g.hooks.some((h) => h.command === HOOKS.PreToolUse[0].command));
  assert.equal(pre(settings()).length, 1);
  assert.equal(pre(settings())[0].matcher, "Bash");
  assert.match(pre(settings())[0].hooks[0].command, /^cd "\$CLAUDE_PROJECT_DIR" && node tools\/saf\/bin\/saf\.mjs hook pre-bash$/);
  const first = settings();
  generate(root, ANSWERS, { now: new Date("2026-01-02T03:04:06Z") });
  assert.deepEqual(settings(), first, "setup run again changes nothing");
  // an install from before this card: no PreToolUse, a hook of the project's own on the same event
  const old = settings();
  const own = { matcher: "Edit", hooks: [{ type: "command", command: "echo mine" }] };
  old.hooks.PreToolUse = [own];
  writeFileSync(file, `${JSON.stringify(old, null, 2)}\n`);
  const report = refreshKitFiles(root);
  assert.ok(report.written.some((w) => /settings\.json \(hook PreToolUse added\)/.test(w)), report.written.join(" · "));
  const now = settings();
  assert.deepEqual(now.hooks.PreToolUse[0], own, "the project's own hook is untouched");
  assert.equal(pre(now).length, 1);
  assert.deepEqual([now.hooks.SessionStart, now.hooks.Stop], [first.hooks.SessionStart, first.hooks.Stop], "SessionStart and Stop are unchanged");
  refreshKitFiles(root);
  assert.deepEqual(settings(), now, "upgrade twice adds it once");
  writeFileSync(file, "{not json");
  assert.ok(refreshKitFiles(root).warnings.some((w) => /settings\.json could not be read/.test(w)));
  assert.equal(readFileSync(file, "utf8"), "{not json", "an unreadable file is left as it is");
});

test("PAR-AC-09 a settings file with a hooks entry that is not a list does not stop setup or upgrade: it is skipped with a warning", async () => {
  const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
  const { generate, refreshKitFiles } = await lib("generate.mjs");
  const root = gitRepo();
  const file = join(root, ".claude/settings.json");
  write(root, ".claude/settings.json", { hooks: { PreToolUse: [{ matcher: "Edit", hooks: "echo mine" }], Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }], SessionStart: { odd: true } } });
  const { report } = generate(root, ANSWERS, { now: new Date("2026-01-02T03:04:05Z") });
  assert.ok(report.warnings.some((w) => /hooks\.PreToolUse has an entry whose hooks is not a list — skipped/.test(w)), report.warnings.join("\n"));
  assert.ok(report.warnings.some((w) => /hooks\.SessionStart is not a list/.test(w)));
  assert.equal(JSON.parse(readFileSync(file, "utf8")).hooks.PreToolUse.length, 3, "the odd entry stays, the two hooks (Bash and edit) are added next to it");
  write(root, ".claude/settings.json", { hooks: { PreToolUse: [{ hooks: 7 }] } });
  const up = refreshKitFiles(root);
  assert.ok(up.warnings.some((w) => /hooks\.PreToolUse has an entry whose hooks is not a list — skipped/.test(w)), up.warnings.join("\n"));
  assert.equal(JSON.parse(readFileSync(file, "utf8")).hooks.PreToolUse.length, 3);
  assert.equal(up.warnings.filter((w) => /hooks\.PreToolUse has an entry whose hooks is not a list/.test(w)).length, 1, "one warning for the event, not one per hook");
});
