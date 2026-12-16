import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, fakeCtx, lib, planRepo, tmp } from "../helpers.mjs";

const task = await lib("task.mjs");
const tm = await lib("testmode.mjs");
const { IS_WINDOWS, taskRunner } = await lib("run.mjs");
after(cleanup);

/** Fast quick rounds, failing test names, interrupted runs and the machine's failures (docs/specs/fix-rounds.md). */
const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const saf = (cwd, ...args) => spawnSync(process.execPath, [SAF, ...args], { cwd, encoding: "utf8" });
const MARKER = (root) => join(root, ".git", "saf", "interrupted-verify.json");
const ID = "T-M1-01";

const A_TEST = 'import test from "node:test";\nimport { a } from "../lib/a.mjs";\ntest("a is 2", () => { if (a !== 2) throw new Error("a"); });\n';
const QUICK_FILES = { "lib/a.mjs": "export const a = 1;\n", "test/a.test.mjs": A_TEST };
const QUICK_CARD = { id: ID, touch: ["lib/a.mjs"], criteria: ["npm test"] };
const quickConfig = (workflow = {}, testFiles = "node --test {files}") => ({ stack: { packageManager: "none", commands: { test: "npm test", ...(testFiles === null ? {} : { testFiles }) } }, workflow: { testMode: "every-card", ...workflow } });

test("FIXR-AC-01 --quick runs the targeted command over the test that reads a touched file instead of the full suite, records quick: true and does not set the card to done", async () => {
  const { root, config } = await planRepo({ config: quickConfig(), cards: [QUICK_CARD], files: QUICK_FILES });
  const ctx = fakeCtx(root, config);
  task.startCard(ctx, ID);
  writeFileSync(join(root, "lib/a.mjs"), "export const a = 2;\n");
  const ev = await task.verifyCard(ctx, ID, { quick: true });
  assert.deepEqual(ctx.ran, [tm.targetedCommand(config, ["test/a.test.mjs"])]);
  assert.ok(!ctx.ran.includes("npm test"));
  assert.equal(ev.quick, true);
  assert.equal(ev.round.pass, true);
  assert.deepEqual(ev.round.commands.map((c) => c.cmd), [tm.targetedCommand(config, ["test/a.test.mjs"])]);
  assert.notEqual(ev.status, "done");
  assert.equal(ev.verified, undefined, "a quick round is never recorded as a verify");
  assert.equal(ev.attempts, 0, "a quick round is not an attempt of the card");
  assert.doesNotMatch(readFileSync(join(root, "docs/plan/STATE.md"), "utf8"), new RegExp(`${ID}[^\\n]*done`));
  // the full verify afterwards is unchanged: the full suite runs and the card passes
  const full = await task.verifyCard(ctx, ID);
  assert.equal(full.status, "done");
  assert.equal(full.quick, undefined);
  assert.equal(full.round, undefined);
  assert.equal(ctx.ran.at(-1), "npm test");
});

