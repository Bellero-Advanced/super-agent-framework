import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Effort view (docs/specs/owner-progress.md rules 14-16, scenario PROG-AC-08). */
const task = await lib("task.mjs");
const rv = await lib("reviews.mjs");
const { loadPlan } = await lib("plan.mjs");
const { loadConfig } = await lib("config.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
after(cleanup);

const evidence = (root, id) => JSON.parse(readFileSync(join(root, task.evidencePath(id)), "utf8"));
const report = (root, config) => renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (f) => readFileSync(join(root, f), "utf8") }, "M1");
const CARDS = [
  { id: "T-M1-01", touch: ["src/**"] },
  { id: "T-M1-02", touch: ["lib/**"] },
];

test("PROG-AC-08 starts, verify runs, review rounds and merge runs reach the report", async () => {
  const { root, config } = await planRepo({ cards: CARDS, config: { workflow: { lanes: { code: 2, main: 1 } } } });
  const ctx = fakeCtx(root, config);
  // card 1: started, verified twice, restarted, verified three times
  const red = { ...ctx, run: async (cmd) => ({ cmd, exit: 1, ms: 1, tail: ["boom"] }) };
  task.startCard(ctx, "T-M1-01");
  write(root, "src/a.ts", "a\n");
  assert.equal((await task.verifyCard(red, "T-M1-01")).status, "failed");
  await task.verifyCard(red, "T-M1-01");
  task.startCard(ctx, "T-M1-01", { restart: true });
  const ev = evidence(root, "T-M1-01");
  assert.deepEqual(ev.before, { starts: 1, attempts: 2 });
  assert.equal(ev.attempts, 0);
  await task.verifyCard(red, "T-M1-01");
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"], note: "x" });
  await task.verifyCard(ctx, "T-M1-01");
  rv.recordReview(ctx, "T-M1-01", "pass");
  commitAll(root, "card 1");
  // card 2: a lane merged once with failing checks and once passing
  const lane = task.startCard(ctx, "T-M1-02", { worktree: true });
  const dir = join(root, lane.worktree);
  write(dir, "lib/b.ts", "b\n");
  const lctx = fakeCtx(dir, loadConfig(dir));
  assert.equal((await task.verifyCard(lctx, "T-M1-02")).status, "done");
  commitAll(dir, "T-M1-02 work");
  await assert.rejects(task.mergeCard(ctx, "T-M1-02", { checks: ["FAIL"] }), (e) => e.exitCode === 5);
  assert.equal(git(root, "status", "--porcelain"), "", "the main folder stays clean");
  assert.equal(evidence(root, "T-M1-02").merges, 1);
  assert.match(git(root, "log", "-1", "--format=%s"), /chore\(plan\): T-M1-02 merge run 1/);
  await task.mergeCard(ctx, "T-M1-02", { checks: [] });
  assert.equal(evidence(root, "T-M1-02").merges, 2);
  assert.equal(git(root, "status", "--porcelain"), "");

  const text = report(root, loadConfig(root));
  assert.match(text, /^## Where the effort went$/m);
  assert.match(text, /^\| T-M1-01 \| implementer \| 2 \| 5 \| 2 \(1\) \| 0 \|$/m);
  assert.match(text, /^\| T-M1-02 \| implementer \| 1 \| 1 \| 0 \(0\) \| 2 \|$/m);
  assert.match(text, /^\| Total \| \| 3 \| 6 \| 2 \(1\) \| 2 \|$/m);
  assert.match(text, /^- T-M1-01: 7 \(5 verify · 2 review · 0 merge\)$/m);
  assert.match(text, /Token use is not recorded: the engine cannot read it\./);
  assert.ok(text.indexOf("## Budget") < text.indexOf("## Where the effort went"));
});

test("PROG-AC-08 guard: evidence without the new fields counts as zero (rule 16)", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  write(root, task.evidencePath("T-M1-01"), { id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: "2026-01-01T00:00:00.000Z", base: "x", dirty: {} }, attempts: 3 });
  commitAll(root, "old evidence");
  const text = report(root, config);
  assert.match(text, /^\| T-M1-01 \| implementer \| 1 \| 3 \| 0 \(0\) \| 0 \|$/m);
});
