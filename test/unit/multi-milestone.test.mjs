import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write, card } from "../helpers.mjs";

/** Several active milestones at once (docs/specs/multi-milestone.md rules 1-10, scenarios MMS-AC-01 to MMS-AC-08). */
const task = await lib("task.mjs");
const { activeMilestones, loadPlan } = await lib("plan.mjs");
const { pickParallel } = await lib("parallel.mjs");
const fr = await lib("friction.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const ROOMY = { workflow: { lanes: { code: 3, main: 1 } } };
const load = (r) => loadPlan(r.root, r.config);
const cli = (r, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: r.root, encoding: "utf8" });
const two = (m1, m2, config = ROOMY, more = {}) =>
  planRepo({
    config,
    cards: [...m1, ...m2, ...(more.cards ?? [])],
    gates: more.gates,
    extra: [{ id: "M2", status: "active", cards: m2.map((c) => c.id) }, ...(more.extra ?? [])],
  });
const c = (id, touch, extra = {}) => ({ id, touch: [touch], ...extra });

test("MMS-AC-01 two active milestones are no plan issue and a card of each starts side by side", async () => {
  const r = await two([c("T-M1-01", "a/**"), c("T-M1-02", "b/**")], [c("T-M2-01", "c/**"), c("T-M2-02", "d/**")]);
  assert.deepEqual(load(r).issues, []);
  assert.deepEqual(task.stateCheck(fakeCtx(r.root, r.config)), { issues: [], stale: [] });
  const ctx = fakeCtx(r.root, r.config);
  assert.equal(task.startCard(ctx, "T-M1-01", { worktree: true }).status, "in_progress");
  assert.equal(task.startCard(ctx, "T-M2-01", { worktree: true }).status, "in_progress");
});

test("MMS-AC-02 the pick is a round robin over the active milestones — A1, B1, A2 — and the rest wait for the code lane", async () => {
  const r = await two(
    [c("T-M1-01", "a1/**"), c("T-M1-02", "a2/**"), c("T-M1-03", "a3/**")],
    [c("T-M2-01", "b1/**"), c("T-M2-02", "b2/**")],
    { workflow: { lanes: { code: 3, main: 1 } } },
  );
  const p = pickParallel(load(r));
  assert.deepEqual(p.parallel.code, ["T-M1-01", "T-M2-01", "T-M1-02"]);
  assert.deepEqual(p.skipped.map((s) => s.id).sort(), ["T-M1-03", "T-M2-02"]);
  for (const s of p.skipped) assert.match(s.reason, /code lane is full/);
});

test("MMS-AC-19 a milestone that already holds a lane waits behind one that holds none, and task:start keeps checking only the lane caps", async () => {
  const r = await two([c("T-M1-01", "a1/**"), c("T-M1-02", "a2/**")], [c("T-M2-01", "b1/**")], { workflow: { lanes: { code: 2, main: 1 } } });
  const ctx = fakeCtx(r.root, r.config);
  task.startCard(ctx, "T-M1-01", { worktree: true });
  const p = pickParallel(load(r));
  assert.deepEqual(p.parallel.code, ["T-M2-01"]);
  assert.match(p.skipped.find((s) => s.id === "T-M1-02").reason, /code lane is full/);
  // with one active milestone the order is its own
  const one = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [c("T-M1-01", "a1/**"), c("T-M1-02", "a2/**"), c("T-M1-03", "a3/**")] });
  task.startCard(fakeCtx(one.root, one.config), "T-M1-01", { worktree: true });
  assert.deepEqual(pickParallel(load(one)).parallel.code, ["T-M1-02"]);
  // task:start of a milestone card checks the lane caps only: the second lane is free, so T-M1-02 may start
  assert.equal(task.startCard(ctx, "T-M1-02", { worktree: true }).status, "in_progress");
});

test("MMS-AC-03 active milestones are read in milestone order — M2 before M10 — by activeMilestones and task next", async () => {
  const r = await planRepo({ config: ROOMY, cards: [c("T-M1-01", "a/**"), c("T-M2-01", "b/**"), c("T-M10-01", "c/**")], extra: [{ id: "M2", status: "active", cards: ["T-M2-01"] }, { id: "M10", status: "active", cards: ["T-M10-01"] }] });
  assert.deepEqual(activeMilestones(load(r)).map((m) => m.id), ["M1", "M2", "M10"]);
  const next = cli(r, "task", "next", "--json");
  assert.equal(next.status, 0, next.stderr);
  assert.deepEqual(JSON.parse(next.stdout).milestones.map((m) => m.milestone), ["M1", "M2", "M10"]);
  const text = cli(r, "task", "next").stdout;
  assert.ok(text.indexOf("M2 —") > text.indexOf("M1 —") && text.indexOf("M10 —") > text.indexOf("M2 —"), text);
});

