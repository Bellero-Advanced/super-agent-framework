import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** Gates that need time after a release (docs/specs/time-gates.md, TGATE-AC-01 … 07). A fake clock, a fake `gh`, a real temporary tag: nothing sleeps and no test reads the real date. */
const tg = await lib("timegates.mjs");
const task = await lib("task.mjs");
const { loadPlan, sessionContext, renderState } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
const ap = await lib("approvals.mjs");
const { listRepoFiles } = await lib("git.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const RELEASE_AT = "2026-12-01T10:00:00+00:00"; // day 0
const day = (n, hh = "09") => `2026-12-${String(1 + n).padStart(2, "0")}T${hh}:00:00Z`; // day n after the release (Z, 09:00 unless said)
const clock = (iso) => () => new Date(iso);

const MILESTONE = (gates, { status = "active" } = {}) => `---\nid: M1\ntitle: milestone M1\nstatus: ${status}\nbrief: docs/plan/briefs/M1.md\ncards:\n  - T-M1-01\ngates:\n${gates}---\n\n# M1\n\n## Goal\n\ntest\n`;
const CLEAN = `  - id: tests\n    text: unit tests\n    run:\n      - "echo TESTS"\n  - id: clean\n    text: seven clean days\n    after: release\n    days: 3\n    run:\n      - "echo CLEANRUN"\n`;
const WATCH = (extra = {}) => ({ milestone: "M1", release: { version: "0.1.0", tag: "v0.1.0", at: RELEASE_AT }, gates: {}, postShip: [], ...extra });
const results = (days, pass = true) => days.map((n) => ({ at: day(n), pass, commands: [] }));
const LOG = "# Releases\n\n- v0.1.0 · 2026-12-01 · M1 · gate abcdef1 · from v0.0.0 · bump minor (Added)\n";

async function project({ gates = CLEAN, cardText, files = {}, config = {} } = {}) {
  const made = await planRepo({ config, cards: [{ id: "T-M1-01" }], files: { "docs/plan/milestones/M1.md": MILESTONE(gates), ...(cardText ? { "docs/plan/tasks/M1/T-M1-01.md": cardText } : {}), ...files } });
  commitAll(made.root, "plan files");
  return made;
}
/** The temporary release: the log line and an annotated tag dated day 0. */
function release(root) {
  write(root, "docs/plan/releases.md", LOG);
  commitAll(root, "release");
  execFileSync("git", ["tag", "-a", "v0.1.0", "-m", "release"], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: RELEASE_AT } });
}
const putWatch = (root, data) => write(root, `docs/plan/evidence/M1.watch.json`, data);
const plan = (root, config) => loadPlan(root, config);
const state = (root, config, id = "clean") => plan(root, config).milestones[0].gates.find((g) => g.id === id).state;
const cardWith = (lines) => `${card({ id: "T-M1-01", criteria: [] }).replace(/## Done when\n\n[\s\S]*$/, "")}## Done when\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`;
const doneCard = async (ctx) => {
  task.startCard(ctx, "T-M1-01");
  return task.verifyCard(ctx, "T-M1-01");
};

// ── TGATE-AC-01 rule 1: a time gate is pending at task:verify <M> and never fails the run ──────────────────

test("TGATE-AC-01 task:verify <M> skips the time gate (pending: after release, its commands do not run) and passes when the other gate passes", async () => {
  const { root, config } = await project();
  const ctx = fakeCtx(root, config);
  await doneCard(ctx);
  ctx.ran.length = 0;
  const r = await task.verifyMilestone(ctx, "M1");
  assert.equal(r.pass, true);
  assert.deepEqual(r.evidence.verified.gates.map((g) => [g.id, g.pass, g.pending ?? null]), [["tests", true, null], ["clean", null, "after release"]]);
  assert.deepEqual(ctx.ran, ["echo TESTS"], "only the ordinary gate ran");
  assert.match(renderState(plan(root, config)), /\| clean \| seven clean days \| pending: after release \(0 of 3 clean days in a row\) \|/);
});

test("TGATE-AC-01 a failing ordinary gate still fails the run, and the pending gate does not hide it", async () => {
  const { root, config } = await project({ gates: CLEAN.replace("echo TESTS", "echo FAIL") });
  const ctx = fakeCtx(root, config);
  await doneCard(ctx);
  const r = await task.verifyMilestone(ctx, "M1");
  assert.equal(r.pass, false);
  assert.deepEqual(r.evidence.verified.gates.map((g) => g.pass), [false, null]);
});

