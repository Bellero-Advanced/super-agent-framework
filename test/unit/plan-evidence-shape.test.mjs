import assert from "node:assert/strict";
import { after, test } from "node:test";
import { cleanup, lib, planRepo, write } from "../helpers.mjs";

const { loadPlan, renderState, sessionContext, cardStatus, renderMirror, verifySummary } = await lib("plan.mjs");
after(cleanup);

const EV = "docs/plan/evidence/T-M1-01.json";

test("minimal evidence without started or verified loads with no issue, renders and shows the card as done (F-025)", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  write(root, EV, { id: "T-M1-01", milestone: "M1", status: "done" });
  const plan = loadPlan(root, config);
  assert.deepEqual(plan.issues, []);
  assert.equal(cardStatus(plan, "T-M1-01"), "done");
  assert.doesNotThrow(() => renderState(plan));
  assert.doesNotThrow(() => sessionContext(plan));
  const row = renderState(plan).split("\n").find((l) => l.includes("[T-M1-01]"));
  assert.ok(row?.includes("✓ passed"), row);
  assert.doesNotThrow(() => renderMirror(plan));
  assert.ok(renderMirror(plan).includes("- [x] T-M1-01"));
});

test("evidence whose verified has no time keeps the card as started, not verified (F-025)", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  write(root, EV, { id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: "2026-01-01T00:00:00.000Z" }, verified: "x" });
  const plan = loadPlan(root, config);
  assert.ok(plan.issues.includes(`${EV}: verified has no time — read as not verified`), plan.issues.join("\n"));
  const ev = plan.evidence.get("T-M1-01");
  assert.ok(ev);
  assert.equal("verified" in ev, false);
  assert.equal(cardStatus(plan, "T-M1-01"), "in_progress", "B-142: the card reads as in progress");
  assert.match(verifySummary(plan, ev), /^started 2026-01-01 00:00 · not verified yet$/, "B-142: and as started, not verified");
  assert.doesNotThrow(() => renderState(plan));
});

test("evidence whose verified has a non-text time is also read as not verified (F-025)", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  write(root, EV, { id: "T-M1-01", milestone: "M1", status: "done", started: { at: "2026-01-01T00:00:00.000Z" }, verified: { at: 5, pass: true } });
  const plan = loadPlan(root, config);
  assert.ok(plan.issues.includes(`${EV}: verified has no time — read as not verified`), plan.issues.join("\n"));
  assert.doesNotThrow(() => renderState(plan));
});

test("well-formed evidence adds no shape issue (F-025)", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  write(root, EV, { id: "T-M1-01", milestone: "M1", status: "done", started: { at: "2026-01-01T00:00:00.000Z" }, verified: { at: "2026-01-02T00:00:00.000Z", pass: true } });
  const plan = loadPlan(root, config);
  assert.deepEqual(plan.issues.filter((i) => i.includes(EV)), []);
  assert.ok(plan.evidence.get("T-M1-01").verified);
});
