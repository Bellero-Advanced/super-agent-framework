import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Shared append-only files (workflow.sharedAppend): no overlap in the parallel pick, a union merge in task:merge. */
const task = await lib("task.mjs");
const plan = await lib("plan.mjs");
const { loadConfig } = await lib("config.mjs");
const { pickParallel } = await lib("parallel.mjs");
after(cleanup);

const read = (root, f) => readFileSync(join(root, f), "utf8");
const BASE = "# Changelog\n\n## Unreleased\n\n### Changed\n\n## 1.0.0\n\n- first\n";
const A = "T-M1-01";
const B = "T-M1-02";

const twoCards = (config = {}) =>
  planRepo({
    config: { workflow: { lanes: { code: 3, main: 1 }, ...config } },
    files: { "CHANGELOG.md": BASE },
    cards: [
      { id: A, title: "alpha", touch: ["src/alpha.js", "CHANGELOG.md"] },
      { id: B, title: "beta", touch: ["src/beta.js", "CHANGELOG.md"] },
    ],
  });

/** Open a lane, change files, verify, commit — the card is ready for task:merge. */
async function readyLane(root, config, id, files) {
  const ev = task.startCard(fakeCtx(root, config), id, { worktree: true });
  const lane = join(root, ev.worktree);
  for (const [f, text] of Object.entries(files)) write(lane, f, text);
  const v = await task.verifyCard(fakeCtx(lane, loadConfig(lane)), id);
  assert.equal(v.status, "done");
  commitAll(lane, `${id} work`);
}

const withLine = (line) => BASE.replace("### Changed\n", `### Changed\n\n- ${line}\n`);

test("PAR-AC-01 two cards that share only CHANGELOG.md are both picked; with sharedAppend [] the second waits", async () => {
  const r = await twoCards();
  const p = plan.loadPlan(r.root, r.config);
  assert.deepEqual(r.config.workflow.sharedAppend, ["CHANGELOG.md"]);
  assert.deepEqual(pickParallel(p, plan.activeMilestone(p)).parallel.code, [A, B]);

  const off = await twoCards({ sharedAppend: [] });
  const po = plan.loadPlan(off.root, off.config);
  const res = pickParallel(po, plan.activeMilestone(po));
  assert.deepEqual(res.parallel.code, [A]);
  assert.match(res.skipped.find((s) => s.id === B).reason, /touch overlaps T-M1-01 .*CHANGELOG\.md/);
});

test("PAR-AC-02 two lanes that each add a line under Unreleased merge with both lines kept", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, { "src/alpha.js": "a\n", "CHANGELOG.md": withLine("alpha line") });
  await readyLane(root, config, B, { "src/beta.js": "b\n", "CHANGELOG.md": withLine("beta line") });
  const lines = [];
  const ctx = fakeCtx(root, config, { log: (l) => lines.push(l) });
  await task.mergeCard(ctx, A, { checks: [] });
  await task.mergeCard(ctx, B, { checks: [] });
  const log = read(root, "CHANGELOG.md");
  assert.ok(log.includes("- alpha line") && log.includes("- beta line"), log);
  assert.ok(log.includes("- first"), "the older lines stay");
  assert.ok(lines.some((l) => /union-merged CHANGELOG\.md \(workflow\.sharedAppend\)/.test(l)), lines.join("\n"));
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-02/);
});

test("PAR-AC-03 a real conflict next to the shared file → exit 4 naming it, nothing resolved, merge aborted", async () => {
  // src/a.js is always-allowed: both lanes may write it without a touch overlap, and the merge then really conflicts
  const { root, config } = await twoCards({ alwaysAllowed: ["src/a.js"] });
  await readyLane(root, config, A, { "src/a.js": "from alpha\n", "src/alpha.js": "a\n", "CHANGELOG.md": withLine("alpha line") });
  await readyLane(root, config, B, { "src/a.js": "from beta\n", "src/beta.js": "b\n", "CHANGELOG.md": withLine("beta line") });
  const ctx = fakeCtx(root, config);
  await task.mergeCard(ctx, A, { checks: [] });
  const before = git(root, "rev-parse", "HEAD");
  await assert.rejects(task.mergeCard(ctx, B, { checks: [] }), (e) => {
    assert.equal(e.exitCode, 4);
    assert.match(e.message, /src\/a\.js/);
    return true;
  });
  assert.equal(git(root, "rev-parse", "HEAD"), before);
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.ok(!read(root, "CHANGELOG.md").includes("beta line"), "the shared file is as before");
});

test("PAR-AC-01 B-020: a card in progress is counted in the lane its evidence says, not the lane its role has now", async () => {
  const r = await planRepo({
    config: { workflow: { lanes: { code: 1, main: 1 } } },
    cards: [
      { id: A, title: "alpha", touch: ["src/alpha.js"] },
      { id: B, title: "beta", touch: ["src/beta.js"] },
    ],
  });
  task.startCard(fakeCtx(r.root, r.config), A); // no worktree: works in the main folder, evidence has no lane
  const p = plan.loadPlan(r.root, r.config);
  assert.deepEqual(pickParallel(p, plan.activeMilestone(p)).parallel.code, [B], "the code lane is still free");
});
