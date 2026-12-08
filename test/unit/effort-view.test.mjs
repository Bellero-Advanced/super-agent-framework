import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

test("PROG-AC-08 one card: starts, verify runs, review rounds and merge runs reach the report", async () => {
  const { root, config } = await planRepo({ cards: CARDS, config: { workflow: { lanes: { code: 2, main: 1 } } } });
  const ctx = fakeCtx(root, config);
  const red = { ...ctx, run: async (cmd) => ({ cmd, exit: 1, ms: 1, tail: ["boom"] }) };
  // main folder: start, verify fails, verify passes, the review fails and reopens the card
  task.startCard(ctx, "T-M1-01");
  write(root, "src/a.ts", "a\n");
  assert.equal((await task.verifyCard(red, "T-M1-01")).status, "failed");
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"], note: "x" });
  commitAll(root, "card 1 main run");
  // restart as a lane: the old counts move to before
  const lane = task.startCard(ctx, "T-M1-01", { restart: true, worktree: true });
  assert.deepEqual(lane.before, { starts: 1, attempts: 2 });
  const dir = join(root, lane.worktree);
  const lctx = fakeCtx(dir, loadConfig(dir));
  const lred = { ...lctx, run: red.run };
  await task.verifyCard(lred, "T-M1-01");
  await task.verifyCard(lred, "T-M1-01");
  assert.equal((await task.verifyCard(lctx, "T-M1-01")).status, "done");
  commitAll(dir, "T-M1-01 work");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: ["FAIL"] }), (e) => e.exitCode === 5);
  assert.equal(git(root, "status", "--porcelain"), "", "the main folder stays clean");
  assert.equal(evidence(root, "T-M1-01").merges, 1);
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.equal(evidence(root, "T-M1-01").merges, 2);
  assert.equal(git(root, "status", "--porcelain"), "");
  rv.recordReview(ctx, "T-M1-01", "pass");

  const text = report(root, loadConfig(root));
  assert.match(text, /^## Where the effort went$/m);
  assert.match(text, /^\| T-M1-01 \| implementer \| 2 \| 5 \| 2 \(1\) \| 2 \|$/m);
  assert.match(text, /^\| Total \| \| 2 \| 5 \| 2 \(1\) \| 2 \|$/m);
  assert.match(text, /^- T-M1-01: 9 \(5 verify · 2 review · 2 merge\)$/m);
  assert.doesNotMatch(text, /^- T-M1-02:/m, "a card with nothing counted is not listed");
  assert.match(text, /Token use is not recorded: the engine cannot read it\./);
  assert.ok(text.indexOf("## Budget") < text.indexOf("## Where the effort went"));
});

test("PROG-AC-08 a merge whose plan check fails rolls back cleanly, counts the run, and the next merge works", async () => {
  const { root, config } = await planRepo({ cards: CARDS, config: { workflow: { lanes: { code: 2, main: 1 }, alwaysAllowed: ["docs/plan/tasks/**"] } } });
  const ctx = fakeCtx(root, config);
  const lane = task.startCard(ctx, "T-M1-02", { worktree: true });
  const dir = join(root, lane.worktree);
  write(dir, "lib/b.ts", "b\n");
  assert.equal((await task.verifyCard(fakeCtx(dir, loadConfig(dir)), "T-M1-02")).status, "done");
  write(dir, "docs/plan/tasks/M1/T-M1-02.md", readFileSync(join(dir, "docs/plan/tasks/M1/T-M1-02.md"), "utf8").replace("depends: []", "depends:\n  - \"T-M1-77\""));
  commitAll(dir, "T-M1-02 work and a plan the main folder rejects");
  const head = git(root, "rev-parse", "HEAD");
  await assert.rejects(task.mergeCard(ctx, "T-M1-02", { checks: [] }), (e) => e.exitCode === 5 && /task:state --check/.test(e.message) && !/undoing the merge failed/.test(e.message));
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.equal(existsSync(join(root, ".git", "MERGE_HEAD")), false, "no merge left in progress");
  assert.equal(git(root, "rev-list", "--count", `${head}..HEAD`), "1");
  assert.equal(git(root, "log", "-1", "--format=%s"), "chore(plan): T-M1-02 merge run 1");
  assert.equal(git(root, "diff", "--name-only", head, "HEAD"), task.evidencePath("T-M1-02"));
  // the lane repairs its plan; the next merge succeeds and counts run 2
  write(dir, "docs/plan/tasks/M1/T-M1-02.md", readFileSync(join(dir, "docs/plan/tasks/M1/T-M1-02.md"), "utf8").replace(/depends:\n  - "T-M1-77"/, "depends: []"));
  commitAll(dir, "repair");
  await task.mergeCard(ctx, "T-M1-02", { checks: [] });
  assert.equal(evidence(root, "T-M1-02").merges, 2);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("PROG-AC-08 guard: evidence without the new fields counts as zero (rule 16)", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  write(root, task.evidencePath("T-M1-01"), { id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: "2026-01-01T00:00:00.000Z", base: "x", dirty: {} }, attempts: 3 });
  commitAll(root, "old evidence");
  const text = report(root, config);
  assert.match(text, /^\| T-M1-01 \| implementer \| 1 \| 3 \| 0 \(0\) \| 0 \|$/m);
});