test("TGATE-AC-01 the gate fields are checked: after must be release, days a whole number, expect a workflow file and hours, outcome alone, nothing without a way to pass", async () => {
  const bad = async (gate, why) => {
    const { root, config } = await project({ gates: `  - id: g\n    text: t\n${gate}` });
    const issues = plan(root, config).issues.filter((i) => i.includes('gate "g"'));
    assert.equal(issues.length, 1, `${gate} → ${issues.join(" | ")}`);
    assert.match(issues[0], why);
  };
  await bad("    after: later\n    days: 2\n", /after must be release/);
  await bad("    days: 2\n", /sets days but not after: release/);
  await bad("    after: release\n    days: 0\n", /days must be a whole number from 1 to/);
  await bad("    after: release\n    days: 2.5\n", /days must be a whole number/);
  await bad("    after: release\n    expect: { workflow: ../x.yml, everyHours: 24 }\n", /expect\.workflow must be a workflow file name/);
  await bad("    after: release\n    expect: { workflow: n.yml, everyHours: 0 }\n", /expect\.everyHours must be a whole number/);
  await bad("    after: release\n    expect: { workflow: n.yml, everyHours: 24, extra: 1 }\n", /unknown key: extra/);
  await bad("    after: release\n    outcome: true\n    days: 2\n", /outcome and days, expect or run/);
  await bad("    after: release\n    outcome: maybe\n", /outcome must be true or false/);
  await bad("    after: release\n", /no days, expect, outcome or run/);
  await bad("    after: release\n    slice: 1\n    days: 1\n", /after and slice/);
  const ok = await project({ gates: `  - id: g\n    text: t\n    after: release\n    run:\n      - "echo x"\n    expect:\n      workflow: nightly.yml\n      everyHours: 24\n` });
  assert.deepEqual(plan(ok.root, ok.config).issues, []);
  const gate = plan(ok.root, ok.config).milestones[0].gates[0];
  assert.deepEqual([gate.after, gate.days, gate.expect], ["release", 1, { workflow: "nightly.yml", everyHours: 24 }], "a run or an expect without days counts one day");
});

// ── TGATE-AC-02 rule 2: consecutive clean calendar days after the release tag ─────────────────────────────

test("TGATE-AC-02 pass on days 1, 2, fail on 3, pass on 4, 5, 6: not passed after day 5, passed after day 6", async () => {
  const { root, config } = await project();
  const all = [...results([1, 2]), ...results([3], false), ...results([4, 5, 6])];
  putWatch(root, WATCH({ gates: { clean: all.slice(0, 5) } }));
  assert.deepEqual(state(root, config), { kind: "days", passed: false, count: 2, best: 2, need: 3 }, "after day 5 the count is 2");
  putWatch(root, WATCH({ gates: { clean: all } }));
  assert.deepEqual(state(root, config), { kind: "days", passed: true, count: 3, best: 3, need: 3 }, "after day 6 the count is 3");
  assert.match(renderState(plan(root, config)), /\| clean \| seven clean days \| ✓ 3 clean days in a row \(needed 3\) \|/);
});

test("TGATE-AC-02 the plan mirror lists a pending time gate open with no 'manual check' note, and a passed one ticked", async () => {
  const { renderMirror } = await lib("plan.mjs");
  const { root, config } = await project();
  const open = renderMirror(plan(root, config));
  assert.match(open, /- \[ \] clean seven clean days\n/);
  putWatch(root, WATCH({ gates: { clean: results([1, 2, 3]) } }));
  assert.match(renderMirror(plan(root, config)), /- \[x\] clean seven clean days\n/);
});

test("TGATE-AC-02 a missing day restarts the count, the release day itself is not counted, a later result of the same day replaces the earlier one", async () => {
  const { root, config } = await project();
  putWatch(root, WATCH({ gates: { clean: [{ at: "2026-12-01T18:00:00Z", pass: true }, ...results([1, 2]), ...results([4])] } }));
  assert.equal(state(root, config).count, 1, "days 1, 2, (3 missing), 4: the last run is 1 day");
  putWatch(root, WATCH({ gates: { clean: [...results([1, 2]), { at: "2026-12-04T09:00:00Z", pass: true }, { at: "2026-12-04T15:00:00Z", pass: false }] } }));
  assert.equal(state(root, config).count, 0, "the later result of day 3 (a failure) replaces the earlier pass");
  putWatch(root, WATCH({ gates: { clean: [{ at: "2026-12-01T18:00:00Z", pass: true }, ...results([1])] } }));
  assert.equal(state(root, config).count, 1, "a pass on the release day is not a clean day");
});

test("TGATE-AC-02 days are calendar days in people.timeZone and are recounted from the stored timestamps when the time zone changes", async () => {
  // 20:00 UTC on Dec 2, 3 and 4 is 03:00 on Dec 3, 4, 5 in Bangkok; the release (10:00 UTC Dec 1) is Dec 1 in both zones
  const stored = ["2026-12-02T20:00:00Z", "2026-12-03T20:00:00Z", "2026-12-04T20:00:00Z"].map((at) => ({ at, pass: true }));
  const utc = await project();
  putWatch(utc.root, WATCH({ gates: { clean: stored } }));
  assert.equal(state(utc.root, utc.config).passed, true, "UTC: Dec 2, 3, 4");
  const sameDay = [{ at: "2026-12-02T01:00:00Z", pass: true }, { at: "2026-12-02T20:00:00Z", pass: false }, { at: "2026-12-03T09:00:00Z", pass: true }, { at: "2026-12-04T09:00:00Z", pass: true }];
  putWatch(utc.root, WATCH({ gates: { clean: sameDay } }));
  assert.equal(state(utc.root, utc.config).passed, false, "UTC: the failure at 20:00 replaces the pass at 01:00 of Dec 2");
  const bkk = await project({ config: { people: { timeZone: "Asia/Bangkok" } } });
  putWatch(bkk.root, WATCH({ gates: { clean: sameDay } }));
  assert.equal(state(bkk.root, bkk.config).passed, true, "Bangkok: 01:00Z is 08:00 of Dec 2 and 20:00Z is 03:00 of Dec 3 — three different days, all passing or later replaced");
});