test("MMS-AC-04 touch against dont_touch of another card stops the pair in both directions, in the pick and at task start", async () => {
  const reason = /touch overlaps dont_touch of T-M1-01 \(in progress\) at .*src\/b/;
  // A1 forbids src/b/**, B1 touches a file in it
  let r = await two([c("T-M1-01", "src/a/**", { dontTouch: ["src/b/**"] })], [c("T-M2-01", "src/b/x.js")]);
  const ctx = fakeCtx(r.root, r.config);
  task.startCard(ctx, "T-M1-01", { worktree: true });
  assert.match(pickParallel(load(r)).skipped.find((s) => s.id === "T-M2-01").reason, reason);
  assert.throws(() => task.startCard(ctx, "T-M2-01", { worktree: true }), reason);
  // swapped: A1 touches the file, B1 forbids its folder
  r = await two([c("T-M1-01", "src/b/x.js")], [c("T-M2-01", "src/a/**", { dontTouch: ["src/b/**"] })]);
  const ctx2 = fakeCtx(r.root, r.config);
  task.startCard(ctx2, "T-M1-01", { worktree: true });
  assert.match(pickParallel(load(r)).skipped.find((s) => s.id === "T-M2-01").reason, reason);
  assert.throws(() => task.startCard(ctx2, "T-M2-01", { worktree: true }), reason);
  // the same pair inside one milestone, both todo: the second waits
  r = await planRepo({ config: ROOMY, cards: [c("T-M1-01", "src/a/**", { dontTouch: ["src/b/**"] }), c("T-M1-02", "src/b/x.js")] });
  const p = pickParallel(load(r));
  assert.deepEqual(p.parallel.code, ["T-M1-01"]);
  assert.match(p.skipped[0].reason, /touch overlaps dont_touch of T-M1-01 at .*src\/b/);
});

test("MMS-AC-05 the main-folder lane holds one card of any milestone: the second is refused naming the first", async () => {
  const config = { roles: { lanes: { implementer: "main" } }, workflow: { lanes: { code: 2, main: 1 } } };
  const r = await two([c("T-M1-01", "a/**")], [c("T-M2-01", "b/**")], config);
  const ctx = fakeCtx(r.root, r.config);
  task.startCard(ctx, "T-M1-01");
  assert.match(pickParallel(load(r)).skipped.find((s) => s.id === "T-M2-01").reason, /main-folder lane is full/);
  assert.throws(() => task.startCard(ctx, "T-M2-01"), /T-M1-01 started but has not passed .*one folder works one card at a time/);
});

test("MMS-AC-06 a card of a planned milestone without side cards is refused naming every active milestone", async () => {
  const r = await two([c("T-M1-01", "a/**")], [c("T-M2-01", "b/**")], ROOMY, { cards: [c("T-M3-01", "e/**")], extra: [{ id: "M3", status: "planned", cards: ["T-M3-01"] }] });
  assert.throws(() => task.startCard(fakeCtx(r.root, r.config), "T-M3-01", { worktree: true }), /T-M3-01 belongs to M3, which is not status: active.*only cards of an active milestone or side cards can start \(active milestones now: M1, M2\)/);
  // exactly one active milestone: today's words, no list
  const one = await planRepo({ config: ROOMY, cards: [c("T-M1-01", "a/**"), c("T-M3-01", "e/**")], extra: [{ id: "M3", status: "planned", cards: ["T-M3-01"] }] });
  assert.throws(() => task.startCard(fakeCtx(one.root, one.config), "T-M3-01", { worktree: true }), (e) => e.message === "T-M3-01 belongs to M3, which is not status: active and T-M3-01 is not in its side_cards — only cards of the active milestone or side cards can start");
  // none active
  const none = await planRepo({ config: ROOMY, cards: [c("T-M1-01", "a/**")] });
  write(none.root, "docs/plan/milestones/M1.md", readFileSync(join(none.root, "docs/plan/milestones/M1.md"), "utf8").replace("status: active", "status: planned"));
  commitAll(none.root, "planned");
  assert.throws(() => task.startCard(fakeCtx(none.root, none.config), "T-M1-01", { worktree: true }), /only cards of an active milestone or side cards can start \(no milestone is active now\)/);
});

