import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, git, lib, planRepo, tmp, write } from "../helpers.mjs";

const { loadPlan } = await lib("plan.mjs");
const { startCard, verifyCard } = await lib("task.mjs");
const { taskRunner } = await lib("run.mjs");
const CHECK = join(REPO, "kit", "tools-saf", "bin", "discovery.mjs");
const ID = "T-M1-01";
const CARD = "docs/plan/tasks/M1/T-M1-01.md";
const OUT = "docs/discovery/export.json";
const LEGACY = "docs/notes.md";
const EVIDENCE = `docs/plan/evidence/${ID}.json`;
after(cleanup);

// Fictional observations for a possible paid export.
const result = (lang = "en") => ({
  segment: lang === "th" ? "ผู้ประสานงานร้านซ่อมจักรยาน" : "Bicycle repair coordinators",
  pain: "Weekly handoffs need manually copied lists.",
  currentAlternative: "Shared spreadsheet",
  uncertainty: "Budget approval is untested.",
  contradictions: "No contradiction observed in the pilot.",
  smallestSlice: "One preset CSV export",
  nonGoals: "Scheduled exports and custom columns",
  experiment: { test: "Manually deliver a CSV on request", metric: "People who request another export", threshold: 2, timebox: "7 days", stopRule: "Stop if the repair schedule is disrupted", paid: true, observed: 2, stopTriggered: false },
  use: { status: "observed", note: "Two coordinators requested another CSV.", source: "Anonymous request tally, week 1" },
  payment: { status: "unknown", note: "No paid offer was made." },
  decision: "iterate",
  reason: "Coordinators came back and payment is still unknown.",
  nextStep: lang === "th" ? "ทดสอบข้อเสนอทดลองใช้แบบชำระเงิน" : "Offer a paid pilot",
});

const source = ({ kind = "discovery", path = OUT, output = [OUT], touch = output, outcome, criteria } = {}) =>
  card({ id: ID, touch, criteria })
    .replace("size: M", `size: M\nkind: ${kind}\noutput: ${JSON.stringify(output)}${path === null ? "" : `\ndecision_output: ${path}`}`)
    + (outcome ? `\n## Outcome\n\n${outcome}\n` : "");

async function project({ lang = "en", document, notesScript = 'process.stdout.write("ran criterion\\n");', ...options } = {}) {
  const p = await planRepo({
    config: { people: { docLanguage: lang } },
    cards: [{ id: ID }],
    files: {
      [CARD]: source(options),
      "note.mjs": notesScript,
      ...(document === undefined ? {} : { [OUT]: document }),
    },
  });
  return {
    ...p,
    check: () => spawnSync(process.execPath, [CHECK, ID], { cwd: p.root, encoding: "utf8" }),
    issues: () => loadPlan(p.root, p.config).issues,
    begin: () => startCard(fakeCtx(p.root, p.config), ID),
    verify: () => verifyCard(fakeCtx(p.root, p.config, { run: taskRunner(p.root) }), ID),
  };
}

test("DISC-AC-01 the local checker shows repeat use and unknown payment in both languages", async () => {
  for (const lang of ["en", "th"]) {
    const document = result(lang);
    const p = await project({ lang, document });
    for (const decision of ["iterate", "build"]) {
      write(p.root, OUT, { ...document, decision });
      commitAll(p.root, decision);
      const run = p.check();
      if (decision === "iterate") {
        assert.equal(run.status, 0, run.stderr);
        for (const value of [document.segment, document.use.source, document.nextStep, "observed", "unknown", "iterate"]) {
          assert.ok(run.stdout.includes(value), run.stdout);
        }
        assert.match(run.stdout, lang === "en" ? /Payment/ : /การชำระเงิน/);
      } else {
        assert.notEqual(run.status, 0);
        assert.match(run.stderr, /payment/);
        assert.doesNotMatch(run.stderr, /Anonymous request tally/);
      }
      assert.equal(git(p.root, "status", "--porcelain"), "");
    }
  }
});