test("TGATE-AC-02 a watch file that cannot be read is a plan issue naming it, never card evidence", async () => {
  const { root, config } = await project();
  write(root, "docs/plan/evidence/M1.watch.json", "{ not json");
  assert.deepEqual(plan(root, config).issues, ["docs/plan/evidence/M1.watch.json: JSON is not readable"]);
  putWatch(root, WATCH({ gates: { clean: [{ at: "2026-12-02", pass: true }] } }));
  assert.match(plan(root, config).issues.join("\n"), /M1\.watch\.json: gate "clean": every result needs at \(a time with Z or an offset\)/);
  putWatch(root, { ...WATCH(), milestone: "M9" });
  assert.match(plan(root, config).issues.join("\n"), /M1\.watch\.json: not a watch file of M1/);
  putWatch(root, WATCH());
  assert.deepEqual(plan(root, config).issues, [], "a good watch file adds no issue and no evidence for a card called M1.watch");
});

test("TGATE-AC-02 dates are read strictly: a date only, a time without an offset and a day that does not exist are refused", () => {
  assert.equal(tg.parseInstant("2026-12-01"), null);
  assert.equal(tg.parseInstant("2026-12-01T10:00:00"), null);
  assert.equal(tg.parseInstant("2026-02-30T10:00:00Z"), null);
  assert.equal(tg.parseInstant("2026-12-01T24:00:00Z"), null);
  assert.equal(tg.parseInstant("2026-12-01T10:00:00+25:00"), null);
  assert.equal(tg.parseInstant("2026-12-01T10:00:00+07:00"), Date.parse("2026-12-01T03:00:00Z"));
  assert.equal(tg.dayNumber("2026-12-32"), null);
  assert.equal(tg.dayNumber("2026-12-02") - tg.dayNumber("2026-12-01"), 1);
  assert.throws(() => tg.dayOf(0, "Nowhere/City"), /people\.timeZone "Nowhere\/City" is not a time zone/);
});

// ── TGATE-AC-03 rule 3: a scheduled run that did not happen ─────────────────────────────────────────────────

const EXPECT = `  - id: nightly\n    text: the nightly job runs\n    after: release\n    days: 2\n    expect:\n      workflow: nightly.yml\n      everyHours: 24\n`;
const fakeGh = (answer) => {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    return typeof answer === "function" ? answer(args) : answer;
  };
  return { gh, calls };
};
const runs = (...iso) => ({ code: 0, out: JSON.stringify(iso.map((createdAt) => ({ createdAt }))), err: "" });
const NOW = "2026-12-03T12:00:00Z"; // day 2

function assertScheduledRelease({ at, ...identity }) {
  assert.deepEqual(identity, { version: "0.1.0", tag: "v0.1.0" });
  assert.match(at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/);
  assert.equal(tg.parseInstant(at), Date.parse(RELEASE_AT), "the release timestamp records the exact tag instant");
}

test("TGATE-AC-03 saved release accepts either Git UTC spelling for the same instant", () => {
  for (const at of [RELEASE_AT, "2026-12-01T10:00:00Z"]) {
    assertScheduledRelease({ version: "0.1.0", tag: "v0.1.0", at });
  }
});

test("TGATE-AC-03 saved release rejects malformed Git timestamps", () => {
  for (const at of [
    "2026-12-01 10:00:00Z",
    "2026-12-01T10:00:00",
    "2026-11-31T10:00:00Z",
    "2026-12-01T10:00:00.000Z",
  ]) {
    assert.throws(() => assertScheduledRelease({ version: "0.1.0", tag: "v0.1.0", at }), assert.AssertionError, at);
  }
});

test("TGATE-AC-03 saved release rejects a different instant", () => {
  const release = { version: "0.1.0", tag: "v0.1.0", at: "2026-12-01T10:00:01Z" };
  assert.throws(() => assertScheduledRelease(release), assert.AssertionError);
});

test("TGATE-AC-03 the newest run is 30 hours old: the day fails with 'no scheduled run since', the gh workflow run line, and nothing is dispatched", async () => {
  const { root, config } = await project({ gates: EXPECT });
  release(root);
  const { gh, calls } = fakeGh(runs("2026-12-02T06:00:00Z")); // 30 h before NOW
  const ctx = fakeCtx(root, config, { now: clock(NOW), gh });
  const r = await tg.watchMilestone(ctx, "M1");
  assert.equal(r.exit, 1);
  const text = r.lines.join("\n");
  assert.match(text, /✗ nightly: no scheduled run since 2026-12-02 06:00 \(UTC\)/);
  assert.match(text, /start it by hand \(SAF never does\): gh workflow run nightly\.yml/);
  assert.deepEqual(calls, [["run", "list", "--workflow", "nightly.yml", "--limit", "1", "--json", "createdAt"]], "one read-only list call; no workflow dispatch");
  assert.equal(calls.some((a) => a[0] === "workflow"), false);
  const saved = JSON.parse(readFileSync(join(root, "docs/plan/evidence/M1.watch.json"), "utf8"));
  assert.deepEqual(saved.gates.nightly.map((x) => [x.at, x.pass, x.schedule.newest]), [[NOW.replace("Z", ".000Z"), false, "2026-12-02T06:00:00Z"]]);
  assertScheduledRelease(saved.release);
});

