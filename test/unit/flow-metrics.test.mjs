import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, lib, planRepo, write } from "../helpers.mjs";

/** Flow metrics (docs/specs/sdlc-artifacts.md rules 17-19, scenario SDLC-AC-10). */
const flow = await lib("flow.mjs");
const { loadPlan } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
const { TEXT } = await lib("text.mjs");
after(cleanup);

const NOW = "2026-01-06T06:30:00.000Z";
const evidence = (id, extra) => ({ id, milestone: "M1", status: "done", attempts: 1, ...extra });
const times = (a, b) => ({ started: { at: a, base: "x" }, verified: { at: b, pass: true } });
const round = (n, result) => ({ round: n, result, kinds: result === "fail" ? ["spec-mismatch"] : [], at: "2026-01-02T00:00:00.000Z", head: "abc1234" });

/** Six cards: three done (one passed at its second attempt, one `added: fix`), one in progress, one with no `started`, one not started. */
const CARDS = ["T-M1-01", "T-M1-02", "T-M1-03", "T-M1-04", "T-M1-05", "T-M1-06"].map((id) => ({ id, touch: ["src/**"] }));
const EVIDENCE = {
  "T-M1-01": evidence("T-M1-01", times("2026-01-02T10:00:00.000Z", "2026-01-02T12:05:00.000Z")),
  "T-M1-02": evidence("T-M1-02", { attempts: 2, ...times("2026-01-02T09:00:00.000Z", "2026-01-03T10:30:00.000Z") }),
  "T-M1-03": evidence("T-M1-03", times("2026-01-02T08:00:00.000Z", "2026-01-02T08:40:00.000Z")),
  "T-M1-04": { id: "T-M1-04", milestone: "M1", status: "in_progress", attempts: 0, started: { at: "2026-01-05T00:00:00.000Z", base: "x" } },
  "T-M1-05": { id: "T-M1-05", milestone: "M1", status: "done", attempts: 1, verified: { at: "2026-01-03T00:00:00.000Z", pass: true } },
};
const REVIEWS = {
  "T-M1-01": [round(1, "pass")],
  "T-M1-02": [round(1, "fail"), round(2, "pass")],
};

async function fixture() {
  const { root, config } = await planRepo({ cards: CARDS });
  const file = join(root, "docs/plan/tasks/M1/T-M1-03.md");
  write(root, "docs/plan/tasks/M1/T-M1-03.md", readFileSync(file, "utf8").replace("size: M\n", "size: M\nadded: fix\n"));
  for (const [id, ev] of Object.entries(EVIDENCE)) write(root, `docs/plan/evidence/${id}.json`, ev);
  for (const [id, rounds] of Object.entries(REVIEWS)) write(root, `docs/plan/evidence/reviews/${id}.json`, { id, rounds });
  return { root, config, plan: loadPlan(root, config) };
}

test("SDLC-AC-10 flowOf: cycle of each done card, throughput, first-pass, review fail, rework, aging and the card with no times", async () => {
  const { plan } = await fixture();
  const f = flow.flowOf(plan, "M1", NOW);
  assert.deepEqual(f.done.map((d) => [d.id, d.cycleMs]), [["T-M1-01", 125 * 60000], ["T-M1-02", (25 * 60 + 30) * 60000], ["T-M1-03", 40 * 60000]]);
  assert.equal(f.throughput, 3);
  assert.deepEqual(f.firstPass, { n: 2, of: 3 });
  assert.deepEqual(f.reviewFail, { n: 1, of: 2 });
  assert.deepEqual(f.rework, { n: 1, ids: ["T-M1-03"] });
  assert.deepEqual(f.aging.map((a) => [a.id, a.ageMs]), [["T-M1-04", 30.5 * 3600000]], "age = now minus started.at");
  assert.deepEqual(f.noTimes, [{ id: "T-M1-05", why: "started.at" }]);
  assert.equal(f.cycleMedianMs, 125 * 60000);
  assert.equal(f.empty, false);
});