test("DISC-AC-02 verification runs the criterion and records decision field errors", async () => {
  const cases = {
    currentAlternative: (d) => delete d.currentAlternative,
    "use.source": (d) => { d.use.source = "Interview {{reference}}"; },
    "experiment.timebox": (d) => delete d.experiment.timebox,
    "experiment.observed": (d) => { d.experiment.observed = -1; },
    Outcome: () => {},
  };
  for (const [field, mutate] of Object.entries(cases)) {
    const p = await project({ outcome: field === "Outcome" ? "build: contradicts iterate" : "iterate: one more test", criteria: ["node note.mjs"] });
    p.begin();
    const document = result();
    mutate(document);
    write(p.root, OUT, document);
    const evidence = await p.verify();
    assert.equal(evidence.verified.commands[0].exit, 0);
    assert.equal(evidence.status, "failed", field);
    assert.ok(evidence.verified.output.some((error) => error.field === field), JSON.stringify(evidence.verified.output));
  }
});

test("DISC-AC-03 conclusions follow the recorded signals and bind unchanged bytes on verify", async () => {
  const p = await project();
  for (const [decision, paid, observed, stopTriggered, payment, ok] of [
    ["build", true, 2, false, "observed", true],
    ["build", false, 2, false, "unknown", true],
    ["build", false, 1, false, "unknown", false],
    ["build", false, null, false, "unknown", false],
    ["build", false, 2, true, "unknown", false],
    ["build", true, 2, false, "reported", false],
    ["iterate", true, null, false, "unknown", true],
    ["iterate", true, 2, true, "observed", false],
    ["stop", true, null, false, "unknown", true],
    ["stop", true, 2, true, "observed", true],
  ]) {
    const document = result();
    Object.assign(document.experiment, { paid, observed, stopTriggered });
    document.decision = decision;
    if (payment !== "unknown") document.payment = { status: payment, note: "One pilot commitment", source: "Anonymous pilot ledger" };
    write(p.root, OUT, document);
    const run = p.check();
    assert.equal(run.status === 0, ok, JSON.stringify({ decision, paid, observed, stopTriggered, payment, stderr: run.stderr }));
  }
  const unchanged = await project({ document: { ...result(), decision: "stop" }, outcome: "do not build: revisit with paying customers" });
  unchanged.begin();
  const evidence = await unchanged.verify();
  assert.equal(evidence.status, "done");
  assert.deepEqual(evidence.verified.decision, {
    path: OUT, sha256: createHash("sha256").update(readFileSync(join(unchanged.root, OUT))).digest("hex"),
  });
  assert.deepEqual(JSON.parse(readFileSync(join(unchanged.root, EVIDENCE), "utf8")).verified.decision, evidence.verified.decision);
});

test("DISC-AC-04 plan rejects invalid declarations and allows a result to be missing before start", async () => {
  const p = await project();
  assert.deepEqual(p.issues(), []);
  for (const attrs of [
    { kind: "build" }, { path: "" }, { path: "docs/discovery/*.json" },
    { path: "docs/discovery/../discovery/export.json" }, { path: "docs/elsewhere.json" },
    { path: "docs/discovery/file.json:stream.json" }, { output: [LEGACY] }, { touch: ["docs/**"] },
  ]) {
    write(p.root, CARD, source(attrs));
    assert.ok(p.issues().some((issue) => issue.includes("decision_output")), JSON.stringify(attrs));
  }
  write(p.root, CARD, source());
  p.begin();
  const evidence = await p.verify();
  assert.equal(evidence.status, "failed");
  assert.equal(evidence.verified.output[0].field, "decision_output");
});

test("DISC-AC-04 file and parent symlinks are rejected without showing target contents", async (t) => {
  const p = await project();
  const outside = tmp("saf-discovery-outside-");
  write(outside, "export.json", "private marker");
  mkdirSync(join(p.root, "docs", "discovery"));
  try {
    symlinkSync(join(outside, "export.json"), join(p.root, OUT), "file");
  } catch (error) {
    if (process.platform === "win32" && ["EPERM", "EACCES"].includes(error.code)) return t.skip("File symlinks are unavailable on this Windows host");
    throw error;
  }
  const assertLinked = () => {
    assert.throws(() => p.begin(), /decision_output.*link/i);
    const run = p.check();
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /link/i);
    assert.doesNotMatch(run.stdout + run.stderr, /private marker/);
  };
  assertLinked();
  rmSync(join(p.root, "docs", "discovery"), { recursive: true });
  symlinkSync(outside, join(p.root, "docs", "discovery"), process.platform === "win32" ? "junction" : "dir");
  assertLinked();
});