test("TGATE-AC-03 a run inside everyHours plus TIME_GATE.graceHours passes the day; no run at all fails it from the release time", async () => {
  const { root, config } = await project({ gates: EXPECT });
  release(root);
  const fresh = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh(runs("2026-12-02T12:00:00Z")).gh }), "M1"); // 24 h before NOW: inside 24 + grace
  assert.equal(fresh.exit, 0, fresh.errors.join("\n"));
  assert.match(fresh.lines.join("\n"), /✓ nightly: newest run of nightly\.yml started 2026-12-02 12:00/);
  assert.match(fresh.lines.join("\n"), /1 of 2 clean days in a row/);
  const justOver = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh(runs(new Date(Date.parse(NOW) - (24 + tg.TIME_GATE.graceHours) * 3_600_000 - 1000).toISOString())).gh }), "M1");
  assert.equal(justOver.exit, 1, "one second over the limit fails");
  const none = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh({ code: 0, out: "[]", err: "" }).gh }), "M1");
  assert.match(none.lines.join("\n"), /no scheduled run since 2026-12-01 10:00 \(UTC\)/);
});

test("TGATE-AC-03 without gh, or with an answer that cannot be read, the day is not counted and the line says why", async () => {
  const { root, config } = await project({ gates: EXPECT });
  release(root);
  const missing = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh({ missing: true }).gh }), "M1");
  assert.equal(missing.exit, 1);
  assert.match(missing.errors.join("\n"), /gh is not installed or not on the PATH — the scheduled runs of nightly\.yml were not checked, the day is not counted/);
  assert.match(missing.lines.join("\n"), /✗ nightly: 2026-12-03 is not counted/);
  assert.equal(state(root, config, "nightly").count, 0);
  const failed = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh({ code: 4, out: "", err: "auth required\nsecond line" }).gh }), "M1");
  assert.match(failed.errors.join("\n"), /gh could not list the runs of nightly\.yml \(auth required\) — the day is not counted/);
  for (const out of ["not json", '{"a":1}', '[{"createdAt":"2026-12-02"}]', "[1]"]) {
    const bad = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), gh: fakeGh({ code: 0, out, err: "" }).gh }), "M1");
    assert.match(bad.errors.join("\n"), /gh answered for nightly\.yml with text that is not a list of runs with a createdAt time/, out);
    assert.equal(bad.exit, 1);
  }
});

test("TGATE-AC-03 task:watch runs the commands once a day: a second run on the same day replaces the day, the release day runs nothing, a refused file stops everything", async () => {
  const { root, config } = await project();
  release(root);
  const first = fakeCtx(root, config, { now: clock("2026-12-01T20:00:00Z") });
  const r0 = await tg.watchMilestone(first, "M1");
  assert.equal(r0.exit, 0);
  assert.match(r0.lines.join("\n"), /clean: 2026-12-01 is the release day — days count from the day after, nothing was run for this gate/);
  assert.deepEqual(first.ran, [], "nothing ran on the release day");
  const a = fakeCtx(root, config, { now: clock("2026-12-02T08:00:00Z"), run: async (cmd) => ({ cmd, exit: 1, ms: 1, tail: [] }) });
  assert.equal((await tg.watchMilestone(a, "M1")).exit, 1, "a failing command fails the day");
  const b = fakeCtx(root, config, { now: clock("2026-12-02T18:00:00Z") });
  const r2 = await tg.watchMilestone(b, "M1");
  assert.equal(r2.exit, 0);
  assert.match(r2.lines.join("\n"), /✓ clean: 2026-12-02 passed — 1 of 3 clean days in a row/);
  const saved = JSON.parse(readFileSync(join(root, "docs/plan/evidence/M1.watch.json"), "utf8"));
  assert.deepEqual(saved.gates.clean.map((x) => [x.at, x.pass]), [["2026-12-02T18:00:00.000Z", true]], "one result for the day: the later run replaced the earlier");
  write(root, "docs/plan/evidence/M1.watch.json", "{");
  const refused = await tg.watchMilestone(fakeCtx(root, config, { now: clock("2026-12-03T08:00:00Z") }), "M1");
  assert.equal(refused.exit, 1);
  assert.match(refused.errors.join("\n"), /the plan has problems — fix them first:\n  ✗ docs\/plan\/evidence\/M1\.watch\.json: JSON is not readable/);
});

test("TGATE-AC-03 no release tag yet: task:watch says the milestone is not released and runs nothing; a log line without its tag is not a release", async () => {
  const { root, config } = await project();
  const ctx = fakeCtx(root, config, { now: clock(NOW) });
  const r = await tg.watchMilestone(ctx, "M1");
  assert.equal(r.exit, 1);
  assert.match(r.errors.join("\n"), /M1 is not released: docs\/plan\/releases\.md has no entry for it whose tag exists in this repository — nothing was run/);
  write(root, "docs/plan/releases.md", LOG);
  commitAll(root, "log only");
  assert.equal((await tg.watchMilestone(ctx, "M1")).exit, 1, "the log line alone, without the tag");
  assert.deepEqual(ctx.ran, []);
  assert.equal(existsSync(join(root, "docs/plan/evidence/M1.watch.json")), false);
  assert.match((await tg.watchMilestone(ctx, "M2")).errors.join("\n"), /no milestone M2/);
});

test("TGATE-AC-03 task:watch takes one milestone id and no option: anything else exits 2 and runs nothing", async () => {
  const { root } = await project();
  release(root);
  for (const args of [[], ["M1", "M2"], ["--verbose", "M1"], ["m1"], ["M1", "extra"]]) {
    const r = cli(root, "task", "watch", ...args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /usage: .*task:watch|usage: .*task watch|\<M\>/);
  }
  assert.equal(existsSync(join(root, "docs/plan/evidence/M1.watch.json")), false);
});

// ── TGATE-AC-04 rule 4: the outcome answer ──────────────────────────────────────────────────────────────────

