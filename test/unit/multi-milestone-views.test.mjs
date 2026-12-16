import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** Every active milestone in STATE.md, the mirror, the session summary, task:next and the probe (docs/specs/multi-milestone.md rules 11-16, scenarios MMS-AC-09 to MMS-AC-12). */
const task = await lib("task.mjs");
const plan = await lib("plan.mjs");
const { textFor } = await lib("text.mjs");
const en = textFor("en");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const ROOMY = { workflow: { lanes: { code: 3, main: 1 } } };
const cli = (r, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: r.root, encoding: "utf8" });
const norm = (s) => s.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, "<time>");
const c = (id, touch, extra = {}) => ({ id, touch: [touch], ...extra });
const load = (r) => plan.loadPlan(r.root, r.config);
/** M1 plus the given milestones M2…, each with one card; one card of the first two in progress in its own worktree. */
async function many(n, started = 2) {
  const cards = Array.from({ length: n }, (_, i) => c(`T-M${i + 1}-01`, `d${i + 1}/**`));
  const r = await planRepo({ config: { workflow: { lanes: { code: n + 1, main: 1 } } }, cards, extra: cards.slice(1).map((k, i) => ({ id: `M${i + 2}`, status: "active", cards: [k.id] })) });
  for (const k of cards.slice(0, started)) task.startCard(fakeCtx(r.root, r.config), k.id, { worktree: true });
  return r;
}

// the output of today's code for one active milestone, rendered before this card changed anything (times replaced by <time>)
const GOLD = {
  "state": "# Work status (generated — do not edit by hand)\n\n> Written by `node tools/saf/bin/saf.mjs task state` · `node tools/saf/bin/saf.mjs task start` · `node tools/saf/bin/saf.mjs task verify` from the files in `docs/plan/` · a card becomes \"done\" only through `node tools/saf/bin/saf.mjs task verify <id>` · how it works: [README.md](README.md)\n\n## M1 milestone M1 — cards done 0/3\n\n- In progress: **T-M1-03** card T-M1-03 — started <time> · not verified yet\n- Next: T-M1-01 card T-M1-01\n- no budget\n\n| Card | Work | Status | Evidence |\n|---|---|---|---|\n| [T-M1-01](tasks/M1/T-M1-01.md) | card T-M1-01 | · not started | – |\n| [T-M1-02](tasks/M1/T-M1-02.md) | card T-M1-02 | · not started | – |\n| [T-M1-03](tasks/M1/T-M1-03.md) | card T-M1-03 | ▶ in progress | [T-M1-03.json](evidence/T-M1-03.json) · started <time> · not verified yet |\n\n### Exit gates of M1 (checked with `node tools/saf/bin/saf.mjs task verify M1`)\n\n| Gate | Criterion | Result |\n|---|---|---|\n| G1 | unit | not checked |\n| G2 | owner look | manual check |\n\n## Latest evidence\n\n- T-M1-03 card T-M1-03 — started <time> · not verified yet\n",
  "mirror": "<!-- Generated from docs/plan/ by node tools/saf/bin/saf.mjs task state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->\n# Plan: my-project — M1 milestone M1\nStatus: active\nSource: `docs/plan/milestones/M1.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `node tools/saf/bin/saf.mjs task verify <id>`\nno budget\n\n## Goal\ntest\n\n## Done When\n- [ ] G1 unit\n- [ ] G2 owner look (manual check)\n\n## Task List\n- [ ] T-M1-01 card T-M1-01\n- [ ] T-M1-02 card T-M1-02\n- [ ] T-M1-03 card T-M1-03 — started <time> · not verified yet\n",
  "summary": "[my-project work status — injected by the SessionStart hook from docs/plan/ · full view docs/plan/STATE.md]\nmilestone: M1 milestone M1 · cards done 0/3\nno budget\ncard in progress: T-M1-03 card T-M1-03 (docs/plan/tasks/M1/T-M1-03.md) — started <time> · not verified yet · agent implementer\n  criteria: true\n  may touch: c/**\nnext: T-M1-01 card T-M1-01\nhow to work: node tools/saf/bin/saf.mjs task start <id> → do the card → node tools/saf/bin/saf.mjs task verify <id> (the only way a card becomes \"done\") → commit · .saf/plan.md and STATE.md are generated, never tick boxes by hand\n",
  "nextText": "M1 — 1 card(s) can start:\n  T-M1-01 card T-M1-01\nin progress: T-M1-03 card T-M1-03\n",
  "nextJson": "{\n  \"milestone\": \"M1\",\n  \"startable\": [\n    \"T-M1-01\"\n  ],\n  \"active\": [\n    \"T-M1-03\"\n  ],\n  \"side\": []\n}\n",
  "parallelText": "M1 — set that can start together (read only · starts nothing)\nin progress: T-M1-03 card T-M1-03 [main-folder lane]\ncode lane:\n  ✓ T-M1-01 card T-M1-01\nmain-folder lane: none\nfree lanes: code 2 · main 0\n  · T-M1-02 — waits for T-M1-01\n",
  "parallelJson": "{\n  \"milestone\": \"M1\",\n  \"parallel\": {\n    \"code\": [\n      \"T-M1-01\"\n    ],\n    \"main\": []\n  },\n  \"active\": [\n    \"T-M1-03\"\n  ],\n  \"skipped\": [\n    {\n      \"id\": \"T-M1-02\",\n      \"reason\": \"waits for T-M1-01\"\n    }\n  ],\n  \"side\": [],\n  \"free\": {\n    \"code\": 2,\n    \"main\": 0\n  },\n  \"capHeld\": [],\n  \"watch\": []\n}\n",
  "question": "Answer only from information already in this session's context; do not guess or open files. Which milestone is active (its id), how many cards are done out of the total, and the ids of every card in progress? Reply on one line as: <milestone id> done <n>/<total> · <card id> <title> · … (if no card is in progress write the word none instead). If the context does not contain this information, reply with the single word unknown.",
  "target": {
    "milestone": "M1",
    "done": 0,
    "total": 3,
    "cards": [
      {
        "id": "T-M1-03",
        "title": "card T-M1-03"
      }
    ]
  }
};

