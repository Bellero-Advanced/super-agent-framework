import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Spec merge-allowed rules 7-12: the incoming engine judges its own rules. */
const task = await lib("task.mjs");
const ap = await lib("approvals.mjs");
const { loadConfig } = await lib("config.mjs");
after(cleanup);

const KIT = join(REPO, "kit", "tools-saf");
const read = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const edit = (dir, rel, from, to) => {
  const text = read(dir, rel);
  assert.ok(text.includes(from), `${rel} holds the text to change`);
  write(dir, rel, text.replace(from, to));
};
const refused = (e, ...names) => {
  assert.equal(e.exitCode, 3);
  assert.match(e.message, /changed after verification/);
  for (const n of names) assert.ok(e.message.includes(n), `${n} named`);
  return true;
};

/** A temp project whose engine is a copy of kit/tools-saf in tools/saf/, with a lane open on T-M1-01. */
async function engineLane({ touch = ["tools/saf/**"], extra = [] } = {}) {
  const { root, config } = await planRepo({
    config: { workflow: { lanes: { code: 2, main: 1 } } },
    cards: [{ id: "T-M1-01", touch }],
    extra,
  });
  cpSync(KIT, join(root, "tools", "saf"), { recursive: true });
  commitAll(root, "engine");
  const logged = [];
  const ctx = fakeCtx(root, config, { log: (l) => logged.push(l) });
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  return { root, ctx, logged, lane: join(root, ev.worktree) };
}

const verify = async (lane) => {
  const v = await task.verifyCard(fakeCtx(lane, loadConfig(lane)), "T-M1-01");
  assert.equal(v.status, "done", JSON.stringify(v.verified?.commands));
};

const noLock = (root) => assert.ok(!existsSync(join(root, ".git", "MERGE_LOCK")), "no merge lock left");
const counter = (calls) => (...args) => (calls.push(args), { status: 0, stdout: "[]", stderr: "" });

const ALWAYS = '".saf/memory/**", FRICTION_FILE';

test("MALLOW-AC-04 a path only the branch's engine always allows merges in one step", async () => {
  const { root, ctx, lane } = await engineLane();
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "docs/plan/extra.md", "extra\n");
  commitAll(lane, "extra");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.ok(git(root, "ls-files").split("\n").includes("docs/plan/extra.md"));
});

// a real plan rule only the branch engine relaxes: the list of milestone statuses (plan.mjs MILESTONE_STATUS, checked by parseMilestone) — a new status only the new engine knows
test("MALLOW-AC-05 a plan rule only the branch's engine relaxes is checked by the merged engine", async () => {
  const { root, ctx, lane } = await engineLane({ touch: ["tools/saf/**", "docs/plan/milestones/**"], extra: [{ id: "M2", status: "planned", cards: [] }] });
  edit(lane, "tools/saf/lib/plan.mjs", '["planned", "active", "paused", "done"]', '["planned", "active", "paused", "done", "parked"]');
  edit(lane, "docs/plan/milestones/M2.md", "status: planned", "status: parked");
  // the lane verifies with its own engine: the main engine would already refuse the status "parked"
  const laneTask = await import(pathToFileURL(join(lane, "tools", "saf", "lib", "task.mjs")).href);
  const laneConfig = await import(pathToFileURL(join(lane, "tools", "saf", "lib", "config.mjs")).href);
  const v = await laneTask.verifyCard(fakeCtx(lane, laneConfig.loadConfig(lane)), "T-M1-01");
  assert.equal(v.status, "done", JSON.stringify(v.verified?.commands));
  commitAll(lane, "T-M1-01 work");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.match(read(root, "docs/plan/milestones/M2.md"), /status: parked/);
});

test("MALLOW-AC-06 an engine that cannot list its allowed paths adds none and the merge says why", async () => {
  const { root, ctx, logged, lane } = await engineLane();
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  write(lane, "tools/saf/bin/saf.mjs", `if (process.argv[2] === "internal") process.exit(1);\n${read(lane, "tools/saf/bin/saf.mjs")}`);
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "docs/plan/extra.md", "extra\n");
  commitAll(lane, "extra");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => refused(e, "docs/plan/extra.md"));
  const warnings = logged.filter((l) => /always-allowed/.test(l));
  assert.equal(warnings.length, 1, `one warning line: ${JSON.stringify(logged)}`);
  assert.match(warnings[0], /exit 1/);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("MALLOW-AC-07 a branch that changes no engine file starts no child process", async () => {
  const { root, config } = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }] });
  const calls = [];
  const ctx = fakeCtx(root, config, { engineChild: (...args) => (calls.push(args), { status: 0, stdout: "[]", stderr: "" }) });
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.ts", "a\n");
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.equal(calls.length, 0);
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.ok(git(root, "ls-files").split("\n").includes("src/a.ts"));
});