const OUTCOME = `  - id: owner-outcome\n    text: did the outcome move\n    after: release\n    outcome: true\n`;

test("TGATE-AC-04 task:approve M1 --outcome moved --said passes the gate and task:report shows the answer and the words", async () => {
  const { root, config } = await project({ gates: OUTCOME });
  assert.deepEqual(state(root, config, "owner-outcome"), { kind: "outcome", passed: false, pick: null });
  assert.match(renderState(plan(root, config)), /\| owner-outcome \| did the outcome move \| pending: after release \(waiting for the owner's answer\) \|/);
  const out = cli(root, "task", "approve", "M1", "--outcome", "moved", "--said", "ยอดขึ้น");
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /approval #1: outcome moved/);
  assert.deepEqual(state(root, config, "owner-outcome"), { kind: "outcome", passed: true, pick: "moved" });
  const p = plan(root, config);
  const report = renderReport({ plan: p, files: listRepoFiles(root), read: (rel) => readFileSync(join(root, rel), "utf8") }, "M1");
  assert.match(report, /## After release/);
  assert.match(report, /\| owner-outcome \| the owner's answer on the outcome \| ✓ answered: moved \|/);
  assert.match(report, /- Outcome: moved on 20\d\d-\d\d-\d\d — "ยอดขึ้น"/);
});

test("TGATE-AC-04 an answer is one of moved, not-moved, unclear; it needs the owner's words and a milestone with an outcome gate; --pick does not go with it", async () => {
  const { root, config } = await project({ gates: OUTCOME });
  const ctx = fakeCtx(root, config);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { outcome: "maybe" }, said: "x" }), /--outcome is one of moved, not-moved, unclear, not "maybe"/);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { outcome: "moved" } }), /--said is required/);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { outcome: "moved" }, said: "x", pick: "p" }), /--pick goes with --files or --slice/);
  assert.throws(() => ap.recordApproval(ctx, "T-M1-01", { kinds: { outcome: "moved" }, said: "x" }), /--outcome is recorded on a milestone, "T-M1-01" is a card/);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { outcome: "moved", budget: "continue" }, said: "x" }), /give one kind/);
  const plain = await project();
  assert.throws(() => ap.recordApproval(fakeCtx(plain.root, plain.config), "M1", { kinds: { outcome: "moved" }, said: "x" }), /milestone M1 has no gate with outcome: true/);
  assert.equal(cli(root, "task", "approve", "M1", "--outcome", "moved", "--outcome", "unclear", "--said", "x").status, 2, "a repeated flag is refused");
  assert.equal(existsSync(join(root, "docs/plan/evidence/approvals/M1.json")), false, "nothing was written by a refused call");
  ap.recordApproval(ctx, "M1", { kinds: { outcome: "unclear" }, said: "cannot tell yet" });
  ap.recordApproval(ctx, "M1", { kinds: { outcome: "not-moved" }, said: "no change" });
  assert.equal(state(root, config, "owner-outcome").pick, "not-moved", "the newest answer counts");
  write(root, "docs/plan/evidence/approvals/M1.json", { target: "M1", records: [{ n: 1, at: "2026-12-05T10:00:00.000Z", kind: "outcome", said: "x", pick: "sideways", head: "abc" }] });
  assert.match(plan(root, config).issues.join("\n"), /approvals\/M1\.json: not a list of approval records/);
});

test("TGATE-AC-04 task:watch prints the outcome signal of the brief and the command that records the answer", async () => {
  const { root, config } = await project({ gates: OUTCOME });
  release(root);
  const r = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW) }), "M1");
  assert.equal(r.exit, 0);
  assert.match(r.lines.join("\n"), /owner-outcome: outcome signal of the brief: x/);
  assert.match(r.lines.join("\n"), /owner-outcome: ask the owner whether the outcome moved, then record the answer: .*task.* approve M1 --outcome moved\|not-moved\|unclear --said "<owner words>"/);
  ap.recordApproval(fakeCtx(root, config), "M1", { kinds: { outcome: "moved" }, said: "ok" });
  assert.match((await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW) }), "M1")).lines.join("\n"), /✓ owner-outcome: the owner answered moved/);
});

// ── TGATE-AC-05 rule 5: an item that proves itself after the release ─────────────────────────────────────────

const SHOT = `node -e "require('fs').appendFileSync('shot-live.txt','x')"`; // appends: a second run would make the file longer
const POST = `  - id: post-ship\n    text: what only live data proves\n    after: release\n`;