test("FIXR-AC-01 the CLI runs the targeted command for --quick and ends with the line that says the pass still needs task:verify", async () => {
  const { root, config } = await planRepo({ config: quickConfig(), cards: [QUICK_CARD], files: QUICK_FILES });
  assert.equal(saf(root, "task", "start", ID).status, 0);
  writeFileSync(join(root, "lib/a.mjs"), "export const a = 2;\n");
  const r = saf(root, "task", "verify", ID, "--quick");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(r.stderr.includes(`▶ ${tm.targetedCommand(config, ["test/a.test.mjs"])}`), r.stderr);
  assert.doesNotMatch(r.stderr, /▶ npm test/);
  const lines = r.stdout.trim().split(/\r?\n/);
  assert.equal(lines.at(-1), `quick round — run node tools/saf/bin/saf.mjs task verify ${ID} for the pass`);
  const evidence = JSON.parse(readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8"));
  assert.equal(evidence.quick, true);
  assert.equal(evidence.status, "in_progress");
  assert.equal(evidence.attempts, 0);
});

test("FIXR-AC-02 --quick without stack.commands.testFiles is refused with the reason and nothing runs", async () => {
  const { root, config } = await planRepo({ config: quickConfig({}, null), cards: [QUICK_CARD], files: QUICK_FILES });
  const ctx = fakeCtx(root, config);
  task.startCard(ctx, ID);
  const before = readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8");
  await assert.rejects(task.verifyCard(ctx, ID, { quick: true }), /--quick.*stack\.commands\.testFiles/);
  assert.deepEqual(ctx.ran, []);
  assert.equal(readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8"), before, "no evidence is written");
  const r = saf(root, "task", "verify", ID, "--quick");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /testFiles/);
  assert.doesNotMatch(r.stderr, /▶/);
});

const manyLines = 'const out = []; for (let i = 1; i <= 200; i++) out.push(i === 3 ? "not ok 3 - parses dates" : `line ${i}`); console.log(out.join("\\n"));\n';
const outRepo = async (workflow = {}) => planRepo({ config: { workflow }, cards: [{ id: ID, touch: ["src/**"], criteria: ["node scripts/out.mjs"] }], files: { "scripts/out.mjs": manyLines } });

test("FIXR-AC-03 the default keepDefault keeps a failing test line from the middle of a long output; [] keeps nothing beyond the tail", async () => {
  const kept = await outRepo();
  assert.deepEqual(kept.config.workflow.keepDefault, ["^not ok ", "✖ ", "FAIL "]);
  const ctx = fakeCtx(kept.root, kept.config, { run: taskRunner(kept.root, {}) });
  task.startCard(ctx, ID);
  const ev = await task.verifyCard(ctx, ID);
  assert.equal(ev.status, "done");
  assert.deepEqual(ev.verified.commands[0].kept, ["not ok 3 - parses dates"]);
  assert.ok(!ev.verified.commands[0].tail.includes("not ok 3 - parses dates"), "it is not in the tail");

  const off = await outRepo({ keepDefault: [] });
  const ctxOff = fakeCtx(off.root, off.config, { run: taskRunner(off.root, {}) });
  task.startCard(ctxOff, ID);
  const evOff = await task.verifyCard(ctxOff, ID);
  assert.ok(!("kept" in evOff.verified.commands[0]), JSON.stringify(evOff.verified.commands[0]));
});

test("FIXR-AC-03 keepDefault is added to the card's own keep patterns, and keepDefault patterns are checked by the config", async () => {
  const root = tmp();
  const run = taskRunner(root, {});
  const r = await run(`node -e "console.log('p95=41');console.log('FAIL x');console.log('plain')"`, { keep: ["p95=\\d+"], keepDefault: ["FAIL "] });
  assert.deepEqual(r.kept, ["p95=41", "FAIL x"]);
  const quiet = await run(`node -e "console.log('plain')"`, { keepDefault: ["FAIL "] });
  assert.ok(!("kept" in quiet), "defaults alone leave no empty kept list in a record");
  const { validateConfig } = await lib("config.mjs");
  assert.deepEqual(validateConfig({ version: 1, workflow: { keepDefault: [], cleanup: "", infraErrors: [] } }), []);
  assert.match(validateConfig({ version: 1, workflow: { keepDefault: ["("] } }).join("\n"), /keepDefault/);
  assert.match(validateConfig({ version: 1, workflow: { infraErrors: ["("] } }).join("\n"), /infraErrors/);
  assert.notDeepEqual(validateConfig({ version: 1, workflow: { cleanup: 3 } }), []);
});

// ── interrupted runs ────────────────────────────────────────────────────────

const LONG = 'console.log(`long-started ${process.pid}`);\nsetTimeout(() => {}, 120000);\n';
const MARK = 'import { appendFileSync } from "node:fs";\nappendFileSync(process.argv[2], "cleaned\\n");\n';
const SAW = 'import { existsSync, writeFileSync } from "node:fs";\nwriteFileSync(process.argv[3], String(existsSync(process.argv[2])));\n';
const BAD_CLEAN = 'import { appendFileSync } from "node:fs";\nappendFileSync(process.argv[2], "tried\\n");\nprocess.exit(3);\n';

async function interruptRepo(cleanupScript = "scripts/mark.mjs") {
  const dir = tmp("saf-fixr-");
  const paths = { cleaned: join(dir, "cleaned.txt"), saw: join(dir, "saw.txt") };
  const cmd = (script, file) => `node ${script} ${JSON.stringify(file)}`;
  const saw = (id, touch) => ({ id, touch: [touch], criteria: [`${cmd("scripts/saw.mjs", paths.cleaned)} ${JSON.stringify(paths.saw)}`] });
  const made = await planRepo({
    config: { workflow: { cleanup: cmd(cleanupScript, paths.cleaned) } },
    cards: [{ id: ID, touch: ["src/**"], criteria: ["node scripts/long.mjs"] }, saw("T-M1-02", "src2/**"), saw("T-M1-03", "src3/**")],
    files: { "scripts/long.mjs": LONG, "scripts/mark.mjs": MARK, "scripts/saw.mjs": SAW, "scripts/bad-clean.mjs": BAD_CLEAN },
  });
  return { ...made, paths };
}
/** Starts the card, runs `task:verify --verbose`, waits for the long command to print its pid on stderr, sends the signal and waits for the exit. */
async function interrupted(root, signal = "SIGINT") {
  assert.equal(saf(root, "task", "start", ID).status, 0);
  const child = spawn(process.execPath, [SAF, "task", "verify", ID, "--verbose"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  const started = new Promise((resolve) => {
    child.stderr.on("data", (d) => {
      stderr += d;
      const m = /long-started (\d+)/.exec(stderr);
      if (m) resolve(Number(m[1]));
    });
    child.on("close", () => resolve(null));
  });
  const pid = await started;
  assert.ok(pid, `the long command started: ${stderr}`);
  const closed = new Promise((resolve) => child.on("close", (code) => resolve(code)));
  child.kill(signal);
  return { code: await closed, stderr, pid };
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const lines = (file) => readFileSync(file, "utf8").split("\n").filter(Boolean);

test("FIXR-AC-04 SIGINT to a running verify stops the command, runs workflow.cleanup once, removes the marker and exits 130", { skip: IS_WINDOWS && "a real SIGINT cannot be sent to a child process on Windows" }, async () => {
  const { root, paths } = await interruptRepo();
  const r = await interrupted(root);
  assert.equal(r.code, 130, r.stderr);
  assert.equal(alive(r.pid), false, "the long command is gone");
  assert.deepEqual(lines(paths.cleaned), ["cleaned"], "the cleanup ran exactly once");
  assert.ok(!existsSync(MARKER(root)), "the marker is removed after a cleanup that worked");
  assert.match(r.stderr, /SIGINT/);
  const ev = JSON.parse(readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8"));
  assert.equal(ev.attempts, 0, "an interrupted verify is not an attempt");
});

test("FIXR-AC-04 a cleanup that fails gives one warning and the exit code is still the signal's; the marker stays for the next verify", { skip: IS_WINDOWS && "a real SIGTERM cannot be sent to a child process on Windows" }, async () => {
  const { root, paths } = await interruptRepo("scripts/bad-clean.mjs");
  const r = await interrupted(root, "SIGTERM");
  assert.equal(r.code, 143, r.stderr);
  assert.equal(r.stderr.split(/\r?\n/).filter((l) => /workflow\.cleanup failed/.test(l)).length, 1, r.stderr);
  assert.ok(existsSync(MARKER(root)), "the cleanup did not work: the next verify tries again");
  assert.deepEqual(lines(paths.cleaned), ["tried"]);
});

test("FIXR-AC-05 a marker left by an interrupted verify makes the next verify of another card run the cleanup before its first command, and the marker is gone", async () => {
  const { root, paths } = await interruptRepo();
  mkdirSync(join(root, ".git", "saf"), { recursive: true });
  writeFileSync(MARKER(root), `${JSON.stringify({ at: "2026-12-16T00:00:00.000Z", signal: "SIGINT", card: ID, tries: 0 })}\n`);
  assert.equal(saf(root, "task", "start", "T-M1-02").status, 0);
  const r = saf(root, "task", "verify", "T-M1-02");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(readFileSync(paths.saw, "utf8"), "true", "the cleanup had already run when the first command started");
  assert.deepEqual(lines(paths.cleaned), ["cleaned"]);
  assert.ok(!existsSync(MARKER(root)));
  assert.match(r.stderr, /interrupted/);
});

test("FIXR-AC-05 a cleanup that fails before the next verify keeps the marker for one more try, then the marker is removed", async () => {
  const { root, paths } = await interruptRepo("scripts/bad-clean.mjs");
  mkdirSync(join(root, ".git", "saf"), { recursive: true });
  writeFileSync(MARKER(root), `${JSON.stringify({ at: "2026-12-16T00:00:00.000Z", signal: "SIGINT", card: ID, tries: 0 })}\n`);
  for (const [card, markerAfter] of [["T-M1-02", true], ["T-M1-03", false]]) {
    assert.equal(saf(root, "task", "start", card).status, 0);
    const r = saf(root, "task", "verify", card);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(existsSync(MARKER(root)), markerAfter, `after the verify of ${card}`);
  }
  assert.deepEqual(lines(paths.cleaned), ["tried", "tried"], "tried twice, not on every verify");
});

test("FIXR-AC-05 without a marker no cleanup runs", async () => {
  const { root, paths } = await interruptRepo();
  assert.equal(saf(root, "task", "start", "T-M1-02").status, 0);
  const r = saf(root, "task", "verify", "T-M1-02");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(readFileSync(paths.saw, "utf8"), "false");
  assert.ok(!existsSync(paths.cleaned));
});

// ── the machine broke, not the card ─────────────────────────────────────────

const POOL = "Error response from daemon: all predefined address pools have been fully subnetted";
const failing = (tail) => async (cmd) => ({ cmd, exit: 1, ms: 1, tail });

test("FIXR-AC-06 a failing command whose output matches infraErrors is not measured: infra in the evidence, the attempt count unchanged", async () => {
  const { root, config } = await planRepo({ config: { workflow: { infraErrors: ["address pool"] } }, cards: [{ id: ID, touch: ["src/**"], criteria: ["docker compose up"] }] });
  const ctx = fakeCtx(root, config, { run: failing(["starting", POOL]) });
  task.startCard(ctx, ID);
  const ev = await task.verifyCard(ctx, ID);
  assert.equal(ev.infra, "address pool");
  assert.equal(ev.attempts, 0);
  assert.notEqual(ev.status, "done");
  assert.ok(!ev.failures, "it is not a failed attempt");
  const saved = JSON.parse(readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8"));
  assert.equal(saved.infra, "address pool");
  assert.equal(saved.attempts, 0);
  // a failure that matches nothing is still a failed attempt
  const plain = fakeCtx(root, config, { run: failing(["expected 1 got 2"]) });
  const evPlain = await task.verifyCard(plain, ID);
  assert.equal(evPlain.attempts, 1);
  assert.equal(evPlain.status, "failed");
  assert.equal(evPlain.infra, undefined);
  assert.equal(evPlain.round, undefined, "a counted verify drops the marks of the not-measured run");
});

test("FIXR-AC-06 the CLI exits 75 and says the machine failed, not the card", async () => {
  const { root } = await planRepo({
    config: { workflow: { infraErrors: ["address pool"] } },
    cards: [{ id: ID, touch: ["src/**"], criteria: ["node scripts/pool.mjs"] }],
    files: { "scripts/pool.mjs": `console.error(${JSON.stringify(POOL)});\nprocess.exit(1);\n` },
  });
  assert.equal(saf(root, "task", "start", ID).status, 0);
  const r = saf(root, "task", "verify", ID);
  assert.equal(r.status, 75, r.stderr + r.stdout);
  assert.match(r.stdout, /not measured/);
  assert.match(r.stdout, /address pool/);
  assert.doesNotMatch(r.stdout, /did not pass/);
  const ev = JSON.parse(readFileSync(join(root, `docs/plan/evidence/${ID}.json`), "utf8"));
  assert.equal(ev.attempts, 0);
});

test("FIXR-AC-06 a pattern that only an early line matches still makes the run not measured, though hundreds of failures follow it", async () => {
  const early = `console.log(${JSON.stringify(POOL)});\nfor (let i = 0; i < 500; i++) console.log("not ok " + i + " - starts");\nprocess.exit(1);\n`;
  const { root, config } = await planRepo({ config: { workflow: { infraErrors: ["address pool"] } }, cards: [{ id: ID, touch: ["src/**"], criteria: ["node scripts/early.mjs"] }], files: { "scripts/early.mjs": early } });
  const ctx = fakeCtx(root, config, { run: taskRunner(root, {}) });
  task.startCard(ctx, ID);
  const ev = await task.verifyCard(ctx, ID);
  assert.ok(!ev.round.commands[0].tail.some((l) => /address pool/.test(l)), "the line is not in the tail the evidence keeps");
  assert.equal(ev.infra, "address pool");
  assert.equal(ev.attempts, 0);
  assert.equal(ev.round.commands[0].infra, "address pool");
});
