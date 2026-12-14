import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** Hand-made or broken evidence never stops STATE.md, the mirror or the session summary (review backlog B-008, B-045, B-138 … B-141 · T-M6-12). */
const task = await lib("task.mjs");
const { loadPlan, renderState, sessionContext, renderMirror, verifySummary, gateResults } = await lib("plan.mjs");
after(cleanup);

const EV = "docs/plan/evidence/T-M1-01.json";
const T0 = "2026-01-01T00:00:00.000Z";
const renders = (plan) => {
  assert.doesNotThrow(() => renderState(plan));
  assert.doesNotThrow(() => sessionContext(plan));
  assert.doesNotThrow(() => renderMirror(plan));
};

async function withEvidence(ev, config = {}) {
  const { root, config: cfg } = await planRepo({ config, cards: [{ id: "T-M1-01" }] });
  write(root, EV, ev);
  return { root, plan: loadPlan(root, cfg) };
}

test("B-138 verified without commands, files or scenarios renders and reads as a summary line, not a TypeError", async () => {
  for (const verified of [{}, [], { pass: true }, { pass: false }, { pass: false, commands: [null, 5], files: "x", scenarios: [] }]) {
    const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "failed", started: { at: T0 }, verified });
    renders(plan);
    assert.equal(typeof verifySummary(plan, plan.evidence.get("T-M1-01")), "string");
  }
});

test("B-138 a failed verified with a files record that holds no lists still names the failed command", async () => {
  const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "failed", started: { at: T0 }, verified: { at: T0, pass: false, commands: [{ cmd: "npm test", exit: 1 }], files: { outside: 3 } } });
  const line = verifySummary(plan, plan.evidence.get("T-M1-01"));
  assert.match(line, /failed commands `npm test`/);
  assert.doesNotMatch(line, /outside touch/);
});

test("B-139 started that is a text, an array or has a non-text time loads with an issue and reads as not started", async () => {
  for (const started of ["x", [], { at: 5 }]) {
    const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "in_progress", started });
    assert.ok(plan.issues.includes(`${EV}: started has no time — its time is shown as -`), plan.issues.join("\n"));
    assert.equal("started" in plan.evidence.get("T-M1-01"), false);
    renders(plan);
    assert.match(renderState(plan), /started - · not verified yet/);
  }
});

test("B-139 a time that is not a date shows as ? in STATE.md and the session summary", async () => {
  const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: "not a date" } });
  assert.deepEqual(plan.issues, []);
  renders(plan);
  assert.match(renderState(plan), /started \? · not verified yet/);
});

test("B-045 a verified time that is not a date and a gate result with a null command entry never stop the readers", async () => {
  const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "done", started: { at: T0 }, verified: { at: "nope", pass: true, commands: [] } });
  renders(plan);
  assert.match(verifySummary(plan, plan.evidence.get("T-M1-01")), /^passed \? \(0 commands\)/);
  const results = gateResults({ verified: { gates: [null, { id: "G1", pass: false, commands: [null, { cmd: "x", exit: 1 }, 7] }] } });
  assert.deepEqual(results, [{ id: "G1", pass: false, commands: [{ cmd: "x", exit: 1 }] }]);
});

test("B-008 a card reopened by a failed review says the round failed and to verify again, in the document language", async () => {
  const ev = { id: "T-M1-01", milestone: "M1", status: "failed", reviewFailed: 2, started: { at: T0 }, verified: { at: T0, pass: true, commands: [{ cmd: "x", exit: 0 }] } };
  const en = await withEvidence(ev);
  assert.equal(verifySummary(en.plan, en.plan.evidence.get("T-M1-01")), "review round 2 failed — verify again");
  assert.doesNotMatch(renderState(en.plan), /passed/);
  const th = await withEvidence(ev, { people: { docLanguage: "th" } });
  assert.match(verifySummary(th.plan, th.plan.evidence.get("T-M1-01")), /รอบรีวิวที่ 2/);
  const after = await withEvidence({ ...ev, reviewFailed: undefined, status: "done" });
  assert.match(verifySummary(after.plan, after.plan.evidence.get("T-M1-01")), /^passed /);
});

test("B-140 loadPlan keeps the evidence as the file holds it: the card reads as not verified but the original stays in evidenceRaw", async () => {
  const { plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: T0 }, verified: "hand-made" });
  assert.equal("verified" in plan.evidence.get("T-M1-01"), false);
  assert.equal(plan.evidenceRaw.get("T-M1-01").verified, "hand-made");
  assert.notEqual(plan.evidence.get("T-M1-01"), plan.evidenceRaw.get("T-M1-01"));
});

test("B-141 evidence that is not an object says so; text that is not JSON still says it is not readable", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  const files = { "S-A": "5", "S-B": '"text"', "S-C": "[1]", "S-D": "null", "S-E": "{bad" };
  for (const [k, text] of Object.entries(files)) write(root, `docs/plan/evidence/${k}.json`, text);
  const issues = loadPlan(root, config).issues;
  for (const k of ["S-A", "S-B", "S-C", "S-D"]) assert.ok(issues.includes(`docs/plan/evidence/${k}.json: not an evidence object`), issues.join("\n"));
  assert.ok(issues.includes("docs/plan/evidence/S-E.json: JSON is not readable"), issues.join("\n"));
});

test("B-140 a write-back keeps a wrong-shaped verified or started as the file holds it: reopenCard changes only status and reviewFailed", async () => {
  for (const broken of [{ verified: "hand-made" }, { verified: { at: 5, pass: true } }, { started: "x" }]) {
    const { root, plan } = await withEvidence({ id: "T-M1-01", milestone: "M1", status: "done", attempts: 1, started: { at: T0 }, verified: { at: T0, pass: true, commands: [] }, ...broken });
    assert.ok(plan.issues.some((i) => i.includes(EV)), plan.issues.join("\n"));
    task.reopenCard(fakeCtx(root, plan.config), "T-M1-01", 2);
    const onDisk = JSON.parse(readFileSync(join(root, EV), "utf8"));
    for (const [k, v] of Object.entries(broken)) assert.deepEqual(onDisk[k], v, `${k} is still what the file held`);
    assert.equal(onDisk.status, "failed");
    assert.equal(onDisk.reviewFailed, 2);
    assert.equal(onDisk.attempts, 1);
  }
});