test("TGATE-AC-05 task:verify <id> passes the card with afterRelease recorded and the item not run; task:watch runs it after the tag and records it under post-ship", async () => {
  const { root, config } = await project({ gates: `${POST}`, cardText: cardWith(["`echo OK`", `\`${SHOT}\` — after release: owner`]) });
  assert.deepEqual(plan(root, config).issues, []);
  const card1 = plan(root, config).cards.get("T-M1-01");
  assert.deepEqual([card1.criteria, card1.afterRelease], [["echo OK"], [{ cmd: SHOT, who: "owner" }]]);
  const started = cli(root, "task", "start", "T-M1-01");
  assert.equal(started.status, 0, started.stderr);
  const verified = cli(root, "task", "verify", "T-M1-01");
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
  assert.match(verified.stderr, /after release \(owner\) — not run now/);
  assert.equal(existsSync(join(root, "shot-live.txt")), false, "the item did not run at verify");
  const ev = JSON.parse(readFileSync(join(root, "docs/plan/evidence/T-M1-01.json"), "utf8"));
  assert.deepEqual([ev.status, ev.verified.commands.map((c) => c.cmd), ev.verified.afterRelease], ["done", ["echo OK"], [{ cmd: SHOT, who: "owner" }]]);
  assert.deepEqual(state(root, config, "post-ship"), { kind: "postShip", passed: false, done: 0, total: 1 });
  commitAll(root, "card done");
  release(root);
  const watched = cli(root, "task", "watch", "M1");
  assert.equal(watched.status, 0, watched.stdout + watched.stderr);
  assert.match(watched.stdout, /▶ node -e .* \(T-M1-01, after release: owner\)/);
  assert.equal(existsSync(join(root, "shot-live.txt")), true, "task:watch ran the item");
  const saved = JSON.parse(readFileSync(join(root, "docs/plan/evidence/M1.watch.json"), "utf8"));
  assert.deepEqual(saved.postShip.map((x) => [x.card, x.cmd, x.who, x.pass, x.exit]), [["T-M1-01", SHOT, "owner", true, 0]]);
  assert.deepEqual(state(root, config, "post-ship"), { kind: "postShip", passed: true, done: 1, total: 1 });
  commitAll(root, "the run of the watch"); // the main folder must be clean for the next run
  const again = cli(root, "task", "watch", "M1");
  assert.match(again.stdout, /✓ T-M1-01: .* — passed earlier, not run again/);
  assert.equal(readFileSync(join(root, "shot-live.txt"), "utf8"), "x", "a passed item is not run again");
  const report = renderReport({ plan: plan(root, config), files: listRepoFiles(root), read: (rel) => readFileSync(join(root, rel), "utf8") }, "M1");
  assert.match(report, /\| post-ship \| the after-release items of the cards \| ✓ 1 of 1 items passed \|/);
  assert.match(report, /\| T-M1-01 \| .*\| owner \| ✓ 20\d\d-\d\d-\d\d \d\d:\d\d \|/);
});

test("TGATE-AC-05 a failing item fails task:watch and stays open; task:prerun names the item and does not run it", async () => {
  const { root, config } = await project({ gates: POST, cardText: cardWith(["`node -e \"process.exit(1)\"`", "`node -e \"process.exit(3)\"` — after release: qa"]) });
  const pre = cli(root, "task", "prerun", "T-M1-01");
  assert.equal(pre.status, 0, pre.stdout + pre.stderr);
  assert.match(pre.stdout, /2\. node -e "process\.exit\(3\)" — after release \(qa\) — not run/);
  assert.match(pre.stdout, /fails now — expected/);
  release(root);
  const r = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), run: async (cmd) => ({ cmd, exit: 3, ms: 1, tail: [] }) }), "M1");
  assert.equal(r.exit, 1);
  assert.match(r.lines.join("\n"), /✗ T-M1-01: node -e "process\.exit\(3\)" — exit 3/);
  assert.deepEqual(state(root, config, "post-ship"), { kind: "postShip", passed: false, done: 0, total: 1 });
});

test("TGATE-AC-05 an after-release item needs a name, and a card with only after-release items has no command that proves it", async () => {
  const { root, config } = await project({ gates: POST, cardText: cardWith(["`echo OK`", "`echo LIVE` — after release:"]) });
  assert.match(plan(root, config).issues.join("\n"), /T-M1-01\.md: the item `echo LIVE` has "after release:" without a name — write who proves it: — after release: <who>/);
  const only = await project({ gates: POST, cardText: cardWith(["`echo LIVE` — after release: owner"]) });
  assert.match(plan(only.root, only.config).issues.join("\n"), /the "## Done when" section needs at least one command that runs at verify \(an item marked after release does not count\)/);
});

// ── TGATE-AC-06 rule 5: the plan check ───────────────────────────────────────────────────────────────────────

test("TGATE-AC-06 a card with an after-release item and a milestone without a post-ship gate is a plan issue naming the milestone and post-ship", async () => {
  const cardText = cardWith(["`echo OK`", "`echo LIVE` — after release: owner"]);
  const { root, config } = await project({ cardText });
  const issues = plan(root, config).issues;
  assert.deepEqual(issues, ["docs/plan/milestones/M1.md: card T-M1-01 has an after-release item but M1 has no gate \"post-ship\" with after: release"]);
  const checked = cli(root, "task", "state", "--check");
  assert.equal(checked.status, 1, checked.stdout + checked.stderr);
  assert.match(checked.stdout + checked.stderr, /M1 has no gate "post-ship" with after: release/);
  const withGate = await project({ cardText, gates: POST });
  assert.deepEqual(plan(withGate.root, withGate.config).issues, []);
  const plainGate = await project({ cardText, gates: "  - id: post-ship\n    text: live\n" });
  assert.match(plan(plainGate.root, plainGate.config).issues.join("\n"), /gate "post-ship" sets its id but not after: release|gate "post-ship" is a time gate/);
  const loaded = await project({ cardText, gates: `${POST.replace("after: release", "after: release\n    days: 2")}` });
  assert.match(plan(loaded.root, loaded.config).issues.join("\n"), /is the post-ship gate: its commands are the after-release items of the cards/);
});

// ── TGATE-AC-07 rule 6: the summary line ─────────────────────────────────────────────────────────────────────

const TWO = `${CLEAN}  - id: owner-outcome\n    text: did the outcome move\n    after: release\n    outcome: true\n`;