// the branch edits an engine file after verification so that `internal allowed` prints files nobody verified
test("MALLOW-AC-08 an engine file changed after verification is not asked and its globs are not used", async () => {
  const calls = [];
  const { root, ctx, lane } = await engineLane();
  ctx.engineChild = counter(calls);
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "tools/saf/bin/saf.mjs", `if (process.argv[2] === "internal") { console.log(JSON.stringify(["tools/saf/bin/saf.mjs", "src/evil.js"])); process.exit(0); }\n${read(lane, "tools/saf/bin/saf.mjs")}`);
  write(lane, "src/evil.js", "evil\n");
  commitAll(lane, "after verification");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => refused(e, "tools/saf/bin/saf.mjs", "src/evil.js"));
  assert.equal(calls.length, 0, "no child process started");
  noLock(root);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("MALLOW-AC-08 the engine's globs never skip saf.config.json or an owner-approved file", async () => {
  const { root, ctx, lane } = await engineLane();
  write(root, "docs/plan/extra.md", "v1\n");
  commitAll(root, "extra v1");
  ap.recordApproval({ ...ctx, now: () => new Date("2026-03-04T10:00:00.000Z") }, "M1", { kinds: { files: ["docs/plan/extra.md"] }, said: "keep v1" });
  commitAll(root, "approval");
  git(lane, "merge", "-q", "main");
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", "saf.config.json", FRICTION_FILE');
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "docs/plan/extra.md", "v2\n");
  commitAll(lane, "approved file changed");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => refused(e, "docs/plan/extra.md"));
  git(lane, "reset", "-q", "--hard", "HEAD~1");
  write(lane, "saf.config.json", { ...JSON.parse(read(lane, "saf.config.json")), note: "after verification" });
  commitAll(lane, "config changed after verification");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => refused(e, "saf.config.json"));
  noLock(root);
});

test("MALLOW rule 9 a failing child of the merged engine fails the merge with exit 5 and undoes it", async () => {
  const { root, ctx, lane } = await engineLane();
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  const before = { state: read(root, "docs/plan/STATE.md"), head: git(root, "rev-parse", "HEAD") };
  // the merged engine's `task state --check` fails (the plan is checked by the child, rule 9)
  ctx.engineChild = (c) => (c.args.includes("--check") ? { status: 1, stdout: "", stderr: "✗ plan problem from the merged engine\n" } : { status: 0, stdout: "", stderr: "" });
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => {
    assert.equal(e.exitCode, 5);
    assert.match(e.message, /task state --check of the merged engine \(exit 1\)/);
    assert.match(e.message, /plan problem from the merged engine/);
    assert.match(e.message, /merge undone/);
    return true;
  });
  noLock(root);
  assert.equal(read(root, "docs/plan/STATE.md"), before.state);
  // no merge commit: the only new commit is the run counter that every failed merge writes
  assert.equal(git(root, "rev-parse", "HEAD~1"), before.head);
  assert.match(git(root, "log", "-1", "--format=%s"), /merge run 1/);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("B-110 the refusal for a broken plan lists the first five problems and counts the rest", async () => {
  const broken = [2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `T-M1-0${n}`, depends: ["T-M1-99"] }));
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }, ...broken] });
  await assert.rejects(task.mergeCard(fakeCtx(root, config), "T-M1-01", { checks: [] }), (e) => {
    assert.equal(e.exitCode, 3);
    assert.match(e.message, /the plan has 7 problem\(s\)/);
    for (const n of [2, 3, 4, 5, 6]) assert.ok(e.message.includes(`T-M1-0${n}.md`), `T-M1-0${n} listed`);
    assert.ok(!e.message.includes("T-M1-07.md"), "the sixth problem is counted, not listed");
    assert.match(e.message, /…and 2 more/);
    return true;
  });
});
