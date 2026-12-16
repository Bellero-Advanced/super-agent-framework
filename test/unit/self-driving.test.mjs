import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** The self-driving loop (docs/specs/self-driving.md, LOOP-AC-01 to LOOP-AC-05). */
const task = await lib("task.mjs");
const { loadPlan } = await lib("plan.mjs");
const { LOOP_LIMITS, pickParallel } = await lib("parallel.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (r, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: r.root, encoding: "utf8" });
const c = (id, touch, extra = {}) => ({ id, touch: [touch], ...extra });
const cardFile = (id) => `docs/plan/tasks/${id.split("-")[1]}/${id}.md`;
/** Mark a written card as a watch card (the test helper has no field for it). */
const markWatch = (r, id) => {
  const file = join(r.root, cardFile(id));
  write(r.root, cardFile(id), readFileSync(file, "utf8").replace("size: M\n", "size: M\nwatch: true\n"));
  commitAll(r.root, `watch ${id}`);
};

test("LOOP-AC-01 task next --parallel prints the free lanes and the cards only a cap holds, apart from the waiting card; --json has free and capHeld", async () => {
  const r = await planRepo({
    config: { workflow: { lanes: { code: 2, main: 1 } } },
    cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**"), c("T-M1-03", "c/**"), c("T-M1-04", "d/**"), c("T-M1-05", "e/**", { depends: ["T-M1-01"] })],
  });
  const text = cli(r, "task", "next", "--parallel");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^free lanes: code 0 · main 1$/m);
  const [before, capBlock] = text.stdout.split("held by a cap:\n");
  assert.match(before, /^ {2}· T-M1-05 — waits for T-M1-01$/m, "the waiting card is listed before the cap block");
  assert.match(capBlock, /^ {2}· T-M1-03 — code lane is full[^\n]*\n {2}· T-M1-04 — code lane is full[^\n]*\n$/, "the cap block holds only the cap-held cards and ends the output");
  assert.doesNotMatch(capBlock, /T-M1-05/);
  assert.match(text.stdout, /^ {2}· T-M1-05 — waits for T-M1-01$/m);
  const json = JSON.parse(cli(r, "task", "next", "--parallel", "--json").stdout);
  assert.deepEqual(json.free, { code: 0, main: 1 });
  assert.deepEqual(json.capHeld, ["T-M1-03", "T-M1-04"]);
});

test("LOOP-AC-02 a watch card in progress holds no lane: with a code cap of 1 one code card is still picked, and the watch card is listed under watch:", async () => {
  const r = await planRepo({ config: { workflow: { lanes: { code: 1, main: 1 } } }, cards: [c("T-M1-01", "docs/watch/**"), c("T-M1-02", "src/**")] });
  markWatch(r, "T-M1-01");
  const logged = [];
  task.startCard({ ...fakeCtx(r.root, r.config), log: (l) => logged.push(l) }, "T-M1-01", { worktree: true });
  assert.ok(logged.some((l) => l.includes("T-M1-01 is a watch card — started in the main folder, no worktree")), logged.join("\n"));
  assert.ok(!existsSync(join(r.root, r.config.workflow.worktreeDir, "T-M1-01")), "no worktree for a watch card");
  assert.equal(JSON.parse(readFileSync(join(r.root, "docs/plan/evidence/T-M1-01.json"), "utf8")).lane, undefined);
  const p = pickParallel(loadPlan(r.root, r.config));
  assert.deepEqual(p.parallel.code, ["T-M1-02"]);
  assert.deepEqual(p.watch, ["T-M1-01"]);
  assert.deepEqual(p.free, { code: 0, main: 1 });
  const text = cli(r, "task", "next", "--parallel").stdout;
  assert.match(text, /^watch:\n {2}· T-M1-01 .*\(in progress\)$/m);
  assert.match(text, /^in progress: T-M1-01 .*\[watch · no lane\]$/m);
  assert.match(text, /^code lane:\n {2}✓ T-M1-02/m);
});

test("LOOP-AC-03 a watch card whose touch includes src/x.js is a plan issue naming the card and docs/**", async () => {
  const r = await planRepo({ cards: [{ id: "T-M1-01", touch: ["docs/ok/**", "src/x.js"] }] });
  markWatch(r, "T-M1-01");
  const bare = await planRepo({ cards: [{ id: "T-M1-01", touch: ["docs"] }] });
  markWatch(bare, "T-M1-01");
  assert.deepEqual(loadPlan(bare.root, bare.config).issues, [], "a bare docs entry is under docs/**");
  const issue = loadPlan(r.root, r.config).issues.find((i) => i.includes("T-M1-01") && i.includes("src/x.js"));
  assert.ok(issue?.includes("docs/**"), issue);
  const check = cli(r, "task", "state", "--check");
  assert.notEqual(check.status, 0);
  assert.match(check.stdout + check.stderr, /watch card touches only docs\/\*\*/);
});

test("LOOP-AC-04 with workflow.loop on the Stop hook blocks once naming the startable cards; stop_hook_active lets it end; off does not block", async () => {
  const on = await planRepo({ config: { workflow: { loop: "on", lanes: { code: 2, main: 1 } } }, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")] });
  const ctx = fakeCtx(on.root, on.config);
  const first = task.checkStop(ctx, {}, {});
  assert.match(first, /Free lanes — dispatch T-M1-01, T-M1-02 before you report/);
  assert.equal(task.checkStop(ctx, { stop_hook_active: true }, {}), null);
  const off = await planRepo({ cards: [c("T-M1-01", "a/**")] });
  assert.equal(task.checkStop(fakeCtx(off.root, off.config), {}, {}), null);
  const full = await planRepo({ config: { workflow: { loop: "on", lanes: { code: 0, main: 1 }, worktrees: false } }, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")] });
  task.startCard(fakeCtx(full.root, full.config), "T-M1-01");
  const guided = task.checkStop(fakeCtx(full.root, full.config), {}, {});
  assert.doesNotMatch(guided, /Free lanes/, "no free lane: only the card in progress is named");
});

test("LOOP-AC-04 the Stop hook says nothing of dispatch while a hard stop applies: a live card without an order, a slice ask, a card waiting for the owner", async () => {
  const cfg = { workflow: { loop: "on", lanes: { code: 2, main: 1 } } };
  const live = await planRepo({ config: cfg, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")] });
  write(live.root, cardFile("T-M1-02"), readFileSync(join(live.root, cardFile("T-M1-02")), "utf8").replace("size: M\n", "size: M\nlive: true\n"));
  commitAll(live.root, "live card, no order");
  assert.ok(loadPlan(live.root, live.config).issues.some((i) => i.includes("T-M1-02") && i.includes("live")));
  assert.equal(task.checkStop(fakeCtx(live.root, live.config), {}, {}), null);
  const slice = await planRepo({ config: cfg, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")], gates: [{ id: "look", text: "the owner saw it\n    slice: 1" }] });
  const ctx = fakeCtx(slice.root, slice.config);
  task.startCard(ctx, "T-M1-01");
  write(slice.root, "a/x.txt", "x\n");
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  commitAll(slice.root, "done T-M1-01");
  const asked = task.checkStop(fakeCtx(slice.root, slice.config), {}, {});
  assert.equal(asked, null, `a slice ask applies: ${asked}`);
  const wait = await planRepo({ config: cfg, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")] });
  write(wait.root, cardFile("T-M1-02"), readFileSync(join(wait.root, cardFile("T-M1-02")), "utf8") + "\n## Owner questions\n\n- [ ] which colour?\n");
  commitAll(wait.root, "question");
  assert.doesNotMatch(String(task.checkStop(fakeCtx(wait.root, wait.config), {}, {})), /dispatch/);
});

test("LOOP-AC-04 the loop is ignored in a lane: a lane session is told only about its own card", async () => {
  const r = await planRepo({ config: { workflow: { loop: "on", lanes: { code: 3, main: 1 } } }, cards: [c("T-M1-01", "a/**"), c("T-M1-02", "b/**")] });
  task.startCard(fakeCtx(r.root, r.config), "T-M1-01", { worktree: true });
  const laneRoot = join(r.root, r.config.workflow.worktreeDir, "T-M1-01");
  const guided = task.checkStop(fakeCtx(laneRoot, r.config), {}, {});
  assert.match(guided, /T-M1-01/);
  assert.doesNotMatch(guided, /Free lanes|dispatch/);
});

test("LOOP-AC-01 free lanes never count a lane a solo card holds", async () => {
  const r = await planRepo({ config: { workflow: { lanes: { code: 3, main: 1 }, solo: ["db/**"] } }, cards: [c("T-M1-01", "db/**"), c("T-M1-02", "b/**")] });
  const p = pickParallel(loadPlan(r.root, r.config));
  assert.deepEqual(p.parallel.code, ["T-M1-01"]);
  assert.equal(p.free.code, 0, "the solo card holds the whole code lane");
});

test("LOOP-AC-05 the /saf templates (en, th) have a loop route with the dispatch-before-report rule and every hard stop", () => {
  assert.equal(LOOP_LIMITS.failStreak > 0, true);
  for (const lang of ["en", "th"]) {
    const text = readFileSync(join(REPO, "kit", "tools-saf", "templates", lang, "commands", "saf.md"), "utf8");
    assert.match(text, /`loop`/, `${lang}: route row`);
    assert.match(text, /\/saf loop/, lang);
    assert.match(text, /free lanes:/, `${lang}: dispatch before the report`);
    // every hard stop of rule 4, by name, and the rule that a hard stop reports at once
    const stops = lang === "en" ? ["live: true", "LOOP_LIMITS.failStreak", "ready-pick", "ready-question", "budget ask", "slice ask", "held review", "task:state --check", "exits 4 or 5", "nothing can start and nothing is in progress", "without dispatching", "tools/saf/lib/parallel.mjs"] : ["live: true", "LOOP_LIMITS.failStreak", "ready-pick", "ready-question", "คำถามงบ", "คำถามสไลซ์", "ถูกพักการตรวจ", "task:state --check", "exit 4 หรือ 5", "ไม่มีอะไรเริ่มได้และไม่มีอะไรกำลังทำ", "โดยไม่ส่งงาน", "tools/saf/lib/parallel.mjs"];
    for (const stop of stops) assert.ok(text.includes(stop), `${lang}: ${stop}`);
    const open = [];
    for (const m of text.slice(0, text.indexOf("/saf loop")).matchAll(/\{\{(#if|#unless|\/if|\/unless)\s*([^}]*)\}\}/g)) m[1].startsWith("#") ? open.push(m[2].trim()) : open.pop();
    assert.ok(!open.includes("lanesOn"), `${lang}: the loop route is not inside a lanesOn block`);
  }
});