async function oneActive() {
  const r = await planRepo({ config: ROOMY, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**", { depends: ["T-M1-01"] }), c("T-M1-03", "c/**")], gates: [{ id: "G1", text: "unit", run: ["true"] }, { id: "G2", text: "owner look" }] });
  task.startCard(fakeCtx(r.root, r.config), "T-M1-03");
  return r;
}

test("MMS-AC-09 with one active milestone STATE.md, the mirror, the session summary, task next and the probe question are byte-equal to today's", async () => {
  const r = await oneActive();
  const p = load(r);
  assert.equal(norm(plan.renderState(p)), GOLD.state);
  assert.equal(norm(plan.renderMirror(p)), GOLD.mirror);
  assert.equal(norm(plan.sessionContext(p)), GOLD.summary);
  assert.equal(cli(r, "task", "next").stdout, GOLD.nextText);
  assert.equal(cli(r, "task", "next", "--json").stdout, GOLD.nextJson);
  // the in-progress label names the lane the card really holds (B-146 B-151), not its role's lane
  assert.equal(cli(r, "task", "next", "--parallel").stdout, GOLD.parallelText);
  assert.equal(cli(r, "task", "next", "--parallel", "--json").stdout, GOLD.parallelJson);
  assert.equal(task.PROBE_QUESTION, GOLD.question);
  assert.equal(task.probeQuestion(task.probeTarget(p)), GOLD.question);
  assert.deepEqual(task.probeTarget(p), GOLD.target);
});

test("MMS-AC-10 several active milestones: one STATE.md block each under the text-table heading, two mirror sections, two summary groups — each with its own card in progress", async () => {
  const r = await many(2);
  const p = load(r);
  const state = plan.renderState(p);
  const h1 = `## ${en.activeHeading("M1", "milestone M1")} — `;
  const h2 = `## ${en.activeHeading("M2", "milestone M2")} — `;
  assert.ok(state.indexOf(h1) > 0 && state.indexOf(h2) > state.indexOf(h1), state);
  assert.match(state.slice(state.indexOf(h1), state.indexOf(h2)), /\*\*T-M1-01\*\*/);
  assert.match(state.slice(state.indexOf(h2)), /\*\*T-M2-01\*\*/);
  assert.doesNotMatch(state.slice(state.indexOf(h1), state.indexOf(h2)), /T-M2-01/);
  const mirror = plan.renderMirror(p);
  assert.equal(mirror.match(/^# Plan: /gm).length, 2);
  assert.ok(mirror.indexOf("— M1 milestone M1") < mirror.indexOf("— M2 milestone M2"));
  assert.equal(mirror.match(/^## Task List$/gm).length, 2);
  assert.equal(mirror.match(/^## Goal$/gm).length, 2);
  const summary = plan.sessionContext(p);
  const lines = summary.split("\n");
  const i1 = lines.indexOf(en.sessionMilestone("M1", "milestone M1", 0, 1));
  const i2 = lines.indexOf(en.sessionMilestone("M2", "milestone M2", 0, 1));
  assert.ok(i1 >= 0 && i2 > i1, summary);
  assert.ok(lines.slice(i1, i2).some((l) => l.includes("card in progress: T-M1-01")), summary);
  assert.ok(lines.slice(i2).some((l) => l.includes("card in progress: T-M2-01")), summary);
  // the Thai table has the same keys
  assert.match(textFor("th").activeHeading("M2", "x"), /M2/);
});

test("MMS-AC-11 after MULTI_LIMITS.summaryFull milestones each further one is a single line in the session summary", async () => {
  const n = plan.MULTI_LIMITS.summaryFull + 1;
  const r = await many(n, n);
  const lines = plan.sessionContext(load(r)).split("\n");
  const last = `M${n}`;
  assert.deepEqual(lines.filter((l) => l.includes(`milestone: ${last}`)), [en.sessionBrief(last, 0, 1, `T-${last}-01`)]);
  assert.ok(!lines.some((l) => l.includes(`T-${last}-01`) && l.startsWith("card in progress")), "no card block for the single-line milestone");
  for (let i = 1; i <= plan.MULTI_LIMITS.summaryFull; i++) assert.ok(lines.includes(en.sessionMilestone(`M${i}`, `milestone M${i}`, 0, 1)), `M${i} in full`);
});

test("MMS-AC-12 the probe judge wants every active milestone with its count and every card in progress; one milestone keeps today's question", async () => {
  const r = await many(2);
  const p = load(r);
  const t = task.probeTarget(p);
  assert.deepEqual(t.milestones, [{ milestone: "M1", done: 0, total: 1 }, { milestone: "M2", done: 0, total: 1 }]);
  assert.deepEqual(t.cards.map((x) => x.id), ["T-M1-01", "T-M2-01"]);
  assert.equal(task.probeQuestion(t), task.PROBE_QUESTION_MULTI);
  assert.notEqual(task.PROBE_QUESTION_MULTI, task.PROBE_QUESTION);
  assert.ok(task.judgeProbe(t, "M1 done 0/1 · M2 done 0/1 · T-M1-01 card · T-M2-01 card"));
  assert.ok(!task.judgeProbe(t, "M1 done 0/1 · T-M1-01 card · T-M2-01 card"), "names only M1");
  assert.ok(!task.judgeProbe(t, "M1 done 0/1 · M2 done 1/2 · T-M1-01 card · T-M2-01 card"), "wrong count for M2");
  assert.ok(!task.judgeProbe(t, "M1 done 0/1 · M2 done 0/1 · T-M1-01 card"), "misses a card");
  assert.ok(!task.judgeProbe(t, "unknown"));
  assert.match(task.describeProbeTarget(t), /^M1 done 0\/1 · M2 done 0\/1 · T-M1-01 card T-M1-01/);
  const one = await oneActive();
  assert.equal(task.probeTarget(load(one)).milestones, undefined);
  assert.equal(task.probeQuestion(task.probeTarget(load(one))), task.PROBE_QUESTION);
});

test("rule 15 task next --json with several active milestones is { milestones: [{ milestone, startable }], active, side }", async () => {
  const r = await many(2, 1);
  const json = JSON.parse(cli(r, "task", "next", "--json").stdout);
  assert.deepEqual(Object.keys(json), ["milestones", "active", "side"]);
  assert.deepEqual(json.milestones, [{ milestone: "M1", startable: [] }, { milestone: "M2", startable: ["T-M2-01"] }]);
  assert.deepEqual(json.active, ["T-M1-01"]);
  assert.deepEqual(json.side, []);
  const text = cli(r, "task", "next").stdout;
  assert.match(text, /^M1 — 0 card\(s\) can start:\nM2 — 1 card\(s\) can start:\n {2}T-M2-01 card T-M2-01\nin progress: T-M1-01 card T-M1-01\n$/);
  const par = JSON.parse(cli(r, "task", "next", "--parallel", "--json").stdout);
  assert.deepEqual(par.milestones, ["M1", "M2"]);
  assert.equal(par.milestone, undefined);
});

test("B-083 the mirror does not mark a slice gate passed by approval as a manual check", async () => {
  const r = await planRepo({ cards: [c("T-M1-01", "a/**")], gates: [{ id: "G1", text: "owner look" }] });
  const p = load(r);
  const m = p.milestones[0];
  m.gates[0].slice = 1;
  assert.match(plan.renderMirror(p), /- \[ \] G1 owner look \(manual check\)/);
  p.gateEvidence.set("M1", { id: "M1", verified: { at: "2026-12-01T00:00:00Z", gates: [{ id: "G1", pass: true, commands: [] }] } });
  assert.match(plan.renderMirror(p), /- \[x\] G1 owner look\n/);
});

test("B-090 the session summary says why a held line is missing when a reviews file cannot be read", async () => {
  const r = await planRepo({ cards: [c("T-M1-01", "a/**")] });
  task.startCard(fakeCtx(r.root, r.config), "T-M1-01");
  assert.ok(!plan.sessionContext(load(r)).includes("review rounds cannot be read"));
  write(r.root, "docs/plan/evidence/reviews/T-M1-01.json", "{ not json");
  const summary = plan.sessionContext(load(r));
  const line = summary.split("\n").filter((l) => l.includes("review rounds cannot be read"));
  assert.equal(line.length, 1);
  assert.match(line[0], /^⚠ T-M1-01: .*T-M1-01\.json/);
});

test("B-188 an untracked retro file in the main folder does not count against a card in progress", async () => {
  const r = await planRepo({ cards: [c("T-M1-01", "a/**")] });
  const ctx = fakeCtx(r.root, r.config);
  task.startCard(ctx, "T-M1-01");
  write(r.root, "docs/plan/retros/M1.md", "# retro\n");
  write(r.root, "a/x.txt", "mine\n");
  const p = load(r);
  const got = task.cardFiles(ctx, p.cards.get("T-M1-01"), p.evidence.get("T-M1-01"));
  assert.deepEqual(got.changed, ["a/x.txt"]);
  assert.ok(!got.raw.includes("docs/plan/retros/M1.md"));
  assert.ok(plan.alwaysAllowed(r.config).includes("docs/plan/retros/**"));
});
