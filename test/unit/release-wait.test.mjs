import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, LIB, card, cleanup, commitAll, git, gitRepo, lib, milestone, tmp, write } from "../helpers.mjs";
import { POLICY, checkWorkflow, main, makeContext, publishedCheck } from "../../scripts/release-check.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
const { CHECK_EXIT, supervise } = await lib("checkrun.mjs");
after(cleanup);

// Nothing here reaches npm, GitHub or a real clock: the registry is a fake runner and the sleeps advance a fake clock.
const WORKFLOW = readFileSync(join(REPO, ".github", "workflows", "release.yml"), "utf8").replace(/\r\n/g, "\n");
const CHECKRUN = join(LIB, "checkrun.mjs");
const E404 = { code: 1, out: "", err: "npm error code E404" };

/** A project with one released package; `npm view` is answered by `answer(clockMs)`; a sleep adds its length to the clock. */
function registry(answer) {
  const root = tmp("saf-wait-");
  write(root, "saf.config.json", { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on" } } });
  write(root, "package.json", { name: "demo-a", version: "0.5.0" });
  const clock = { ms: 0, sleeps: [], tries: 0 };
  const run = (cmd, args) => {
    assert.equal(cmd, "npm", "only the fake registry is asked");
    clock.tries++;
    return answer(clock.ms);
  };
  const sleep = async (ms) => {
    clock.sleeps.push(ms);
    clock.ms += ms;
  };
  return { root, clock, run, sleep };
}
const waitFor = (r) => publishedCheck(makeContext(r.root, r.run), ".", "0.5.0", { wait: true, sleep: r.sleep });

test("REL-AC-15 a package that shows on the registry after 150 s is found by --wait (exit 0)", async () => {
  const r = registry((ms) => (ms > 150000 ? { code: 0, out: "0.5.0\n", err: "" } : E404));
  const res = await waitFor(r);
  assert.equal(res.code, 0);
  assert.ok(r.clock.ms > 150000, `the clock passed 150 s (${r.clock.ms})`);
  assert.ok(r.clock.ms < POLICY.wait.totalMs);
});

test("REL-AC-15 a package that never shows: exit 1 after the sleeps add up to totalMs, growing, never above maxDelayMs", async () => {
  const r = registry(() => E404);
  const res = await waitFor(r);
  assert.equal(res.code, 1, "never the publish code");
  const { sleeps } = r.clock;
  assert.equal(sleeps.reduce((a, b) => a + b, 0), POLICY.wait.totalMs, "waited exactly the total, not less");
  assert.equal(sleeps[0], POLICY.wait.firstDelayMs);
  assert.ok(sleeps.every((s) => s <= POLICY.wait.maxDelayMs), "never above the largest delay");
  assert.ok(sleeps.slice(0, -1).every((s, i, a) => i === 0 || s >= a[i - 1]), "growing");
  assert.equal(sleeps[1], POLICY.wait.firstDelayMs * POLICY.wait.factor);
  assert.equal(r.clock.tries, sleeps.length + 1, "one try before each sleep and one at the end");
  assert.match(res.lines[0][1], new RegExp(`not there after waiting ${POLICY.wait.totalMs / 1000} s`));
  const plain = registry(() => E404);
  assert.equal((await publishedCheck(makeContext(plain.root, plain.run), ".", "0.5.0", { sleep: plain.sleep })).code, POLICY.notPublishedCode);
  assert.deepEqual(plain.clock.sleeps, [], "without --wait there is no sleep");
});

test("REL-AC-15 the command line stops with exit 1 and says how long it waited", async () => {
  const r = registry(() => E404);
  const lines = [];
  const code = await main(["published", ".", "0.5.0", "--wait"], { root: r.root, run: r.run, sleep: r.sleep, out: (l) => lines.push(l), err: (l) => lines.push(l) });
  assert.equal(code, 1);
  assert.match(lines.join(""), /waiting 600 s/);
});

test("REL-AC-15 the workflow check fails for a total wait whose two waits exceed the job's timeout-minutes, and passes for the real file", () => {
  const failed = () => checkWorkflow(WORKFLOW, { packages: [".", "packages/create-saf"] }).filter(([ok]) => !ok).map(([, l]) => l);
  assert.deepEqual(failed(), []);
  const keep = POLICY.wait.totalMs;
  try {
    POLICY.wait.totalMs = 15 * 60000; // 2 x 15 min + the other steps > 30 min
    assert.match(failed().join("\n"), /exceed the job's timeout-minutes/);
    POLICY.wait.totalMs = 60000;
    assert.deepEqual(failed(), []);
  } finally {
    POLICY.wait.totalMs = keep;
  }
  const shorter = WORKFLOW.replace(/timeout-minutes: \d+/, "timeout-minutes: 20");
  assert.match(checkWorkflow(shorter, { packages: [".", "packages/create-saf"] }).filter(([ok]) => !ok).map(([, l]) => l).join("\n"), /timeout-minutes/);
});

// ── REL-AC-16 · the supervisor reports a timeout only when its own timer fired ──────────────

const CHANGELOG = "# Changelog\n\n## Unreleased\n\n### Added\n\n- a thing\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n";
/** A project with a bare origin and M1 closed, ready for `prepareRelease` (same shape as release-check-tree.test.mjs). */
function project(checks) {
  const remote = tmp("saf-wait-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on", versionFiles: ["VERSION"], checks } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: "demo-pkg", version: "0.4.0" });
  write(root, "VERSION", "0.4.0\n");
  write(root, "CHANGELOG.md", CHANGELOG);
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, config: config.resolveConfig(raw) };
}
/** A `gh` fake that reports one finished, green run for the commit asked about (rule 28: --prepare reads CI of HEAD). */
const greenGh = () => {
  let sha = "";
  return (args) => {
    if (args[1] === "list") sha = args[args.indexOf("--commit") + 1];
    const run = { status: "completed", conclusion: "success", headSha: sha };
    return args[1] === "list" ? { code: 0, out: JSON.stringify([{ databaseId: 77, ...run }]), err: "" } : { code: 0, out: JSON.stringify({ ...run, jobs: [{ name: "test", status: "completed", conclusion: "success" }] }), err: "" };
  };
};
const prepare = (f) => {
  const real = rel.commandRunner(f.root);
  const gh = greenGh();
  const run = (cmd, args) => (cmd === "npm" ? E404 : cmd === "gh" ? gh(args) : real(cmd, args));
  const lines = [];
  const ctx = { root: f.root, config: f.config, run, now: () => new Date("2026-02-03T10:00:00Z") };
  return { code: rel.prepareRelease(ctx, "M1", { out: (s) => lines.push(s) }), text: lines.join("\n"), lines };
};

