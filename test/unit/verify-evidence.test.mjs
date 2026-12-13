import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { card, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** verify counts only the card's own work, and evidence keeps the lines a card names (docs/specs/verify-evidence.md). */
const task = await lib("task.mjs");
const plan = await lib("plan.mjs");
const { loadConfig } = await lib("config.mjs");
const { taskRunner, KEEP_LIMITS } = await lib("run.mjs");
const { renderEvidencePage } = await lib("viewer.mjs");
const { renderReport } = await lib("report.mjs");
after(cleanup);

const A = "T-M1-01";
const B = "T-M1-02";
const AT = "2026-01-01T00:00:00.000Z";

/** A small node script, committed with the plan, so a "Done when" command can change files like a real one. */
const script = (...lines) => `import { mkdirSync, writeFileSync } from "node:fs";\nimport { dirname } from "node:path";\nconst put = (f, t) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); };\n${lines.join("\n")}\n`;

/** ctx with a real runner (the commands really run in the temp repo) and the lines the engine prints. */
const realCtx = (root, config, lines = []) => fakeCtx(root, config, { run: taskRunner(root), log: (l) => lines.push(l) });

const repoWith = (cards, files = {}) => planRepo({ cards, files });

/** Evidence of a second card in progress in the main folder, as a submodule card has it next to a root card. */
const startedElsewhere = (root, id) => write(root, `docs/plan/evidence/${id}.json`, { id, milestone: "M1", status: "in_progress", started: { at: AT, base: git(root, "rev-parse", "HEAD"), dirty: {} }, attempts: 0 });

const evidenceOf = (root, id) => JSON.parse(readFileSync(join(root, `docs/plan/evidence/${id}.json`), "utf8"));

test("VEV-AC-01 a plan file another session writes while the commands run is not counted, and is recorded as during-run", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }], { "scripts/run.mjs": script('put("src/a.js", "a\\n");', 'put("docs/DECISIONS.md", "# other session\\n");') });
  task.startCard(fakeCtx(root, config), A);
  const lines = [];
  const ev = await task.verifyCard(realCtx(root, config, lines), A);
  assert.equal(ev.status, "done", lines.join("\n"));
  assert.ok(lines.includes("  not counted: docs/DECISIONS.md — changed during verify, not by this card"), lines.join("\n"));
  assert.deepEqual(ev.verified.files.changed, ["src/a.js"]);
  assert.equal(ev.verified.ignored.length, 1);
  assert.deepEqual({ file: ev.verified.ignored[0].file, reason: ev.verified.ignored[0].reason }, { file: "docs/DECISIONS.md", reason: "during-run" });
});

test("VEV-AC-02 a code file written during the commands still counts: the card fails on it", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }], { "scripts/run.mjs": script('put("src/a.js", "a\\n");', 'put("src/other.js", "x\\n");') });
  task.startCard(fakeCtx(root, config), A);
  const ev = await task.verifyCard(realCtx(root, config), A);
  assert.equal(ev.status, "failed");
  assert.deepEqual(ev.verified.files.outside, ["src/other.js"]);
  assert.equal(ev.verified.ignored, undefined);
});

test("VEV-AC-03 a commit that changes only a spec and the card is not the card's: the spec is plan-only and the card passes", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }], { "scripts/run.mjs": script('put("src/a.js", "a\\n");') });
  task.startCard(fakeCtx(root, config), A);
  write(root, "docs/specs/x.md", "# amended\n");
  write(root, "docs/plan/tasks/M1/T-M1-01.md", `${readFileSync(join(root, "docs/plan/tasks/M1/T-M1-01.md"), "utf8")}\nA designer note.\n`);
  const sha = commitAll(root, "designer amends the spec");
  const lines = [];
  const ev = await task.verifyCard(realCtx(root, config, lines), A);
  assert.equal(ev.status, "done", lines.join("\n"));
  assert.deepEqual(ev.verified.files.changed, ["src/a.js"]);
  assert.deepEqual(ev.verified.ignored.map((x) => ({ file: x.file, reason: x.reason, commits: x.commits })), [{ file: "docs/specs/x.md", reason: "plan-only", commits: [sha] }]);
  assert.ok(lines.includes(`  not counted: docs/specs/x.md — commit ${sha.slice(0, 7)} is not this card's`), lines.join("\n"));
});

