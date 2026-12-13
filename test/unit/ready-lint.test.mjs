import assert from "node:assert/strict";
import { after, test } from "node:test";
import { cleanup, commitAll, lib, planRepo, write } from "../helpers.mjs";

/** Definition of ready as lint rules (docs/specs/sdlc-artifacts.md rules 9-16). */
const plan = await lib("plan.mjs");
const lint = await lib("lint.mjs");
const parallel = await lib("parallel.mjs");
after(cleanup);

const A = "T-M1-01";
const B = "T-M1-02";

/** A card file: extra frontmatter lines in `front`, a body after the title, one "Done when" command. */
const cardText = (id, { touch = ["docs/x.md"], front = "", body = "", done = "true" } = {}) =>
  `---\nid: ${id}\nmilestone: M1\ntitle: card ${id}\nsize: M\nrole: implementer\n${front}touch:\n${touch.map((t) => `  - ${t}`).join("\n")}\n---\n\n# ${id}\n\n${body}## Done when\n\n- \`${done}\`\n`;

const load = (p) => plan.loadPlan(p.root, p.config);
const findings = (p, id) => lint.lintPlan(load(p), [id], lint.lintIo(p.root)).findings.filter((f) => f.id === id);
const rule = (p, id, name) => findings(p, id).filter((f) => f.rule === name);
const done = (p, id) => write(p.root, `docs/plan/evidence/${id}.json`, { id, milestone: "M1", status: "done", attempts: 1, verified: { at: "2026-01-01T00:00:00.000Z", pass: true } });
const pick = (p, id) =>
  write(p.root, `docs/plan/evidence/approvals/${id}.json`, { target: id, records: [{ n: 1, at: "2026-01-01T00:00:00.000Z", kind: "files", said: "option B", pick: "B", files: {}, head: "abc" }] });

async function project({ config = {}, cards = {}, files = {} } = {}) {
  const p = await planRepo({ config, cards: [{ id: A }, { id: B }], files });
  for (const [id, text] of Object.entries(cards)) write(p.root, `docs/plan/tasks/M1/${id}.md`, text);
  return p;
}

const TASTE = { front: "taste: true\n", body: "## Options\n\n- A: calm\n- B: dense\n\n" };

test("SDLC-AC-05 ready-pick: a card that depends on a taste card without a pick is an error, with the pick none", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  const hits = rule(p, B, "ready-pick");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, B)));
  assert.equal(hits[0].level, "error");
  assert.ok(hits[0].message.includes(A) && hits[0].message.includes("--pick"), hits[0].message);
  assert.deepEqual(rule(p, A, "ready-pick"), [], "the taste card itself depends on nothing");
  pick(p, A);
  assert.deepEqual(rule(p, B, "ready-pick"), []);
  // a taste card that is not done but has a pick satisfies the rule (the pick is what matters)
  write(p.root, `docs/plan/evidence/${A}.json`, { id: A, milestone: "M1", status: "in_progress", attempts: 0 });
  assert.deepEqual(rule(p, B, "ready-pick"), []);
});

test("SDLC-AC-05 ready-pick: an approval without a pick, or a budget answer, is not the owner's pick", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  write(p.root, `docs/plan/evidence/approvals/${A}.json`, { target: A, records: [{ n: 1, at: "2026-01-01T00:00:00.000Z", kind: "files", said: "looks fine", files: {}, head: "abc" }] });
  assert.equal(rule(p, B, "ready-pick").length, 1);
  assert.equal(plan.tastePicked(load(p), A), false);
});

test("SDLC-AC-06 ready-question: an unchecked item under ## Owner questions is an error, a ticked one is not", async () => {
  const p = await project({ cards: { [A]: cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n- [x] which font?\n\n" }) } });
  const hits = rule(p, A, "ready-question");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "error");
  assert.ok(hits[0].message.includes("1 unanswered"), hits[0].message);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n- [x] which colour?\n\n" }));
  assert.deepEqual(rule(p, A, "ready-question"), []);
  // the Thai heading counts, and an unchecked box inside a code fence does not
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## คำถามถึงเจ้าของงาน\n\n- [ ] สีอะไร\n\n" }));
  assert.equal(rule(p, A, "ready-question").length, 1);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n```\n- [ ] not a question\n```\n\n" }));
  assert.deepEqual(rule(p, A, "ready-question"), []);
});

test("SDLC-AC-06 task:next --parallel: a card with an owner error is left out and named, then listed once answered", async () => {
  const p = await project({ cards: { [A]: cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n\n" }), [B]: cardText(B, { touch: ["docs/y.md"], front: `depends:\n  - ${A}\n` }) } });
  const m = () => load(p).milestones[0];
  const first = parallel.pickParallel(load(p), m());
  assert.deepEqual(first.parallel.code.concat(first.parallel.main), []);
  assert.deepEqual(first.skipped.find((s) => s.id === A), { id: A, reason: "waits for the owner: ready-question" });
  assert.deepEqual(plan.nextCards(load(p), m()), []);
  assert.ok(plan.nextLine(load(p), m()).includes(`${A} waits for the owner: ready-question`), plan.nextLine(load(p), m()));
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n- [x] which colour?\n\n" }));
  commitAll(p.root, "answered");
  const second = parallel.pickParallel(load(p), m());
  assert.ok(second.parallel.code.concat(second.parallel.main).includes(A), JSON.stringify(second));
  assert.deepEqual(plan.nextCards(load(p), m()), [A]);
});

test("SDLC-AC-05 task:next: a card behind a taste card without a pick waits for the owner, with the pick it starts", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { touch: ["docs/y.md"], front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  const m = () => load(p).milestones[0];
  assert.deepEqual(plan.nextCards(load(p), m()), []);
  assert.equal(parallel.pickParallel(load(p), m()).skipped.find((s) => s.id === B)?.reason, "waits for the owner: ready-pick");
  pick(p, A);
  assert.deepEqual(plan.nextCards(load(p), m()), [B]);
});