test("SDLC-AC-10 task:report has a Flow section with the numbers, the cycle table, the aging card and the card with no times", async () => {
  const { root, plan } = await fixture();
  const text = renderReport({ plan, files: listRepoFiles(root), read: (f) => readFileSync(join(root, f), "utf8"), now: new Date(NOW) }, "M1");
  const section = text.slice(text.indexOf("## Flow"), text.indexOf("## Exit gates"));
  assert.match(section, /^## Flow$/m);
  const en = TEXT.en.report;
  for (const key of flow.FLOW_METRIC_ORDER) assert.ok(section.includes(flow.FLOW_METRICS[key].en.name), `the table names ${key}`);
  assert.match(section, /^\| Throughput \| 3 \|/m);
  assert.match(section, /^\| First-pass share \| 2 \/ 3 \|/m);
  assert.match(section, /^\| Review fail share \| 1 \/ 2 \|/m);
  assert.match(section, /^\| Rework \| 1 \|/m);
  assert.match(section, /^\| Aging work in progress \| 1 · T-M1-04 1d 6h 30m \|/m);
  assert.match(section, /^\| T-M1-01 \| .* \| 2h 05m \| 1 \|$/m);
  assert.match(section, /^\| T-M1-02 \| .* \| 1d 1h 30m \| 2 \|$/m);
  assert.match(section, /^- T-M1-04: 1d 6h 30m \(started /m);
  assert.match(section, new RegExp(`^- T-M1-05: ${en.flowNoTimesWhy["started.at"]}$`, "m"));
  assert.ok(section.includes(flow.FLOW_SOURCES_URL), "a link to the page that holds the sources");
  assert.ok(text.indexOf("## Effort and review rounds") < text.indexOf("## Flow"));
});

test("SDLC-AC-10 (rule 18) evidence in odd shapes goes under no times and never stops flowOf or the report", async () => {
  const odd = {
    "T-M1-01": { id: "T-M1-01", status: "done", started: "x", verified: { at: "2026-01-02T12:00:00.000Z" }, attempts: 1 },
    "T-M1-02": { id: "T-M1-02", status: "done", started: { at: "not a date" }, verified: { at: "2026-01-02T12:00:00.000Z" } },
    "T-M1-03": { id: "T-M1-03", status: "done", started: { at: "2026-01-02T10:00:00.000Z" }, verified: {} },
    "T-M1-04": { id: "T-M1-04", status: "done", started: { at: "2026-01-02T10:00:00.000Z" }, verified: [] },
    "T-M1-05": { id: "T-M1-05", status: "in_progress", started: { at: 5 } },
    "T-M1-06": { id: "T-M1-06", status: "done", started: { at: "2026-01-02T10:00:00.000Z" }, verified: { at: "2026-01-02T09:00:00.000Z" }, attempts: "many" },
  };
  const ids = Object.keys(odd);
  const plan = { milestones: [{ id: "M1", cards: ids }], cards: new Map(), evidence: new Map(Object.entries(odd)), reviews: new Map(), unreadableReviews: new Map() };
  const f = flow.flowOf(plan, "M1", NOW);
  assert.deepEqual(f.noTimes.map((x) => x.id), ids);
  assert.equal(f.throughput, 0);
  assert.equal(f.aging.length, 0);
  assert.equal(f.cycleMedianMs, null);
  assert.deepEqual(f.firstPass, { n: 0, of: 0 });
  const { root, config } = await planRepo({ cards: CARDS });
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", milestone: "M1", status: "done", started: "x", attempts: 1, verified: { at: "not a date", pass: true } });
  const text = renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (x) => readFileSync(join(root, x), "utf8"), now: new Date(NOW) }, "M1");
  assert.match(text, /^- T-M1-01: /m, "listed under no times");
  assert.match(text, /^\| T-M1-01 \| .* \| \? \| 1 \|/m, "the cards table shows ? for a time it cannot read");
  assert.throws(() => flow.flowOf(plan, "M9", NOW), /no milestone M9/);
});

test("SDLC-AC-10 (edge) a milestone with no started card gives zero numbers and says so; restart counts the attempts of earlier starts", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  const empty = renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (x) => readFileSync(join(root, x), "utf8"), now: new Date(NOW) }, "M1");
  assert.match(empty, /^\| Throughput \| 0 \|/m);
  assert.match(empty, /^\| Cycle time \(median\) \| — \|/m);
  assert.ok(empty.includes(TEXT.en.report.flowNone("M1")));
  const plan = { milestones: [{ id: "M1", cards: ["T-M1-01"] }], cards: new Map(), evidence: new Map([["T-M1-01", { ...EVIDENCE["T-M1-01"], attempts: 1, before: { starts: 1, attempts: 2 } }]]), reviews: new Map() };
  assert.deepEqual(flow.flowOf(plan, "M1", NOW).firstPass, { n: 0, of: 1 }, "an earlier failed attempt means the first run did not pass");
});

test("SDLC-AC-10 the metric names and meanings are one table with an English and a Thai line each, and a Thai report uses the Thai names", async () => {
  for (const key of flow.FLOW_METRIC_ORDER) {
    for (const lang of ["en", "th"]) assert.ok(flow.FLOW_METRICS[key][lang].name && flow.FLOW_METRICS[key][lang].meaning, `${key} ${lang}`);
  }
  assert.deepEqual(Object.keys(flow.FLOW_METRICS), flow.FLOW_METRIC_ORDER);
  const { root, config } = await planRepo({ cards: CARDS, config: { people: { docLanguage: "th" } } });
  const text = renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (x) => readFileSync(join(root, x), "utf8"), now: new Date(NOW) }, "M1");
  assert.ok(text.includes(TEXT.th.report.flowTitle));
  assert.ok(text.includes(flow.FLOW_METRICS.throughput.th.meaning));
});