test("REL-AC-16 a check that prints the timeout marker itself and exits 1 is a failure with its line shown, not a timeout", () => {
  const f = project([`node -e "console.error('${rel.RELEASE.checkTimeoutMarker}'); console.error('my own line'); process.exit(1)"`]);
  const r = prepare(f);
  assert.equal(r.code, 1, r.text);
  assert.ok(r.lines.at(-1).includes("release check failed:") && r.lines.at(-1).includes("(exit 1)"), r.text);
  assert.ok(r.lines.includes(rel.RELEASE.checkTimeoutMarker) && r.lines.includes("my own line"), `every line of the check is kept: ${r.text}`);
  assert.ok(!r.text.includes("<stopped"), r.text);
});

test("REL-AC-16 a check that exits with the timeout code (or an interrupt code) itself is a plain failure, exit 1", () => {
  for (const code of [CHECK_EXIT.timeout, CHECK_EXIT.SIGINT, CHECK_EXIT.SIGTERM]) {
    const f = project([`node -e "console.error('${rel.RELEASE.checkTimeoutMarker}'); process.exit(${code})"`]);
    const r = prepare(f);
    assert.equal(r.code, 1, r.text);
    assert.ok(r.lines.at(-1).includes("release check failed:") && r.lines.at(-1).includes("(exit 1)"), `${code}: ${r.text}`);
    assert.ok(!r.text.includes("<stopped"), r.text);
  }
});

test("REL-AC-16 a check that really runs out of time is reported as a timeout, exit 124, the marker not printed", () => {
  const f = project([`node -e "console.log('slow start'); setTimeout(()=>{},60000)"`]);
  f.config.workflow.commandTimeoutMs = 1500;
  const r = prepare(f);
  assert.equal(r.code, 1, r.text);
  assert.ok(r.lines.at(-1).includes("(exit 124)"), r.text);
  assert.ok(r.text.includes("slow start") && r.text.includes("<stopped: exceeded 1.5s>"), r.text);
  assert.ok(!r.lines.includes(rel.RELEASE.checkTimeoutMarker), "the supervisor's own marker line is not shown");
});

/** A fake `spawn` and fake timers for the supervisor: nothing real runs, so the race is exact. */
function fakes() {
  const child = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null });
  const timers = [];
  const io = {
    spawn: () => child,
    killTree: (_c, sig) => io.kills.push(sig),
    exit: (c) => io.exits.push(c),
    err: (t) => io.errs.push(t),
    on: (sig, fn) => (io.handlers[sig] = fn),
    setTimeout: (fn, ms) => (timers.push({ fn, ms }), { unref() {} }),
    clearTimeout: () => {},
    windows: false,
    graceMs: 50,
    kills: [],
    exits: [],
    errs: [],
    handlers: {},
  };
  return { child, timers, io };
}

test("REL-AC-16 a check that exits 0 just as the timer fires passes: the timer sees the child gone and does nothing", () => {
  const { child, timers, io } = fakes();
  supervise("whatever", 1000, io);
  child.exitCode = 0; // the child has exited; its close event has not been delivered yet
  timers[0].fn(); // the timer fires now
  assert.deepEqual(io.kills, [], "nothing is killed");
  child.emit("close", 0);
  assert.deepEqual(io.exits, [0]);
  assert.deepEqual(io.errs, [], "no timeout marker");
});