test("VEV-AC-04 a plan file still counts when a commit of the card changed it too, when it is uncommitted, and the other file of a mixed commit is judged alone", async () => {
  const cards = [{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }];
  const files = { "scripts/run.mjs": script('put("src/a.js", "a\\n");') };
  // the commit also changes src/a.js (in touch) → the card's commit
  const one = await repoWith(cards, files);
  task.startCard(fakeCtx(one.root, one.config), A);
  write(one.root, "docs/specs/x.md", "# amended\n");
  write(one.root, "src/a.js", "from the card\n");
  commitAll(one.root, "spec and card code together");
  const evOne = await task.verifyCard(realCtx(one.root, one.config), A);
  assert.equal(evOne.status, "failed");
  assert.deepEqual(evOne.verified.files.outside, ["docs/specs/x.md"]);
  // an uncommitted change counts even after a plan-only commit
  const two = await repoWith(cards, files);
  task.startCard(fakeCtx(two.root, two.config), A);
  write(two.root, "docs/specs/x.md", "# amended\n");
  commitAll(two.root, "designer");
  write(two.root, "docs/specs/x.md", "# amended again, not committed\n");
  const evTwo = await task.verifyCard(realCtx(two.root, two.config), A);
  assert.equal(evTwo.status, "failed");
  assert.deepEqual(evTwo.verified.files.outside, ["docs/specs/x.md"]);
  // a commit with the spec and a file outside touch (another card's code): the spec is plan-only, only the other file fails
  const three = await repoWith(cards, files);
  task.startCard(fakeCtx(three.root, three.config), A);
  write(three.root, "docs/specs/x.md", "# amended\n");
  write(three.root, "src/other.js", "another card\n");
  commitAll(three.root, "designer and another card");
  const evThree = await task.verifyCard(realCtx(three.root, three.config), A);
  assert.equal(evThree.status, "failed");
  assert.deepEqual(evThree.verified.files.outside, ["src/other.js"]);
  assert.deepEqual(evThree.verified.ignored.map((x) => [x.file, x.reason]), [["docs/specs/x.md", "plan-only"]]);
});

const withKeep = (md, patterns) => md.replace("---\n\n# ", `keep:\n${patterns.map((p) => `  - ${JSON.stringify(p)}`).join("\n")}\n---\n\n# `);
const keepRepo = async (patterns, criteria, files) => {
  const r = await repoWith([{ id: A, touch: ["src/a.js"], criteria }], files);
  write(r.root, "docs/plan/tasks/M1/T-M1-01.md", withKeep(card({ id: A, touch: ["src/a.js"], criteria }), patterns));
  commitAll(r.root, "keep");
  task.startCard(fakeCtx(r.root, r.config), A);
  return r;
};
const manyLines = (hit) => script("for (let i = 1; i <= 500; i++) console.log(i === 3 ? " + JSON.stringify(hit) + ' : "line " + i);');

test("VEV-AC-05 keep: a matching line from the middle of a long output is kept, though it is not in the tail", async () => {
  const { root, config } = await keepRepo(["p95=\\d+"], ["node scripts/out.mjs"], { "scripts/out.mjs": manyLines("p95=41 ms") });
  const ev = await task.verifyCard(realCtx(root, config), A);
  assert.equal(ev.status, "done");
  assert.deepEqual(ev.verified.commands[0].kept, ["p95=41 ms"]);
  assert.ok(!ev.verified.commands[0].tail.some((l) => l.includes("p95")));
  assert.equal(ev.verified.commands[0].keptDropped, undefined);
});

test("VEV-AC-05 kept lines are redacted like the tail, cut, and limited with a count of the rest", async () => {
  const redacted = await keepRepo(["token"], ["node scripts/out.mjs"], { "scripts/out.mjs": manyLines("my_token=abcdef0123456789") });
  const evR = await task.verifyCard(realCtx(redacted.root, redacted.config), A);
  assert.deepEqual(evR.verified.commands[0].kept, ["my_token=<redacted>"]);
  const many = await keepRepo(["^line"], ["node scripts/out.mjs"], { "scripts/out.mjs": manyLines("x".repeat(1000)) });
  const evM = await task.verifyCard(realCtx(many.root, many.config), A);
  assert.equal(evM.verified.commands[0].kept.length, KEEP_LIMITS.lines);
  assert.equal(evM.verified.commands[0].keptDropped, 499 - KEEP_LIMITS.lines);
  const cut = await keepRepo(["^x+$"], ["node scripts/out.mjs"], { "scripts/out.mjs": manyLines("x".repeat(1000)) });
  const evC = await task.verifyCard(realCtx(cut.root, cut.config), A);
  assert.deepEqual(evC.verified.commands[0].kept, ["x".repeat(KEEP_LIMITS.lineChars)]);
});

