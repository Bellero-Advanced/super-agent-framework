import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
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
  for (const [f, text] of Object.entries(files)) {
    if (text === null) rmSync(join(lane, f));
    else if (Buffer.isBuffer(text)) writeFileSync(join(lane, f), text);
    else write(lane, f, text);
  }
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
  assert.equal(log, BASE.replace("### Changed\n", "### Changed\n\n- alpha line\n- beta line\n"));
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

test("B-020 a card in progress is counted in the lane its evidence says, not the lane its role has now", async () => {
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

const refusedExit4 = async (root, config, id, files) => {
  const before = git(root, "rev-parse", "HEAD");
  await assert.rejects(task.mergeCard(fakeCtx(root, config), id, { checks: [] }), (e) => e.exitCode === 4 && /CHANGELOG\.md/.test(e.message));
  assert.equal(git(root, "rev-parse", "HEAD"), before);
  assert.equal(git(root, "status", "--porcelain"), "");
};

test("PAR-AC-03 a shared file deleted on one side cannot be unioned: exit 4, nothing resolved", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, { "src/alpha.js": "a\n", "CHANGELOG.md": withLine("alpha line") });
  await readyLane(root, config, B, { "src/beta.js": "b\n", "CHANGELOG.md": null });
  await task.mergeCard(fakeCtx(root, config), A, { checks: [] });
  await refusedExit4(root, config, B);
});

test("PAR-AC-02 bytes that are not UTF-8 survive the union exactly", async () => {
  const { root, config } = await twoCards();
  const line = (name) => Buffer.concat([Buffer.from("### Changed\n\n- caf"), Buffer.from([0xe9]), Buffer.from(` ${name}\n`)]);
  const file = (name) => Buffer.concat([Buffer.from("# Changelog\n\n## Unreleased\n\n"), line(name), Buffer.from("\n## 1.0.0\n\n- first\n")]);
  await readyLane(root, config, A, { "src/alpha.js": "a\n", "CHANGELOG.md": file("alpha") });
  await readyLane(root, config, B, { "src/beta.js": "b\n", "CHANGELOG.md": file("beta") });
  const ctx = fakeCtx(root, config);
  await task.mergeCard(ctx, A, { checks: [] });
  await task.mergeCard(ctx, B, { checks: [] });
  const bytes = readFileSync(join(root, "CHANGELOG.md"));
  assert.ok(bytes.includes(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x61])), "caf<E9> alpha is intact");
  assert.ok(bytes.includes(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x62])), "caf<E9> beta is intact");
  assert.ok(!bytes.includes(Buffer.from([0xef, 0xbf, 0xbd])), "no replacement character");
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("PAR-AC-02 a failure while resolving a shared file goes through the rollback: exit 5, merge undone", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, { "src/alpha.js": "a\n", "CHANGELOG.md": withLine("alpha line") });
  await readyLane(root, config, B, { "src/beta.js": "b\n", "CHANGELOG.md": withLine("beta line") });
  await task.mergeCard(fakeCtx(root, config), A, { checks: [] });
  const before = git(root, "rev-parse", "HEAD");
  const ctx = fakeCtx(root, config, {
    log: (l) => {
      if (/^union-merged/.test(l)) throw new Error("disk full");
    },
  });
  await assert.rejects(task.mergeCard(ctx, B, { checks: [] }), (e) => e.exitCode === 5 && /disk full/.test(e.message));
  assert.equal(git(root, "rev-parse", "HEAD"), before);
  assert.throws(() => git(root, "rev-parse", "-q", "--verify", "MERGE_HEAD"));
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("PAR-AC-03 the union temp folder cannot be created: exit 4, merge aborted, HEAD unchanged", async () => {
  const { root, config } = await twoCards();
  await readyLane(root, config, A, { "src/alpha.js": "a\n", "CHANGELOG.md": withLine("alpha line") });
  await readyLane(root, config, B, { "src/beta.js": "b\n", "CHANGELOG.md": withLine("beta line") });
  await task.mergeCard(fakeCtx(root, config), A, { checks: [] });
  const before = git(root, "rev-parse", "HEAD");
  const keys = ["TMPDIR", "TEMP", "TMP"];
  const old = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) process.env[k] = join(root, "no-such-tmp-folder");
  try {
    await assert.rejects(task.mergeCard(fakeCtx(root, config), B, { checks: [] }), (e) => e.exitCode === 4);
  } finally {
    for (const k of keys) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  }
  assert.equal(git(root, "rev-parse", "HEAD"), before);
  assert.throws(() => git(root, "rev-parse", "-q", "--verify", "MERGE_HEAD"));
  assert.equal(git(root, "status", "--porcelain"), "");
});