test("TGATE-AC-07 a released milestone with 1 of 2 time gates passed shows 'after release: 1 of 2 time gates passed' in the session summary and STATE.md", async () => {
  const { root, config } = await project({ gates: TWO });
  release(root);
  putWatch(root, WATCH({ gates: { clean: results([1, 2, 3]) } }));
  const p = plan(root, config);
  assert.match(sessionContext(p), /M1: after release: 1 of 2 time gates passed — .*task.*watch.*M1/);
  assert.match(renderState(p), /M1: after release: 1 of 2 time gates passed/);
  ap.recordApproval(fakeCtx(root, config), "M1", { kinds: { outcome: "moved" }, said: "ok" });
  const all = plan(root, config);
  assert.doesNotMatch(sessionContext(all), /after release:/, "all time gates passed: the line is gone");
  assert.doesNotMatch(renderState(all), /after release:/);
});

test("TGATE-AC-07 no line before the release or for a milestone without time gates", async () => {
  const unreleased = await project({ gates: TWO });
  assert.doesNotMatch(sessionContext(plan(unreleased.root, unreleased.config)), /after release:/);
  const plain = await project({ gates: "  - id: tests\n    text: t\n    run:\n      - \"echo x\"\n" });
  release(plain.root);
  assert.doesNotMatch(sessionContext(plan(plain.root, plain.config)), /after release:/);
  assert.doesNotMatch(renderState(plan(plain.root, plain.config)), /after release:/);
  const report = renderReport({ plan: plan(plain.root, plain.config), files: listRepoFiles(plain.root), read: (rel) => readFileSync(join(plain.root, rel), "utf8") }, "M1");
  assert.doesNotMatch(report, /After release/, "no time gate, no section");
});

test("TGATE-AC-07 the Thai tables have every key of the English time-gate table, with the same call shape", async () => {
  const { TEXT } = await lib("text.mjs");
  const shape = (v) => (v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v === "function" ? `fn${v.length}` : typeof v);
  assert.deepEqual(shape(TEXT.th.timeGate), shape(TEXT.en.timeGate));
  const gate = { kind: "days", passed: false, count: 1, need: 3 };
  assert.equal(TEXT.th.timeGate.pending(TEXT.th.timeGate.state(gate)), "รอ: หลังปล่อย (สะอาดติดกัน 1 จาก 3 วัน)");
  assert.equal(TEXT.th.timeGate.state({ ...gate, passed: true, count: 0, best: 4 }), "สะอาดติดกัน 4 วัน (ต้องการ 3)");
});

test("TGATE-AC-05 task:watch is an engine script: ENGINE_SCRIPTS, package.json and the example's package.json name it, and the Commands block of both templates lists it with the outcome line", async () => {
  const cfg = await lib("config.mjs");
  assert.equal(cfg.ENGINE_SCRIPTS["task:watch"], "task watch");
  for (const pkg of ["package.json", "examples/todo-api/package.json"]) assert.equal(JSON.parse(readFileSync(join(REPO, pkg), "utf8")).scripts["task:watch"], "node tools/saf/bin/saf.mjs task watch", pkg);
  for (const lang of ["en", "th"]) {
    const tpl = readFileSync(join(REPO, "kit/tools-saf/templates", lang, "CLAUDE.template.md"), "utf8");
    assert.match(tpl, /\{\{cmd\.taskWatch\}\}/, lang);
    assert.match(tpl, /\{\{cmd\.taskApproveOutcome\}\}/, lang);
  }
});

// ── the watch file is safe to read and to write (review round 1) ─────────────────────────────────────────────

const linkOr = (t, target, path) => {
  mkdirSync(dirname(path), { recursive: true });
  try {
    symlinkSync(target, path);
    return true;
  } catch (e) {
    if (!["EPERM", "EACCES", "ENOSYS", "UNKNOWN"].includes(e.code)) throw e; // only "this machine may not make links" skips
    t.skip(`this machine cannot make a symbolic link (${e.code})`);
    return false;
  }
};

test("TGATE-AC-02 a link at the watch file is a plan issue naming it: task:watch refuses (exit 1), runs nothing and does not touch the target", async (t) => {
  const { root, config } = await project();
  release(root);
  write(root, "elsewhere.json", WATCH({ gates: { clean: results([1, 2]) } }));
  if (!linkOr(t, join(root, "elsewhere.json"), join(root, "docs/plan/evidence/M1.watch.json"))) return;
  assert.deepEqual(plan(root, config).issues, ["docs/plan/evidence/M1.watch.json: is a link — a watch file must be a regular file, remove the link"]);
  const before = readFileSync(join(root, "elsewhere.json"), "utf8");
  const ctx = fakeCtx(root, config, { now: clock(NOW) });
  const r = await tg.watchMilestone(ctx, "M1");
  assert.equal(r.exit, 1);
  assert.match(r.errors.join("\n"), /M1\.watch\.json: is a link/);
  assert.deepEqual(ctx.ran, []);
  assert.equal(readFileSync(join(root, "elsewhere.json"), "utf8"), before, "the file behind the link is unchanged");
  const cliRun = cli(root, "task", "watch", "M1");
  assert.equal(cliRun.status, 1, cliRun.stdout + cliRun.stderr);
});

