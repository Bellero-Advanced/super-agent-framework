import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { LIB, REPO, cleanup, commitAll, git, lib, milestone, planRepo, write } from "../helpers.mjs";

after(cleanup);

const first = "T-M1-01";
const second = "T-M1-02";
const third = "T-M1-03";
const retired = "T-M1-04";
const cards = [first, second, third].map((id) => ({ id }));
const round = (n, result, kinds, axis = "spec") => ({ round: n, result, kinds, axis, note: "private reviewer words" });
const reviewFile = (id) => `docs/plan/evidence/reviews/${id}.json`;
const history = (id, rounds) => ({ id, rounds });
const recurringHistory = history(first, [
  round(1, "fail", ["spec-mismatch", "missing-test"]),
  round(2, "fail", ["missing-test"], "ux"),
  round(3, "pass", []),
]);

async function analyze(root, config) {
  assert.ok(existsSync(join(LIB, "factory.mjs")), "the factory analysis module is available");
  const { analyzeFactory } = await lib("factory.mjs");
  const { loadPlan } = await lib("plan.mjs");
  return analyzeFactory(loadPlan(root, config), "M1");
}

test("FACT-AC-01 recurrence uses distinct failed rounds across axes and survives a later pass", async () => {
  const { root, config } = await planRepo({ cards, files: {
    [reviewFile(first)]: recurringHistory,
    [reviewFile(second)]: history(second, [round(1, "fail", ["spec-mismatch"])]),
  } });
  const report = await analyze(root, config);
  assert.deepEqual(report.totals, { cards: 3, reviewedCards: 2, failedCards: 2, rounds: 4, failedRounds: 3, recurringCards: 1, addedReworkCards: 0 });
  assert.deepEqual(report.affectedCards, [
    { id: first, failedRounds: 2, recurring: [{ kind: "missing-test", count: 2, rounds: [1, 2], action: "map-scenario-to-failing-test" }] },
    { id: second, failedRounds: 1, recurring: [] },
  ]);
  assert.deepEqual(report.noReviews, [third]);
});

test("FACT-AC-02 listed cards are unique and ordered, retired histories are ignored and unreadable evidence is flagged", async () => {
  const { root, config } = await planRepo({ cards, files: {
    "docs/plan/milestones/M1.md": milestone({ cards: [second, first, second, third], brief: true }),
    [reviewFile(first)]: history(first, [round(1, "fail", ["docs", "docs", "unknown-kind"]), round(2, "fail", ["unknown-kind"])]),
    [reviewFile(second)]: history(second, [round(1, "fail", ["docs"])]),
    [reviewFile(third)]: "{invalid",
    [reviewFile(retired)]: history(retired, [round(1, "fail", ["docs"]), round(2, "fail", ["docs"])]),
  } });
  const path = join("docs", "plan", "tasks", "M1", `${second}.md`);
  write(root, path, readFileSync(join(root, path), "utf8").replace(/^---\r?\n/, "---\nadded: fix\n"));
  const report = await analyze(root, config);
  assert.deepEqual(report.totals, { cards: 3, reviewedCards: 2, failedCards: 2, rounds: 3, failedRounds: 3, recurringCards: 1, addedReworkCards: 1 });
  assert.deepEqual(report.affectedCards, [
    { id: second, failedRounds: 1, recurring: [] },
    { id: first, failedRounds: 2, recurring: [{ kind: "unknown-kind", count: 2, rounds: [1, 2], action: "recheck-recorded-finding" }] },
  ]);
  assert.deepEqual(report.noReviews, []);
  assert.deepEqual(report.unreadableReviews, [third]);
  assert.equal(report.incomplete, true);
});

function install(root) {
  const engine = join(root, "tools", "saf");
  cpSync(join(REPO, "tools", "saf"), engine, { recursive: true });
  commitAll(root, "installed test engine");
  return (...args) => spawnSync(process.execPath, [join(engine, "bin", "factory.mjs"), ...args], { cwd: root, encoding: "utf8" });
}

test("FACT-AC-03 the installed CLI shows localized guidance and empty states without changes or private text", async () => {
  let sharedJson;
  for (const [docLanguage, guidance, empty] of [
    ["en", /Map the uncovered acceptance scenario/, /No recurring findings/],
    ["th", /จับคู่เกณฑ์ยอมรับ/, /ไม่พบข้อทักท้วงซ้ำ/],
  ]) {
    const { root } = await planRepo({ config: { people: { docLanguage } }, cards, extra: [{ id: "M2", cards: [] }], files: {
      [reviewFile(first)]: recurringHistory,
      ["docs/plan/evidence/approvals/T-M1-01.json"]: {
        target: first,
        records: [{ n: 1, at: "2026-01-01T00:00:00Z", kind: "stop", pick: "accept", said: "private owner words", head: "abc1234" }],
      },
      [reviewFile(third)]: "{invalid",
    } });
    const cli = install(root);
    const head = git(root, "rev-parse", "HEAD");
    for (const args of [["M1"], ["M1", "--json"], ["M2"], ["M2", "--json"]]) {
      const run = cli(...args);
      assert.equal(run.status, 0, run.stderr);
      assert.equal(cli(...args).stdout, run.stdout);
      assert.doesNotMatch(run.stdout, /private (reviewer|owner) words/);
      if (args[0] === "M1" && args[1]) {
        const report = JSON.parse(run.stdout);
        assert.equal(report.totals.failedRounds, 2);
        assert.equal(report.affectedCards[0].recurring[0].action, "map-scenario-to-failing-test");
        assert.deepEqual(report.noReviews, [second]);
        assert.deepEqual(report.unreadableReviews, [third]);
        sharedJson ??= report;
        assert.deepEqual(report, sharedJson);
      } else if (args[0] === "M1") {
        assert.match(run.stdout, guidance);
        assert.match(run.stdout, /map-scenario-to-failing-test/);
        assert.match(run.stdout, /2.*1, 2/);
        assert.match(run.stdout, new RegExp(second));
        assert.match(run.stdout, new RegExp(third));
      } else if (args[1]) {
        assert.deepEqual(JSON.parse(run.stdout).affectedCards, []);
      } else {
        assert.match(run.stdout, empty);
      }
    }
    assert.equal(git(root, "status", "--porcelain", "--untracked-files=all"), "");
    assert.equal(git(root, "rev-parse", "HEAD"), head);
  }
});

test("FACT-AC-04 the installed CLI distinguishes unknown milestones and bad arguments without writes", async () => {
  const { root } = await planRepo({ cards });
  const cli = install(root);
  const head = git(root, "rev-parse", "HEAD");
  for (const [args, diagnostic] of [[["M99"], /Unknown milestone.*M99/], [["M1", "--unsupported"], /Usage:.*<M>.*--json/]]) {
    const run = cli(...args);
    assert.notEqual(run.status, 0);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, diagnostic);
  }
  assert.equal(git(root, "status", "--porcelain", "--untracked-files=all"), "");
  assert.equal(git(root, "rev-parse", "HEAD"), head);
});
