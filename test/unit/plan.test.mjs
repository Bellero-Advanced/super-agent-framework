import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { card, cleanup, fakeCtx, lib, milestone, planRepo, write } from "../helpers.mjs";

const { loadPlan, parseCard, nextCards, activeMilestone, renderState, sessionContext } = await lib("plan.mjs");
const { pickParallel } = await lib("parallel.mjs");
const { resolveConfig } = await lib("config.mjs");
const { defaultLintIds, lintIo, lintLine, lintPlan } = await lib("lint.mjs");
const { startCard, stateCheck } = await lib("task.mjs");
after(cleanup);

test("parseCard: id, folder, touch and criteria are required; role must be enabled", () => {
  const ok = parseCard("---\nid: T-M1-01\nmilestone: M1\ntitle: t\nrole: implementer\ntouch:\n  - src/**\n---\n## Done when\n- `npm test`\n- echo hi # comment\n", "docs/plan/tasks/M1/T-M1-01.md", ["implementer"]);
  assert.deepEqual(ok.issues, []);
  assert.deepEqual(ok.card.criteria, ["npm test", "echo hi"]);
  const th = parseCard("---\nid: T-M1-01\nmilestone: M1\ntitle: t\ntouch: [src/**]\n---\n## เกณฑ์ผ่าน\n- `true`\n", "docs/plan/tasks/M1/T-M1-01.md", null);
  assert.deepEqual(th.issues, []);
  const bad = parseCard("---\nid: T-M1-1\nmilestone: M2\ntitle: \nrole: wizard\n---\n", "docs/plan/tasks/M1/T-M1-02.md", ["implementer"]);
  assert.ok(bad.issues.length >= 5, bad.issues.join("\n"));
});

test("loadPlan validates milestone lists, dependencies and evidence", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }, { id: "T-M1-02", depends: ["T-M1-01"] }] });
  let plan = loadPlan(root, config);
  assert.deepEqual(plan.issues, []);
  assert.equal(activeMilestone(plan).id, "M1");
  assert.deepEqual(nextCards(plan, activeMilestone(plan)), ["T-M1-01"]);
  write(root, "docs/plan/tasks/M1/T-M1-03.md", "---\nid: T-M1-03\nmilestone: M1\ntitle: x\ntouch: [a]\ndepends: [T-M9-01]\n---\n## Done when\n- `true`\n");
  write(root, "docs/plan/evidence/T-M1-77.json", { id: "T-M1-77", status: "done" });
  write(root, "docs/plan/evidence/T-M1-03.json", { id: "T-M1-03", status: "in_progress" }); // a card with evidence that no cards: lists stays a plan error
  plan = loadPlan(root, config);
  assert.ok(plan.issues.some((i) => i.includes("not listed in cards of M1")));
  assert.ok(plan.issues.some((i) => i.includes("T-M9-01")));
  assert.ok(plan.issues.some((i) => i.includes("T-M1-77")));
});

test("PAR-AC-05 a card file no milestone lists and with no evidence is not a plan error; start and lint refuse it with the cards: line", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }, { id: "T-M1-02", depends: ["T-M1-01"] }] });
  write(root, "docs/plan/tasks/M1/T-M1-03.md", card({ id: "T-M1-03", title: "loose", touch: ["src/x.js"] }));
  const plan = loadPlan(root, config);
  assert.deepEqual(plan.issues, [], "a card task:new just wrote is no plan error");
  assert.ok(!plan.cards.has("T-M1-03") && plan.unlisted.has("T-M1-03"), "the plan leaves it out");
  // nothing that reads the plan trips over it
  assert.deepEqual(nextCards(plan, activeMilestone(plan)), ["T-M1-01"]);
  assert.deepEqual(pickParallel(plan, activeMilestone(plan)).parallel.code, ["T-M1-01"]);
  assert.deepEqual(stateCheck({ root, config }).issues, []);
  assert.ok(!readFileSync(join(root, "docs/plan/STATE.md"), "utf8").includes("T-M1-03"), "STATE.md does not list it");
  assert.throws(() => startCard(fakeCtx(root, config), "T-M1-03"), /T-M1-03 cannot start — no milestone lists this card yet — add the line "  - T-M1-03" under cards: in docs\/plan\/milestones\/M1\.md/);
  const r = lintPlan(plan, ["T-M1-03"], lintIo(root));
  assert.equal(r.errors, 1);
  assert.match(lintLine(r.findings[0]), /^T-M1-03 error card-unlisted: .*add the line "  - T-M1-03" under cards: in docs\/plan\/milestones\/M1\.md/);
  assert.deepEqual(defaultLintIds(plan), ["T-M1-01", "T-M1-02", "T-M1-03"], "task:lint with no id shows it too");
  // the line added → an ordinary card
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", cards: ["T-M1-01", "T-M1-02", "T-M1-03"], brief: true }));
  const listed = loadPlan(root, config);
  assert.ok(listed.cards.has("T-M1-03") && !listed.unlisted.has("T-M1-03"));
  // a card file that cannot be read stays a plan issue
  write(root, "docs/plan/tasks/M1/T-M1-04.md", "---\nid: T-M1-04\n---\n");
  assert.ok(loadPlan(root, config).issues.some((i) => i.includes("T-M1-04")));
});

test("parallel picker: touch overlap, caps, main-folder roles", async () => {
  const { root, config } = await planRepo({
    config: { workflow: { lanes: { code: 2, main: 1 } } },
    cards: [
      { id: "T-M1-01", touch: ["src/a/**"] },
      { id: "T-M1-02", touch: ["src/a/x.ts"] },
      { id: "T-M1-03", touch: ["src/b/**"] },
      { id: "T-M1-04", touch: ["src/c/**"] },
      { id: "T-M1-05", touch: ["docs/specs/**"], role: "designer" },
      { id: "T-M1-06", touch: ["docs/x/**"], role: "designer" },
    ],
  });
  const plan = loadPlan(root, config);
  const r = pickParallel(plan, activeMilestone(plan));
  assert.deepEqual(r.parallel.code, ["T-M1-01", "T-M1-03"]);
  assert.deepEqual(r.parallel.main, ["T-M1-05"]);
  const why = Object.fromEntries(r.skipped.map((s) => [s.id, s.reason]));
  assert.match(why["T-M1-02"], /T-M1-01/);
  assert.ok(why["T-M1-04"] && why["T-M1-06"]);
  const off = pickParallel(loadPlan(root, resolveConfig({ ...config, workflow: { ...config.workflow, worktrees: false } })), activeMilestone(plan));
  assert.deepEqual(off.parallel.code, []);
  assert.deepEqual(off.parallel.main, ["T-M1-01"], "lanes off → every card works in the main folder, one at a time");
});

test("STATE and session text render in both languages", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", title: "first" }] });
  const en = loadPlan(root, config);
  assert.match(renderState(en), /cards done 0\/1/);
  assert.match(sessionContext(en, () => ""), /next: T-M1-01 first/);
  const th = loadPlan(root, resolveConfig({ ...config, people: { docLanguage: "th" } }));
  assert.match(sessionContext(th, () => ""), /ถัดไป: T-M1-01 first/);
});
