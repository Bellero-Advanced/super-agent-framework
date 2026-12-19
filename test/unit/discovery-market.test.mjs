import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

const { startCard, verifyCard } = await lib("task.mjs");
const discovery = "T-M1-01";
const build = "T-M1-02";
const output = "docs/discovery/channel.json";
const cli = (p, entry, ...args) =>
  spawnSync(process.execPath, [join(REPO, "kit", "tools-saf", "bin", entry), ...args], { cwd: p.root, encoding: "utf8" });
after(cleanup);

const sample = () => ({
  segment: "Repair shops", pain: "Weekly reconciliation repeats", currentAlternative: "Manual tally",
  uncertainty: "Retention needs evidence", contradictions: "One shop preferred paper",
  smallestSlice: "One export", nonGoals: "Accounting integration", reason: "Continue with the viable channel",
  nextStep: "Repeat the offer with five shops",
  experiment: { test: "Offer a paid export", metric: "Shops requesting another export", threshold: 2,
    timebox: "Two weeks", stopRule: "Stop if delivery delays repairs", paid: true, observed: 2, stopTriggered: false },
  use: { status: "observed", note: "Two shops repeated", source: "Anonymized request tally" },
  payment: { status: "observed", note: "Two orders paid", source: "Anonymized order tally" },
  decision: "build",
  goToMarket: { seller: "Founder", channel: "Workshop directory", unit: "THB", horizon: "Three months",
    requiresSelfService: false, selfService: false,
    evidence: { status: "observed", note: "Two sales traced to the directory", source: "Anonymized channel tally" },
    cash: 100, minutes: 60, hourlyRate: 300, customers: 2, contribution: 201 },
});

function project(lang = "en") {
  return planRepo({
    config: { people: { docLanguage: lang } },
    cards: [{ id: discovery }, { id: build, depends: [discovery] }],
    files: {
      [`docs/plan/tasks/M1/${discovery}.md`]: card({ id: discovery, touch: [output] }).replace("size: M",
        `size: M\nkind: discovery\noutput: [${output}]\ndecision_output: ${output}`),
      [output]: sample(),
    },
  });
}

function check(p, doc) {
  write(p.root, output, doc);
  return cli(p, "discovery.mjs", discovery);
}

test("DISC-AC-09 malformed sales evidence fails by field and omitted sections stay valid", async () => {
  const p = await project();
  for (const [field, mutate] of [
    ["goToMarket", (d) => { d.goToMarket = null; }],
    ["goToMarket.seller", (d) => { d.goToMarket.seller = ""; }],
    ["goToMarket.cash", (d) => { d.goToMarket.cash = Number.MAX_SAFE_INTEGER + 1; }],
    ["goToMarket.minutes", (d) => { d.goToMarket.minutes = -1; }],
    ["goToMarket.hourlyRate", (d) => { d.goToMarket.hourlyRate = 0; }],
    ["goToMarket.evidence.source", (d) => { d.goToMarket.evidence = { status: "reported", note: "Forecast" }; }],
    ["experiment.paid", (d) => { d.experiment.paid = false; }],
  ]) {
    const doc = sample();
    mutate(doc);
    const result = check(p, doc);
    assert.equal(result.status, 1, field);
    assert.ok(result.stderr.includes(field), result.stderr);
  }
  const legacy = sample();
  delete legacy.goToMarket;
  assert.equal(check(p, legacy).status, 0);
});

test("DISC-AC-09 planners in both languages prompt for channel comparison and a low-cost experiment", () => {
  for (const [lang, terms] of [["en", /compare.*channel.*low-cost/i], ["th", /เปรียบเทียบ.*ช่องทาง.*ต้นทุนต่ำ/u]]) {
    const template = readFileSync(join(REPO, "kit", "tools-saf", "templates", lang, "commands", "saf-plan.md"), "utf8");
    assert.match(template, terms);
  }
});

test("DISC-AC-10 exact CAC must be strictly below contribution", async () => {
  const p = await project();
  for (const [acquisition, accepted] of [
    [{ contribution: 200 }, false],
    [{ contribution: 201 }, true],
    [{ contribution: 200, hourlyRate: 301, minutes: 60 }, false],
    [{ contribution: 200, hourlyRate: 299, minutes: 60 }, true],
    [{ cash: Number.MAX_SAFE_INTEGER, minutes: 1, hourlyRate: 1, customers: 1, contribution: Number.MAX_SAFE_INTEGER }, false],
  ]) {
    const doc = sample();
    Object.assign(doc.goToMarket, acquisition);
    const result = check(p, doc);
    assert.equal(result.status, accepted ? 0 : 1, JSON.stringify(acquisition));
    if (!accepted) assert.match(result.stderr, /goToMarket\.contribution/u);
    else assert.match(result.stdout, acquisition.hourlyRate ? /CAC · 199\.5$/mu : /CAC · 200$/mu);
  }
});

test("DISC-AC-11 insufficient channel evidence blocks build and permits iteration or stopping", async () => {
  for (const lang of ["en", "th"]) {
    const p = await project(lang);
    for (const gap of [
      { cash: null },
      { customers: 0 },
      { evidence: { status: "reported", note: "Forecast", source: "Pilot estimates" } },
      { requiresSelfService: true },
      { selfService: null },
    ]) {
      const doc = sample();
      Object.assign(doc.goToMarket, gap);
      assert.equal(check(p, doc).status, 1, JSON.stringify(gap));
      for (const decision of ["iterate", "stop"]) {
        doc.decision = decision;
        const result = check(p, doc);
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, lang === "th" ? /ช่องทางการขาย/u : /Sales channel/u);
        assert.match(result.stdout, /CAC/u);
        if (gap.cash === null || gap.customers === 0) {
          assert.match(result.stdout, lang === "th" ? /CAC · ยังไม่ทราบ/u : /CAC · Unknown/iu);
        }
      }
    }
  }
});

test("DISC-AC-11 a missing or zero paying count shows how to correct a build in both languages", async () => {
  for (const [lang, correction] of [
    ["en", /Record at least one observed new paying customer.*choose iterate or stop/u],
    ["th", /บันทึกลูกค้าใหม่ที่ชำระเงินจริงอย่างน้อยหนึ่งราย.*เลือก iterate หรือ stop/u],
  ]) {
    const p = await project(lang);
    for (const customers of [0, null]) {
      const doc = sample();
      doc.goToMarket.customers = customers;
      const result = check(p, doc);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /goToMarket\.customers/u);
      assert.match(result.stderr, correction);
    }
  }
});

test("DISC-AC-11 verification and dependent readiness use the same sales evidence", async () => {
  const p = await project();
  const doc = sample();
  const ctx = fakeCtx(p.root, p.config);
  startCard(ctx, discovery);
  doc.goToMarket.cash = null;
  write(p.root, output, doc);
  const failed = await verifyCard(ctx, discovery);
  assert.equal(failed.status, "failed");
  assert.ok(failed.verified.output.some(({ field }) => field === "goToMarket.cash"));
  doc.decision = "iterate";
  write(p.root, output, doc);
  const accepted = await verifyCard(ctx, discovery);
  assert.equal(accepted.status, "done");
  commitAll(p.root, "record valid iteration");
  assert.throws(() => startCard(ctx, build), /T-M1-01.*iterate/u);
});