test("DISC-AC-04 discovery without decision_output uses the ordinary output check", async () => {
  const p = await project({ path: null, output: [LEGACY], outcome: "Interviews listed several problems" });
  p.begin();
  write(p.root, LEGACY, "A nonempty legacy note");
  const evidence = await p.verify();
  assert.equal(evidence.status, "done");
  assert.equal(evidence.verified.decision, undefined);
});

test("DISC-AC-04 verify checks a linked output created by a criterion and still checks ordinary outputs", async () => {
  const outside = tmp("saf-criterion-outside-");
  write(outside, "export.json", "private marker");
  const script = `
import { symlinkSync } from "node:fs";
symlinkSync(${JSON.stringify(outside)}, "docs/discovery", ${JSON.stringify(process.platform === "win32" ? "junction" : "dir")});
`;
  const p = await project({ notesScript: script, output: [OUT, LEGACY], criteria: ["node note.mjs"] });
  p.begin();
  const evidence = await p.verify();
  assert.equal(evidence.verified.commands[0].exit, 0);
  assert.equal(evidence.status, "failed");
  assert.deepEqual(evidence.verified.output, [
    { file: LEGACY, problem: "missing" },
    { file: OUT, field: "decision_output", problem: "link" },
  ]);
  assert.doesNotMatch(JSON.stringify(evidence), /private marker/);
});

test("DISC-AC-04 verification refuses ordinary siblings behind a linked discovery directory", async () => {
  const sibling = "docs/discovery/notes.md";
  const outside = tmp("saf-discovery-sibling-");
  write(outside, "export.json", result());
  write(outside, "notes.md", "private sibling");
  const script = `
import { symlinkSync } from "node:fs";
symlinkSync(${JSON.stringify(outside)}, "docs/discovery", ${JSON.stringify(process.platform === "win32" ? "junction" : "dir")});
`;
  const p = await project({ notesScript: script, output: [OUT, sibling], criteria: ["node note.mjs"] });
  p.begin();
  const evidence = await p.verify();
  assert.equal(evidence.verified.commands[0].exit, 0);
  assert.equal(evidence.status, "failed");
  assert.ok(evidence.verified.output.some((error) => error.file === sibling && error.problem === "link"));
  assert.doesNotMatch(JSON.stringify(evidence), /private sibling/);
});

test("DISC-AC-04 verification refuses output declarations changed by its commands", async () => {
  const criteria = ["node note.mjs"];
  for (const [before, after, field] of [
    [{ path: null, output: [LEGACY] }, { output: [OUT, LEGACY] }, "decision_output"],
    [{ output: [OUT, LEGACY] }, { output: [OUT, "docs/new.md"], touch: [OUT, LEGACY, "docs/new.md"] }, "output"],
    [{ path: null, output: [LEGACY] }, { path: null, output: ["docs/new.md"], touch: [LEGACY, "docs/new.md"] }, "output"],
  ]) {
    const notesScript = `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(CARD)}, ${JSON.stringify(source({ ...after, criteria }))});
`;
    const p = await project({ ...before, criteria, notesScript, ...(before.path === null ? {} : { document: result() }) });
    p.begin();
    write(p.root, LEGACY, "Nonempty existing output");
    const evidence = await p.verify();
    assert.equal(evidence.verified.commands[0].exit, 0);
    assert.equal(evidence.status, "failed", field);
    assert.ok(evidence.verified.output.some((error) => error.field === field && error.problem === "changed"));
    assert.equal(evidence.verified.decision, undefined);
  }
});

for (const sourceText of ["Interview <…>", "บันทึก <แหล่งข้อมูล>"]) {
  test(`DISC-AC-02 refuses embedded payment source placeholder ${sourceText}`, async () => {
    const document = result();
    document.payment = { status: "observed", note: "Binding paid pilot", source: sourceText };
    document.decision = "build";
    const p = await project({ document });
    const run = p.check();
    assert.notEqual(run.status, 0, run.stdout);
    assert.match(run.stderr, /payment\.source/);
    assert.ok(!run.stderr.includes(sourceText));
  });
}

test("DISC-AC-02 accepts ordinary less-than and greater-than comparisons in evidence", async () => {
  const document = result();
  document.experiment.metric = "People who saw latency < 5 and retries > 2";
  document.payment = { status: "observed", note: "Binding paid pilot", source: "Pilot summary with p95 < 30 ms" };
  document.decision = "build";
  const p = await project({ document });
  const run = p.check();
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /latency < 5 and retries > 2/);
  assert.match(run.stdout, /p95 < 30 ms/);
});