test("MMS-AC-07 a slice ask of one milestone refuses only that milestone's cards", async () => {
  const text = "the owner saw the first screen";
  const r = await two([c("T-M1-01", "a/**"), c("T-M1-02", "b/**")], [c("T-M2-01", "c/**")], ROOMY, { gates: [{ id: "look", text: `${text}\n    slice: 1` }] });
  const ctx = fakeCtx(r.root, r.config);
  task.startCard(ctx, "T-M1-01");
  write(r.root, "a/x.txt", "x\n");
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  commitAll(r.root, "done T-M1-01");
  assert.throws(() => task.startCard(ctx, "T-M1-02"), (e) => e.message.startsWith("✗ M1 slice gate look") && e.message.includes(text));
  assert.equal(task.startCard(ctx, "T-M2-01").status, "in_progress");
});

test("MMS-AC-08 a self-fix card of any active milestone is accepted, of a planned one refused; the draft goes to the milestone the entry names", async () => {
  const TEST = "test/fix.test.mjs";
  const entry = (named) => `# Friction log\n\n${fr.FRICTION_MARKER}\n- F-001 · 2026-01-01 · command-failed · - · task:verify · verify crashed · evidence: exit 1 while verifying ${named}\n`;
  const fix = (id) => card({ id, touch: ["src/**", TEST], criteria: [`node --test ${TEST}`] }).replace("role: implementer\n", "role: implementer\nself_fix: F-001\n");
  const config = { workflow: { selfFix: "on", lanes: { code: 3, main: 1 } } };
  const files = (named, id) => ({ [fr.FRICTION_FILE]: entry(named), [`docs/plan/tasks/${id.split("-")[1]}/${id}.md`]: fix(id) });
  const m2 = await planRepo({ config, cards: [c("T-M1-01", "a/**"), c("T-M2-01", "b/**")], files: files("T-M2-01", "T-M2-02"), extra: [{ id: "M2", status: "active", cards: ["T-M2-01", "T-M2-02"] }] });
  assert.deepEqual(load(m2).issues, []);
  assert.match(fr.renderDrafts(load(m2)).find((d) => d.includes("self_fix: F-001")), /milestone: M2\n/, "the entry names a card of M2");
  const m3 = await planRepo({ config, cards: [c("T-M1-01", "a/**"), c("T-M2-01", "b/**"), c("T-M3-01", "c/**")], files: files("T-M3-01", "T-M3-02"), extra: [{ id: "M2", status: "active", cards: ["T-M2-01"] }, { id: "M3", status: "planned", cards: ["T-M3-01", "T-M3-02"] }] });
  assert.ok(load(m3).issues.some((i) => i.includes("T-M3-02") && i.includes("belongs to the active milestone")), load(m3).issues.join("\n"));
  assert.match(fr.renderDrafts(load(m3)).find((d) => d.includes("self_fix: F-001")), /milestone: M1\n/, "the entry names a planned milestone: the first active one");
});

test("B-146 B-151 task next --parallel labels a card in progress by the lane it really holds and names every active milestone", async () => {
  // a code-role card started in the main folder holds the main-folder lane, whatever its role's lane is
  const r = await two([c("T-M1-01", "a/**"), c("T-M1-02", "b/**")], [c("T-M2-01", "c/**")]);
  task.startCard(fakeCtx(r.root, r.config), "T-M1-01");
  const text = cli(r, "task", "next", "--parallel");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^M1, M2 — set that can start together/m);
  assert.match(text.stdout, /in progress: T-M1-01 .* \[main-folder lane\]/);
  assert.doesNotMatch(text.stdout, /T-M1-01 [^\n]*\[code lane\]/);
  const json = JSON.parse(cli(r, "task", "next", "--parallel", "--json").stdout);
  assert.deepEqual(json.milestones, ["M1", "M2"]);
  assert.equal(json.milestone, undefined);
  assert.deepEqual(json.active, ["T-M1-01"]);
});

test("task next with several active milestones still lists a side card that waits for the owner, in text and in --json", async () => {
  const r = await two([c("T-M1-01", "a/**")], [c("T-M2-01", "b/**")], ROOMY, { cards: [c("T-M3-01", "e/**")], extra: [{ id: "M3", status: "planned", cards: ["T-M3-01"], sideCards: ["T-M3-01"] }] });
  const file = "docs/plan/tasks/M3/T-M3-01.md";
  write(r.root, file, `${readFileSync(join(r.root, file), "utf8")}\n## Owner questions\n\n- [ ] which colour?\n`);
  commitAll(r.root, "question");
  const text = cli(r, "task", "next");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /side lanes — 0 card\(s\) can start:\n {2}· T-M3-01 — waits for the owner/);
  const json = JSON.parse(cli(r, "task", "next", "--json").stdout);
  assert.deepEqual(json.waiting.map((w) => w.id), ["T-M3-01"]);
});