test("SDLC-AC-10 formatSpan writes minutes, hours and days; a span under a minute reads <1m", () => {
  assert.equal(flow.formatSpan(0), "<1m");
  assert.equal(flow.formatSpan(59999), "<1m");
  assert.equal(flow.formatSpan(5 * 60000), "5m");
  assert.equal(flow.formatSpan((2 * 60 + 5) * 60000), "2h 05m");
  assert.equal(flow.formatSpan((26 * 60 + 30) * 60000), "1d 2h 30m");
  assert.equal(flow.formatSpan(-1), "?");
});

test("B-050 the effort table ranks L cards after M cards, and a card whose review file cannot be read shows a question mark", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"] }, { id: "T-M1-02", size: "L", touch: ["lib/**"] }] });
  const started = (effort) => ({ at: "2026-01-02T10:00:00.000Z", base: "x", effort: { agent: "implementer", effort } });
  write(root, "docs/plan/evidence/T-M1-01.json", evidence("T-M1-01", { started: started("medium"), verified: { at: "2026-01-02T11:00:00.000Z", pass: true } }));
  write(root, "docs/plan/evidence/T-M1-02.json", evidence("T-M1-02", { started: started("medium"), verified: { at: "2026-01-02T11:00:00.000Z", pass: true } }));
  write(root, "docs/plan/evidence/reviews/T-M1-01.json", "{ not json");
  const text = renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (x) => readFileSync(join(root, x), "utf8"), now: new Date(NOW) }, "M1");
  const rows = text.split("\n").filter((l) => /^\| [ML] \| medium \|/.test(l));
  assert.deepEqual(rows.map((l) => l.slice(0, 5)), ["| M |", "| L |"], "M first, then L");
  assert.match(rows[0], /^\| M \| medium \| 1 \| 0\? \|/);
  assert.match(rows[1], /^\| L \| medium \| 1 \| 0 \|/);
});

test("SDLC-AC-10 a card that passed verify 1, failed its review and passed verify 2 counts as first-pass, with its cycle ending at verify 1", () => {
  const ev = { id: "T-M1-01", status: "done", attempts: 2, started: { at: "2026-01-02T10:00:00.000Z" }, verified: { at: "2026-01-02T15:00:00.000Z", pass: true } };
  const rounds = [
    { ...round(1, "fail"), verifyAttempts: 1, verifyAt: "2026-01-02T11:00:00.000Z" },
    { ...round(2, "pass"), verifyAttempts: 2, verifyAt: "2026-01-02T15:00:00.000Z" },
  ];
  const plan = (reviews, evidence = ev) => ({ milestones: [{ id: "M1", cards: ["T-M1-01"] }], cards: new Map(), evidence: new Map([["T-M1-01", evidence]]), reviews: new Map(reviews), unreadableReviews: new Map() });
  const f = flow.flowOf(plan([["T-M1-01", rounds]]), "M1", NOW);
  assert.deepEqual(f.firstPass, { n: 1, of: 1 });
  assert.equal(f.done[0].cycleMs, 60 * 60000, "the cycle ends at the first passing verify");
  assert.equal(f.done[0].verifiedAt, "2026-01-02T11:00:00.000Z");
  // rounds of an older start (verifyAt before started.at) are skipped; the earliest round of this start counts
  const restarted = { ...ev, started: { at: "2026-01-02T12:00:00.000Z" }, before: { starts: 1, attempts: 2 }, attempts: 1 };
  const old = [{ ...round(1, "fail"), verifyAttempts: 1, verifyAt: "2026-01-02T11:00:00.000Z" }, { ...round(2, "fail"), verifyAttempts: 1, verifyAt: "2026-01-02T13:00:00.000Z" }];
  const r = flow.flowOf(plan([["T-M1-01", old]], restarted), "M1", NOW);
  assert.deepEqual(r.firstPass, { n: 0, of: 1 }, "earlier starts' attempts count");
  assert.equal(r.done[0].cycleMs, 60 * 60000);
  // rounds without the fields (written before they existed) fall back to the evidence as it is
  const plain = flow.flowOf(plan([["T-M1-01", [round(1, "fail"), round(2, "pass")]]]), "M1", NOW);
  assert.deepEqual(plain.firstPass, { n: 0, of: 1 });
  assert.equal(plain.done[0].cycleMs, 5 * 3600000);
  // a card reviewed only after its second verify cannot be told apart: its first recorded pass is that one
  assert.deepEqual(flow.flowOf(plan([["T-M1-01", [{ ...round(1, "pass"), verifyAttempts: 2, verifyAt: "2026-01-02T15:00:00.000Z" }]]]), "M1", NOW).firstPass, { n: 0, of: 1 });
});

test("SDLC-AC-10 the Thai aging name reads as a count plus the oldest card, and the report links the metric anchor", () => {
  assert.match(flow.FLOW_METRICS.aging.en.meaning, /number of cards.*oldest/);
  assert.match(flow.FLOW_METRICS.aging.th.meaning, /จำนวนการ์ด.*เก่าที่สุด/);
  assert.ok(flow.FLOW_SOURCES_URL.endsWith("/docs/ai-sdlc.md#flow-metrics"));
});
