import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

const { loadPlan, verifySummary } = await lib("plan.mjs");
const { loopDispatch, loopStop } = await lib("parallel.mjs");
const { REVIEW_STOP } = await lib("reviews.mjs");
const { pause, resume } = await lib("pause.mjs");
const { abandonCard, mergeCard, startCard, verifyCard, writeGenerated } = await lib("task.mjs");
const DISC = "T-M1-01";
const BUILD = "T-M1-02";
const FOLLOW = "T-M1-03";
const FIX = "T-M1-04";
const SECOND = "T-M1-05";
const FINAL = "T-M1-06";
const LEGACY = "T-M1-07";
const LEGACY_BUILD = "T-M1-08";
const OUT = "docs/discovery/export.json";
const OTHER = "docs/discovery/alerts.json";
const cardFile = (id) => `docs/plan/tasks/M1/${id}.md`;
const approvalFile = (id) => `docs/plan/evidence/approvals/${id}.json`;
const cli = (root, ...args) => {
  const result = spawnSync(process.execPath, [join(REPO, "kit", "tools-saf", "bin", "saf.mjs"), "task", ...args], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const next = (root, ...args) => JSON.parse(cli(root, "next", "--json", ...args));
const snapshot = (root) => [
  git(root, "status", "--porcelain"),
  git(root, "show-ref"),
  git(root, "worktree", "list", "--porcelain"),
  git(root, "rev-parse", "HEAD"),
];

const decision = (choice) => ({
  segment: "Bicycle repair coordinators",
  pain: "Weekly handoffs need manually copied lists.",
  currentAlternative: "A shared spreadsheet",
  uncertainty: "We don't know whether custom presets are needed.",
  contradictions: "One coordinator preferred the spreadsheet.",
  smallestSlice: "One export preset",
  nonGoals: "Scheduled exports",
  experiment: {
    test: "Deliver a CSV on request", metric: "People who request a second export",
    threshold: 2, timebox: "One week", stopRule: "Stop if the pilot delays a repair",
    paid: false, observed: choice === "build" ? 2 : 1, stopTriggered: choice === "stop",
  },
  use: { status: "observed", note: "The pilot participants requested exports.", source: "Anonymous tally" },
  payment: { status: "unknown", note: "No paid offer was made." },
  decision: choice,
  reason: choice === "stop" ? "The pilot delayed a repair." : "The coordinators requested exports.",
  nextStep: "Test again after handoff work is automated.",
});

const build = (id, depends = []) => ({ id, depends, touch: [`src/${id}.mjs`] });
const discover = (id, path, depends = [], legacy = false) => [
  cardFile(id),
  card({ id, depends, touch: [path] }).replace("size: M", `size: M\nkind: discovery\noutput: ["${path}"]${legacy ? "" : `\ndecision_output: ${path}`}`),
];

async function project(choice, { extra = [], files = {}, workflow = {} } = {}) {
  const made = await planRepo({
    config: { people: { docLanguage: "en" }, workflow: { lanes: { code: 4 }, mergeChecks: [], ...workflow } },
    cards: [build(DISC), build(BUILD, [DISC]), ...extra],
    files: { ...Object.fromEntries([discover(DISC, OUT)]), [OUT]: decision(choice), ...files },
  });
  async function finish(id, root = made.root) {
    const ev = await verifyCard(fakeCtx(root, made.config), id);
    assert.equal(ev.status, "done");
    commitAll(root, `verify ${id}`);
  }
  const ctx = fakeCtx(made.root, made.config);
  function approve(target = DISC, pick = "build", path = OUT) {
    cli(made.root, "approve", target, "--files", path, "--pick", pick, "--said", "I approve this evidence and slice.");
    writeGenerated(made.root, loadPlan(made.root, made.config));
    commitAll(made.root, `approval for ${target}`);
  }
  startCard(ctx, DISC);
  await finish(DISC);
  return { ...made, ctx, finish, approve };
}

test("DISC-AC-05 stop and iterate hold only the dependent feature in serial, parallel and loop", async () => {
  for (const choice of ["stop", "iterate"]) {
    const { root, config, ctx } = await project(choice, {
      extra: [build(FOLLOW), build(FIX)],
      files: Object.fromEntries([discover(FOLLOW, OTHER, [DISC])]),
    });
    const before = snapshot(root);
    const proposal = next(root);
    assert.deepEqual(proposal.startable, [FOLLOW, FIX]);
    const reason = new RegExp(`${DISC}.*${choice}.*experiment`, "i");
    assert.match(proposal.waiting.find((w) => w.id === BUILD).reason, reason);
    const parallel = next(root, "--parallel");
    assert.deepEqual(parallel.parallel.code, [FOLLOW, FIX]);
    assert.equal(parallel.free.code, 2);
    assert.match(parallel.skipped.find((w) => w.id === BUILD).reason, reason);
    assert.deepEqual(loopDispatch(loadPlan(root, config)), [FOLLOW, FIX]);
    for (const worktree of [false, true]) assert.throws(() => startCard(ctx, BUILD, { worktree }), reason);
    assert.deepEqual(snapshot(root), before);
    assert.equal(existsSync(join(root, "docs/plan/evidence", `${BUILD}.json`)), false);
  }
});

test("DISC-AC-06 only the current owner approval for the exact discovery and decision releases the build", async () => {
  const { root, ctx, approve } = await project("build");
  const refused = () => {
    const before = snapshot(root);
    for (const worktree of [false, true]) {
      assert.throws(() => startCard(ctx, BUILD, { worktree }), new RegExp(`${DISC}.*task[ :]+approve.*--pick build`));
    }
    assert.deepEqual(snapshot(root), before);
  };
  refused();
  approve("M1");
  refused();
  approve(DISC, "iterate");
  refused();
  approve();
  assert.ok(next(root).startable.includes(BUILD));
  approve(BUILD); // later record for the same path supersedes the discovery's approval
  refused();
  approve();
  assert.equal(startCard(ctx, BUILD).status, "in_progress");
  abandonCard(ctx, BUILD);
  assert.ok(startCard(ctx, BUILD, { worktree: true }).worktree);
});

test("DISC-AC-07 changed, missing, malformed or undeclared evidence refuses starts, restarts, resume and merge", async () => {
  const { root, ctx, config, finish, approve } = await project("build", { extra: [build(FIX)] });
  approve();
  const lane = startCard(ctx, BUILD, { worktree: true });
  const laneRoot = join(root, lane.worktree);
  await finish(BUILD, laneRoot);
  for (const mutation of [
    () => write(root, OUT, { ...decision("build"), reason: "Repeat use recorded on a second week." }),
    () => rmSync(join(root, OUT)),
    () => write(root, OUT, "{invalid"),
  ]) {
    mutation();
    commitAll(root, "change the evidence");
    const before = snapshot(root);
    await assert.rejects(mergeCard(ctx, BUILD, { checks: [] }), new RegExp(`${DISC}.*(?:verify|JSON|decision_output)`, "i"));
    assert.throws(() => startCard(ctx, BUILD, { restart: true, worktree: true }), new RegExp(DISC));
    assert.deepEqual(snapshot(root), before);
  }
  write(root, OUT, { ...decision("build"), reason: "The owner checked a newer tally." });
  commitAll(root, "replace the decision");
  approve();
  await assert.rejects(mergeCard(ctx, BUILD, { checks: [] }), new RegExp(`${DISC}.*verify`, "i"));
  assert.equal(pause(ctx).exit, 0);
  const before = snapshot(root);
  const resumed = resume(ctx);
  assert.equal(resumed.exit, 1);
  assert.match(resumed.lines.join("\n"), new RegExp(`${BUILD} not reopened.*${DISC}`));
  assert.throws(() => startCard(ctx, BUILD, { worktree: true, resume: true }), new RegExp(DISC));
  assert.deepEqual(snapshot(root), before);
  assert.equal(existsSync(laneRoot), false);
  assert.ok(next(root).startable.includes(FIX));
  const declaration = readFileSync(join(root, cardFile(DISC)), "utf8");
  write(root, cardFile(DISC), declaration.replace(/^decision_output: .*\r?\n/m, ""));
  commitAll(root, "remove the declaration");
  assert.throws(() => startCard(ctx, BUILD, { restart: true, worktree: true }), new RegExp(`${DISC}.*decision_output`));
  assert.ok(!loopDispatch(loadPlan(root, config)).includes(BUILD));

  write(root, cardFile(DISC), declaration);
  commitAll(root, "restore the declaration");
  startCard(ctx, DISC, { restart: true });
  await finish(DISC);
  assert.equal(resume(ctx).exit, 0);
  assert.ok((await mergeCard(ctx, BUILD, { checks: [] })).commit);
});

test("DISC-AC-07 a lane cannot edit or create a discovery-targeted approval", async () => {
  for (const existing of [false, true]) {
    const { root, ctx, finish, approve } = await project("build", { extra: [build(FIX)] });
    if (existing) approve();
    const lane = startCard(ctx, FIX, { worktree: true });
    const laneRoot = join(root, lane.worktree);
    const file = approvalFile(DISC);
    if (existing) {
      rmSync(join(laneRoot, file));
    } else {
      write(laneRoot, file, { target: DISC, records: [] });
    }
    commitAll(laneRoot, "lane approval edit");
    await finish(FIX, laneRoot);
    const before = snapshot(root);
    await assert.rejects(mergeCard(ctx, FIX, { checks: [] }), new RegExp(`${DISC}.*approval|approval.*${DISC}`, "i"));
    assert.deepEqual(snapshot(root), before);
  }
});

for (const worktree of [false, true]) {
  test(`DISC-AC-07 verified stop survives restart, abandonment and ordinary ${worktree ? "worktree" : "main-folder"} start`, async () => {
    const { root, config, ctx } = await project("stop");
    const declaration = readFileSync(join(root, cardFile(DISC)), "utf8");
    startCard(ctx, DISC, { restart: true });
    abandonCard(ctx, DISC);
    commitAll(root, "abandon the restarted discovery");
    const started = startCard(ctx, DISC, { worktree });
    const folder = started.worktree ? join(root, started.worktree) : root;
    write(folder, cardFile(DISC), declaration.replace(/^decision_output: .*\r?\n/m, ""));
    const before = snapshot(folder);
    await assert.rejects(verifyCard(fakeCtx(folder, config), DISC), /Restore decision_output/);
    assert.deepEqual(snapshot(folder), before);
    assert.ok(!next(root).startable.includes(BUILD));
  });
}

test("DISC-AC-07 an abandoned previously verified discovery displays as unstarted", async () => {
  const { root, config, ctx } = await project("stop");
  startCard(ctx, DISC, { restart: true });
  abandonCard(ctx, DISC);
  const plan = loadPlan(root, config);
  assert.equal(verifySummary(plan, plan.evidence.get(DISC)), "not started");
  await assert.rejects(verifyCard(ctx, DISC), /has not started/);
});

test("DISC-AC-08 regular owner waits and held reviews still stop the loop beside a discovery hold", async () => {
  const { root, config } = await project("stop", { extra: [build(FIX), build(FOLLOW)] });
  const plan = loadPlan(root, config);
  assert.deepEqual(loopDispatch(plan), [FIX, FOLLOW]);

  const fix = plan.cards.get(FIX);
  fix.openQuestions = 1;
  assert.match(loopStop(plan), new RegExp(`${FIX}.*ready-question`));
  assert.deepEqual(loopDispatch(plan), []);
  fix.openQuestions = 0;

  fix.depends = [DISC];
  plan.cards.get(DISC).taste = true;
  assert.match(loopStop(plan), /ready-pick/);
  assert.deepEqual(loopDispatch(plan), []);
  fix.depends = [];
  plan.cards.get(DISC).taste = false;

  plan.reviews.set(FIX, Array.from({ length: REVIEW_STOP.fails }, () => ({ result: "fail" })));
  assert.match(loopStop(plan), new RegExp(`${FIX}.*held after failed review rounds`));
  assert.deepEqual(loopDispatch(plan), []);
});

test("DISC-AC-08 all nearest decisions count through build dependencies and legacy discovery stays eligible", async () => {
  const legacyFile = "docs/discovery/legacy.md";
  const { root, ctx, finish, approve } = await project("build", {
    extra: [build(SECOND), build(FINAL, [BUILD, SECOND]), build(LEGACY), build(LEGACY_BUILD, [LEGACY])],
    files: {
      ...Object.fromEntries([discover(SECOND, OTHER), discover(LEGACY, legacyFile, [], true)]),
      [OTHER]: decision("build"),
      [legacyFile]: "Legacy notes",
    },
  });
  startCard(ctx, SECOND);
  await finish(SECOND);
  startCard(ctx, LEGACY);
  await finish(LEGACY);
  approve();
  startCard(ctx, BUILD);
  await finish(BUILD);
  approve(SECOND, "build", OTHER);
  approve("M1"); // revoke the current approval of the decision behind the intermediate build
  assert.ok(next(root).startable.includes(LEGACY_BUILD));
  assert.throws(() => startCard(ctx, FINAL), new RegExp(DISC));
  approve();
  approve(SECOND, "stop", OTHER);
  assert.throws(() => startCard(ctx, FINAL), new RegExp(SECOND));
  approve(SECOND, "build", OTHER);
  assert.ok(next(root).startable.includes(FINAL));
  assert.equal(startCard(ctx, FINAL).status, "in_progress");
});