test("VEV-AC-06 a keep: pattern that does not compile, too many patterns and a too long pattern are plan issues naming the card", async () => {
  const r = await repoWith([{ id: A, touch: ["src/a.js"] }]);
  const issuesFor = (patterns) => {
    write(r.root, "docs/plan/tasks/M1/T-M1-01.md", withKeep(card({ id: A, touch: ["src/a.js"] }), patterns));
    return plan.loadPlan(r.root, r.config).issues.filter((i) => i.includes("T-M1-01.md"));
  };
  assert.equal(issuesFor(["p95=\\d+"]).length, 0);
  assert.match(issuesFor(["("]).join("\n"), /T-M1-01\.md: keep: pattern "\(" is not a regular expression/);
  assert.match(issuesFor(Array.from({ length: KEEP_LIMITS.patterns + 1 }, (_, i) => `p${i}`)).join("\n"), new RegExp(`T-M1-01\\.md: keep: has ${KEEP_LIMITS.patterns + 1} patterns — at most ${KEEP_LIMITS.patterns}`));
  assert.match(issuesFor(["x".repeat(KEEP_LIMITS.patternChars + 1)]).join("\n"), new RegExp(`T-M1-01\\.md: keep: pattern .* is longer than ${KEEP_LIMITS.patternChars} characters`));
});

test("VEV-AC-07 a card without keep: has no kept or keptDropped in any command record, and no ignored list", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/out.mjs", "node scripts/run.mjs"] }], { "scripts/out.mjs": manyLines("p95=41"), "scripts/run.mjs": script('put("src/a.js", "a\\n");') });
  task.startCard(fakeCtx(root, config), A);
  const ev = await task.verifyCard(realCtx(root, config), A);
  assert.equal(ev.status, "done");
  for (const c of ev.verified.commands) {
    assert.ok(!("kept" in c) && !("keptDropped" in c), JSON.stringify(c));
  }
  assert.ok(!("ignored" in ev.verified) && !("overlap" in ev.verified.files));
});

test("VEV-AC-08 task:merge does not refuse a file the lane's verify did not count, but refuses it once it changed after the verify", async () => {
  const run = async (changeAfter) => {
    const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"] }]);
    const opened = task.startCard(fakeCtx(root, config), A, { worktree: true });
    const lane = join(root, opened.worktree);
    write(lane, "docs/specs/x.md", "# amended on the branch\n");
    commitAll(lane, "spec fix");
    write(lane, "src/a.js", "a\n");
    const ev = await task.verifyCard(fakeCtx(lane, loadConfig(lane)), A);
    assert.equal(ev.status, "done");
    assert.deepEqual(ev.verified.ignored.map((x) => [x.file, x.reason]), [["docs/specs/x.md", "plan-only"]]);
    commitAll(lane, "work and evidence");
    if (changeAfter) {
      write(lane, "docs/specs/x.md", "# changed after the verify\n");
      commitAll(lane, "late spec change");
    }
    return { root, config };
  };
  const ok = await run(false);
  const merged = await task.mergeCard(fakeCtx(ok.root, ok.config), A, { checks: [] });
  assert.ok(merged.commit);
  assert.equal(readFileSync(join(ok.root, "docs/specs/x.md"), "utf8"), "# amended on the branch\n");
  const late = await run(true);
  await assert.rejects(task.mergeCard(fakeCtx(late.root, late.config), A, { checks: [] }), (e) => e.exitCode === 3 && /docs\/specs\/x\.md/.test(e.message));
});

const twoInProgress = (touchA, touchB) => repoWith([{ id: A, touch: touchA, criteria: ["node scripts/run.mjs"] }, { id: B, touch: touchB }], { "scripts/run.mjs": script('put("src/a.js", "a\\n");'), "CHANGELOG.md": "# Changelog\n" });