test("TGATE-AC-02 a dangling link at the watch file is refused too, and a linked evidence folder is refused before any command", async (t) => {
  const { root, config } = await project();
  release(root);
  if (!linkOr(t, join(root, "missing.json"), join(root, "docs/plan/evidence/M1.watch.json"))) return;
  assert.match(plan(root, config).issues.join("\n"), /M1\.watch\.json: is a link/);
  rmSync(join(root, "docs/plan/evidence/M1.watch.json"));
  const moved = join(root, "docs/plan/evidence-real");
  renameSync(join(root, "docs/plan/evidence"), moved);
  if (!linkOr(t, moved, join(root, "docs/plan/evidence"))) return;
  const ctx = fakeCtx(root, config, { now: clock(NOW) });
  const r = await tg.watchMilestone(ctx, "M1");
  assert.equal(r.exit, 1);
  assert.match(r.errors.join("\n"), /docs\/plan\/evidence is a link — a watch file and its folders must be real, so nothing was run and nothing was written/);
  assert.deepEqual(ctx.ran, []);
});

test("TGATE-AC-02 a link at the temporary path is refused: the run says so, nothing is written through it and the watch file is not created", async (t) => {
  const { root, config } = await project();
  release(root);
  const tmp = join(root, `docs/plan/evidence/M1.watch.json.${process.pid}.fixedid.tmp`);
  write(root, "victim.txt", "keep");
  commitAll(root, "a file that must stay as it is");
  if (!linkOr(t, join(root, "victim.txt"), tmp)) return;
  const r = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), randomId: () => "fixedid" }), "M1");
  assert.equal(r.exit, 1);
  assert.match(r.errors.join("\n"), /M1\.watch\.json was not written \(.*already exists\) — the commands ran, but nothing of this run is recorded/);
  assert.equal(readFileSync(join(root, "victim.txt"), "utf8"), "keep");
  assert.equal(existsSync(join(root, "docs/plan/evidence/M1.watch.json")), false);
  assert.ok(lstatSync(tmp).isSymbolicLink(), "the link that was not ours is left alone");
});

test("TGATE-AC-02 a run leaves no temporary file behind, and two runs use two different temporary names", async () => {
  const { root, config } = await project();
  release(root);
  const names = new Set();
  for (const id of ["a1", "b2"]) {
    const r = await tg.watchMilestone(fakeCtx(root, config, { now: clock(NOW), randomId: () => (names.add(id), id) }), "M1");
    assert.equal(r.exit, 0, r.errors.join("\n"));
  }
  assert.equal(names.size, 2);
  assert.deepEqual(readdirSync(join(root, "docs/plan/evidence")).filter((n) => n.endsWith(".tmp")), []);
});

// ── a clean main folder, a post-ship gate with items, the final mark ─────────────────────────────────────────

test("TGATE-AC-03 task:watch refuses, naming the files, while the main folder has uncommitted changes — but not for what the watch writes itself", async () => {
  const { root, config } = await project();
  release(root);
  write(root, "src/unfinished.js", "wip\n");
  write(root, "README.md", "changed\n");
  const ctx = fakeCtx(root, config, { now: clock(NOW) });
  const refused = await tg.watchMilestone(ctx, "M1");
  assert.equal(refused.exit, 1);
  assert.match(refused.errors.join("\n"), /refused before any command — the main folder has uncommitted changes \(.*README\.md.*src\/unfinished\.js.*\)/);
  assert.deepEqual(ctx.ran, []);
  assert.equal(existsSync(join(root, "docs/plan/evidence/M1.watch.json")), false);
  commitAll(root, "finished");
  const ok = await tg.watchMilestone(ctx, "M1");
  assert.equal(ok.exit, 0, ok.errors.join("\n"));
  const again = await tg.watchMilestone(fakeCtx(root, config, { now: clock("2026-12-04T12:00:00Z") }), "M1");
  assert.equal(again.exit, 0, "the watch file, STATE.md and the mirror it wrote do not count as unfinished work");
});

test("TGATE-AC-06 a post-ship gate with no card that has an after-release item is a plan issue naming the milestone", async () => {
  const { root, config } = await project({ gates: POST });
  assert.deepEqual(plan(root, config).issues, ['docs/plan/milestones/M1.md: M1 has the gate "post-ship" but no card of it has an after-release item (— after release: <who>) — add one or remove the gate']);
});

test("TGATE-AC-05 the mark is a final '— after release: <who>' segment: words after release inside another mark are not it", async () => {
  const marks = (...lines) => lines.map((l) => tg.parseAfterMark(l));
  assert.deepEqual(marks(" — after release: owner", " - after release: qa-team", "— after release: owner")[0], { who: "owner" });
  assert.deepEqual(marks(" - after release: qa-team")[0], { who: "qa-team" });
  assert.equal(tg.parseAfterMark(" — passes by design: it runs after release: nobody"), null);
  assert.equal(tg.parseAfterMark(" after release: owner"), null, "no dash before the mark");
  assert.equal(tg.parseAfterMark(" — after release: owner — passes by design: x"), null, "not the final segment");
  assert.deepEqual(tg.parseAfterMark(" — passes by design: guard — after release: owner"), { who: "owner" });
  assert.deepEqual(tg.parseAfterMark(" — after release:"), { who: "" }, "a mark without a name is found, so the plan check can refuse it");
  const { root, config } = await project({ gates: POST, cardText: cardWith(["`echo OK`", "`echo B` — passes by design: it runs after release: nobody", "`echo LIVE` — after release: owner"]) });
  const c = plan(root, config).cards.get("T-M1-01");
  assert.deepEqual([c.criteria, c.afterRelease], [["echo OK", "echo B"], [{ cmd: "echo LIVE", who: "owner" }]]);
});