test("REL-AC-16 a timer that fires while the check still runs stops its tree, prints the marker and exits 124", () => {
  const { child, timers, io } = fakes();
  supervise("whatever", 1000, io);
  timers[0].fn();
  assert.deepEqual(io.kills, ["SIGTERM"]);
  child.emit("close", null);
  assert.deepEqual(io.exits, [CHECK_EXIT.timeout]);
  assert.deepEqual(io.errs, [`${rel.RELEASE.checkTimeoutMarker}\n`]);
  assert.equal(timers.at(-1).ms, io.graceMs, "a shell that ignores SIGTERM is cut off after the grace time");
});

test("REL-AC-16 the supervisor's codes and marker are the ones release.mjs reads", () => {
  assert.equal(CHECK_EXIT.timeout, rel.RELEASE.timeoutExit);
  assert.deepEqual(Object.keys(rel.RELEASE.interruptExits).map(Number).sort(), [CHECK_EXIT.SIGINT, CHECK_EXIT.SIGTERM].sort());
  assert.equal(CHECK_EXIT.SIGTERM, CHECK_EXIT.SIGHUP);
  assert.match(readFileSync(CHECKRUN, "utf8"), new RegExp(`CHECK_TIMEOUT_MARKER = "${rel.RELEASE.checkTimeoutMarker}"`));
});

test("REL-AC-17 the supervisor stops on SIGINT, SIGTERM and SIGHUP with 130 / 143 and the whole group (fake processes)", () => {
  for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 143]]) {
    const { child, io } = fakes();
    supervise("whatever", 0, io);
    io.handlers[sig]();
    assert.deepEqual(io.kills, ["SIGTERM"], sig);
    child.emit("close", null);
    assert.deepEqual(io.exits, [code], sig);
    assert.ok(io.kills.includes("SIGKILL"), `${sig}: whatever is left in the group is killed`);
  }
  const win = fakes();
  win.io.windows = true;
  supervise("whatever", 0, win.io);
  assert.deepEqual(win.io.handlers, {}, "no signal handlers on Windows");
});

const POSIX_ONLY = process.platform === "win32" ? "POSIX only: a signal sent to the supervisor from inside the check has no Windows equivalent" : false;
for (const [sig, code] of [["INT", 130], ["TERM", 143]]) {
  test(`REL-AC-17 a stop signal (SIG${sig}) sent to the check supervisor is reported by task:release --prepare as stopped, exit ${code}, and undoes the release files`, { skip: POSIX_ONLY }, () => {
    const f = project([`kill -${sig} $PPID; sleep 30`]); // $PPID of the shell is the supervisor
    const before = { pkg: readFileSync(join(f.root, "package.json")), log: readFileSync(join(f.root, "CHANGELOG.md")) };
    const r = prepare(f);
    assert.equal(r.code, 1, r.text);
    assert.ok(r.lines.some((l) => l === `<stopped: interrupted by ${code === 130 ? "SIGINT" : "SIGTERM or SIGHUP"}>`), r.text);
    assert.ok(r.lines.at(-1).includes(`release check stopped:`) && r.lines.at(-1).includes(`(exit ${code})`), r.text);
    assert.equal(readFileSync(join(f.root, "VERSION"), "utf8"), "0.4.0\n", "the release files are back as they were");
    assert.deepEqual(readFileSync(join(f.root, "CHANGELOG.md")), before.log, "CHANGELOG.md is byte-identical");
    assert.deepEqual(readFileSync(join(f.root, "package.json")), before.pkg, "package.json is byte-identical");
    assert.equal(git(f.root, "diff", "--cached", "--name-only"), "", "nothing is staged");
  });
}

const waitUntil = async (fn, ms = 10000) => {
  for (let t = 0; t < ms; t += 50) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return fn();
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("REL-AC-17 SIGINT to the supervisor ends the check's process group and the supervisor exits 130", { skip: process.platform === "win32" ? "POSIX process groups and signals only: Windows ends a tree with taskkill and has no SIGINT to deliver to a process" : false }, async () => {
  const dir = tmp("saf-sigint-");
  const pidFile = join(dir, "child.pid");
  // a shell that starts a long sleeper as a child of its own, so the group holds the shell and the node process
  const command = `node -e "require('fs').writeFileSync(process.argv[1], String(process.pid)); setTimeout(()=>{},60000)" "${pidFile}" & wait`;
  const sup = spawn(process.execPath, [CHECKRUN, command, "0"], { stdio: "ignore" });
  const closed = new Promise((res) => sup.on("close", (code, signal) => res({ code, signal })));
  let pid = 0;
  try {
    assert.ok(await waitUntil(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() !== ""), "the check started its child");
    pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(alive(pid));
    sup.kill("SIGINT");
    const res = await closed;
    assert.equal(res.code, 130, JSON.stringify(res));
    assert.ok(await waitUntil(() => !alive(pid)), `the check's child ${pid} is gone`);
  } finally {
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
    if (sup.exitCode === null) sup.kill("SIGKILL");
  }
});