test("VEV-AC-09 a file of another card in progress belongs to that card, whichever card started first", async () => {
  for (const bFirst of [false, true]) {
    const { root, config } = await twoInProgress(["src/a.js"], ["web/**"]);
    if (bFirst) {
      startedElsewhere(root, B);
      write(root, "web/x.js", "first\n");
      // card A starts later in a folder where B already works: the test writes A's start as task:start does for a card in a lane
      write(root, `docs/plan/evidence/${A}.json`, { id: A, milestone: "M1", status: "in_progress", started: { at: "2026-01-02T00:00:00.000Z", base: git(root, "rev-parse", "HEAD"), dirty: { "web/x.js": "before" } }, attempts: 0 });
      write(root, "web/x.js", "changed again\n");
    } else {
      task.startCard(fakeCtx(root, config), A);
      startedElsewhere(root, B);
      write(root, "web/x.js", "after both started\n");
    }
    const lines = [];
    const ev = await task.verifyCard(realCtx(root, config, lines), A);
    assert.equal(ev.status, "done", `${bFirst ? "B first" : "A first"}: ${lines.join("\n")}`);
    assert.ok(lines.includes(`  not counted: web/x.js — in the touch of ${B} (in progress)`), lines.join("\n"));
    assert.deepEqual(ev.verified.files.changed, ["src/a.js"]);
    assert.deepEqual(ev.verified.ignored.map((x) => [x.file, x.reason, x.card]), [["web/x.js", "other-card", B]]);
  }
});

test("VEV-AC-10 a file in the touch of both cards is a real overlap unless it is a shared append-only file; it counts again once the other card is gone", async () => {
  const { root, config } = await twoInProgress(["src/a.js", "CHANGELOG.md"], ["src/a.js", "CHANGELOG.md", "web/**"]);
  task.startCard(fakeCtx(root, config), A);
  startedElsewhere(root, B);
  write(root, "src/a.js", "a\n");
  write(root, "CHANGELOG.md", "# Changelog\n\n- a line\n");
  const lines = [];
  const failed = await task.verifyCard(realCtx(root, config, lines), A);
  assert.equal(failed.status, "failed");
  assert.deepEqual(failed.verified.files.overlap, [{ file: "src/a.js", card: B }]);
  assert.ok(lines.includes(`  ✗ src/a.js is in the touch of ${B} too — a real overlap, not attributed`), lines.join("\n"));
  assert.ok(!lines.some((l) => l.includes("CHANGELOG.md")), "the shared append-only file stays the card's own");
  assert.deepEqual(failed.verified.files.changed, ["CHANGELOG.md", "src/a.js"]);
  task.abandonCard(fakeCtx(root, config), B);
  const passed = await task.verifyCard(realCtx(root, config), A);
  assert.equal(passed.status, "done");
  assert.equal(passed.verified.files.overlap, undefined);
});

test("VEV-AC-11 a file outside touch that already counts fails the card before any command runs", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }], { "scripts/run.mjs": script('put("marker.txt", "ran\\n");') });
  task.startCard(fakeCtx(root, config), A);
  write(root, "src/other.js", "stray\n");
  const lines = [];
  const ev = await task.verifyCard(realCtx(root, config, lines), A);
  assert.equal(ev.status, "failed");
  assert.equal(ev.attempts, 1);
  assert.deepEqual(ev.verified.files.outside, ["src/other.js"]);
  assert.deepEqual(ev.verified.commands, []);
  assert.ok(!existsSync(join(root, "marker.txt")), "no command ran");
  assert.equal(evidenceOf(root, A).status, "failed");
});

test("VEV-AC-08 (rule 6) the evidence page and the report list the files that were not counted, per card, with the reason, and show the kept lines", async () => {
  const { root, config } = await repoWith([{ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }], { "scripts/run.mjs": script('put("src/a.js", "a\\n");', 'console.log("p95=41");', 'put("docs/DECISIONS.md", "x\\n");') });
  write(root, "docs/plan/tasks/M1/T-M1-01.md", withKeep(card({ id: A, touch: ["src/a.js"], criteria: ["node scripts/run.mjs"] }), ["p95=\\d+"]));
  commitAll(root, "keep");
  task.startCard(fakeCtx(root, config), A);
  await task.verifyCard(realCtx(root, config), A);
  const loaded = plan.loadPlan(root, config);
  const page = renderEvidencePage(loaded, "M1");
  assert.match(page, /Files not counted/);
  assert.match(page, /docs\/DECISIONS\.md: changed during verify, not by this card/);
  assert.match(page, /Kept lines<\/strong><\/p><pre>p95=41<\/pre>/);
  const report = renderReport({ plan: loaded, files: [], read: () => "" }, "M1");
  assert.match(report, /\| T-M1-01 \| docs\/DECISIONS\.md \| changed during verify, not by this card \|/);
});
