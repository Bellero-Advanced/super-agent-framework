import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { spawnSync } from "node:child_process";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Card budget (docs/specs/owner-progress.md rules 1-8, scenarios PROG-AC-01 to PROG-AC-04). */
const { ADDED_REASONS, BUDGET_LIMITS, askStep, budgetOf } = await lib("budget.mjs");
const { loadPlan, renderMirror, renderState, sessionContext } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
const { renderDrafts } = await lib("friction.mjs");
const { listRepoFiles } = await lib("git.mjs");
const task = await lib("task.mjs");
after(cleanup);

const ids = (n) => Array.from({ length: n }, (_, i) => `T-M1-${String(i + 1).padStart(2, "0")}`);
const cards = (n) => ids(n).map((id, i) => ({ id, touch: [`d${i + 1}/**`] }));

/** Rewrite the plan files of a planRepo project: `budget` of M1 and `added` of cards (id → reason), then commit. */
function shape(root, { budget, added = {} }) {
  const m = join(root, "docs/plan/milestones/M1.md");
  const text = readFileSync(m, "utf8");
  if (budget !== undefined) write(root, "docs/plan/milestones/M1.md", text.replace("status: active\n", `status: active\nbudget: ${budget}\n`));
  for (const [id, reason] of Object.entries(added)) {
    const f = `docs/plan/tasks/M1/${id}.md`;
    write(root, f, readFileSync(join(root, f), "utf8").replace(/^added: .*\n/m, "").replace("size: M\n", `size: M\nadded: ${reason}\n`));
  }
  commitAll(root, "shape");
}
/** `count` added cards after `from` planned ones, all of reason `scope` (and `fix` for the last one when `mixed`). */
const withAdded = async ({ budget, planned, count, mixed = false }) => {
  const p = await planRepo({ cards: cards(planned + count) });
  const added = Object.fromEntries(ids(planned + count).slice(planned).map((id, i, all) => [id, mixed && i === all.length - 1 ? "fix" : "scope"]));
  shape(p.root, { budget, added });
  return p;
};
const plan = (p) => loadPlan(p.root, p.config);
const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
/** The owner's `--budget <pick>` answer through the real CLI (it stores `seen`, rule 4); the answer is committed afterwards so the next shape starts from a clean tree. */
function answer(p, pick = "continue") {
  const out = spawnSync(process.execPath, [BIN, "task", "approve", "M1", "--budget", pick, "--said", "go on"], { cwd: p.root, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr + out.stdout);
  commitAll(p.root, "approval");
}

test("PROG-AC-01 budget 2 with three cards without added is a plan issue; a reason clears it; a wrong reason and a wrong budget are issues", async () => {
  const p = await planRepo({ cards: cards(3) });
  shape(p.root, { budget: 2 });
  assert.ok(plan(p).issues.some((i) => i.includes('3 cards have no "added:" but the budget is 2 — give each card added after Go its reason, or ask the owner to raise the budget')), plan(p).issues.join("\n"));
  shape(p.root, { added: { "T-M1-03": "scope" } });
  assert.deepEqual(plan(p).issues, []);
  shape(p.root, { added: { "T-M1-03": "whim" } });
  assert.ok(plan(p).issues.some((i) => i.includes(`added must be one of ${Object.keys(ADDED_REASONS).join(", ")}`)), plan(p).issues.join("\n"));
  const z = await planRepo({ cards: cards(1) });
  shape(z.root, { budget: 0 });
  assert.ok(plan(z).issues.some((i) => i.includes("budget must be a positive whole number")));
  assert.equal(plan(z).milestones[0].budget, undefined);
});

test("PROG-AC-01 a self_fix card in a milestone with a budget needs added: self-fix; no budget reads as before", async () => {
  const p = await planRepo({ cards: cards(2), config: { workflow: { selfFix: "on" } } });
  write(p.root, "docs/plan/tasks/M1/T-M1-02.md", readFileSync(join(p.root, "docs/plan/tasks/M1/T-M1-02.md"), "utf8").replace("size: M\n", "size: M\nself_fix: F-001\n"));
  shape(p.root, { budget: 2 });
  assert.ok(plan(p).issues.some((i) => i.includes('add "added: self-fix"')), plan(p).issues.join("\n"));
  assert.equal(budgetOf(plan(await planRepo({ cards: cards(1) })), "M1").budget, null);
});

test("PROG-AC-02 at askStep added cards an added card is refused with the rule-5 line and nothing is written; a planned card starts; the summary warns", async () => {
  const step = askStep(4);
  const p = await withAdded({ budget: 4, planned: 4, count: step });
  assert.deepEqual(plan(p).issues, []);
  const b = budgetOf(plan(p), "M1");
  assert.deepEqual([b.budget, b.planned, b.added, b.seen, b.due], [4, 4, step, 0, true]);
  const line = `⚠ Budget M1: 4 planned · ${step} added (scope ${step}) — ask the owner: continue, cut or split; record the answer with`;
  assert.ok(sessionContext(plan(p)).split("\n").some((l) => l.startsWith(line) && l.includes("task approve M1 --budget")), sessionContext(plan(p)));
  const added = ids(4 + step)[4];
  assert.throws(() => task.startCard(fakeCtx(p.root, p.config), added), (e) => e.message.startsWith(line));
  assert.equal(git(p.root, "status", "--porcelain", "-uall"), "", "nothing written");
  assert.equal(task.startCard(fakeCtx(p.root, p.config), "T-M1-01").status, "in_progress");
});

test("PROG-AC-03 after the owner's continue the added card starts and the summary is quiet", async () => {
  const step = askStep(4);
  const p = await withAdded({ budget: 4, planned: 4, count: step });
  answer(p);
  assert.deepEqual([budgetOf(plan(p), "M1").seen, budgetOf(plan(p), "M1").due], [step, false]);
  assert.ok(!sessionContext(plan(p)).includes("⚠ Budget"));
  assert.equal(task.startCard(fakeCtx(p.root, p.config), ids(4 + step)[4]).status, "in_progress");
});

test("PROG-AC-03 the ask is due again exactly when added reaches seen plus askStep", async () => {
  const step = askStep(4);
  const p = await planRepo({ cards: cards(4 + 2 * step) });
  const added = ids(4 + 2 * step).slice(4);
  const scope = (list) => Object.fromEntries(list.map((id) => [id, "scope"]));
  shape(p.root, { budget: 4, added: scope(added.slice(0, step)) });
  answer(p);
  shape(p.root, { added: scope(added.slice(0, 2 * step - 1)) });
  assert.deepEqual([budgetOf(plan(p), "M1").added, budgetOf(plan(p), "M1").due], [2 * step - 1, false], "one short of seen + step");
  shape(p.root, { added: scope(added) });
  assert.deepEqual([budgetOf(plan(p), "M1").added, budgetOf(plan(p), "M1").due], [2 * step, true]);
  assert.ok(sessionContext(plan(p)).includes("⚠ Budget M1:"));
});

test("PROG-AC-04 STATE.md and the mirror show the budget line; the report has the Budget section with the added-card table and the answers", async () => {
  const p = await withAdded({ budget: 4, planned: 4, count: 3, mixed: true });
  answer(p);
  const pl = plan(p);
  const b = budgetOf(pl, "M1");
  assert.equal(b.added, 3);
  const expected = "budget 4 · planned 4 · added 3 (fix 1, scope 2)";
  assert.ok(renderState(pl).split("\n").includes(`- ${expected}`), renderState(pl));
  assert.ok(renderMirror(pl).split("\n").includes(expected), renderMirror(pl));
  assert.ok(sessionContext(pl).split("\n").includes(expected));
  const md = renderReport({ plan: pl, files: listRepoFiles(p.root), read: (f) => readFileSync(join(p.root, f), "utf8") }, "M1");
  const sec = md.split("\n## ").find((s) => s.startsWith("Budget"));
  assert.ok(sec, md);
  assert.ok(sec.includes(expected));
  assert.ok(sec.includes("| T-M1-05 | scope |") && sec.includes("| T-M1-07 | fix |"), sec);
  assert.ok(/ · continue · "go on"/.test(sec), sec);
  const none = await planRepo({ cards: cards(1) });
  const text = renderReport({ plan: plan(none), files: [], read: () => "" }, "M1");
  assert.ok(text.includes("no budget") && text.includes("no card was added after Go"));
});

test("PROG-AC-04 the self-fix draft carries added: self-fix and BUDGET_LIMITS are data", async () => {
  assert.deepEqual(Object.keys(BUDGET_LIMITS).sort(), ["minStep", "share"]);
  assert.equal(askStep(1), BUDGET_LIMITS.minStep);
  assert.equal(askStep(100), Math.ceil(BUDGET_LIMITS.share * 100));
  const p = await planRepo({ cards: cards(1), config: { workflow: { selfFix: "on" } } });
  const drafts = renderDrafts({ ...plan(p), friction: { entries: [{ id: "F-001", status: "open", kind: "command-failed", area: "a", date: "2026-03-04", summary: "s", evidence: "e", card: "-", closes: [] }], issues: [] } });
  assert.ok(drafts.some((d) => d.includes("self_fix: F-001\nadded: self-fix\n")), drafts.join("\n"));
});

test("PROG-AC-04 a planned milestone with side cards shows its budget line in STATE.md, the mirror and the session summary — with a budget and without", async () => {
  const mk = async (budget) => {
    const p = await planRepo({ cards: cards(1), extra: [{ id: "M2", status: "planned", cards: ["T-M2-01", "T-M2-02"], sideCards: ["T-M2-01"] }] });
    for (const id of ["T-M2-01", "T-M2-02"]) write(p.root, `docs/plan/tasks/M2/${id}.md`, readFileSync(join(p.root, "docs/plan/tasks/M1/T-M1-01.md"), "utf8").replaceAll("M1", "M2").replace("T-M2-01", id).replace("src/**", `s${id}/**`));
    if (budget) write(p.root, "docs/plan/milestones/M2.md", readFileSync(join(p.root, "docs/plan/milestones/M2.md"), "utf8").replace("status: planned\n", `status: planned\nbudget: ${budget}\n`));
    commitAll(p.root, "m2");
    return plan(p);
  };
  const without = await mk(0);
  assert.deepEqual(without.issues, []);
  assert.ok(renderState(without).split("\n").filter((l) => l === "- no budget").length === 2, "active and side block both say no budget");
  assert.ok(renderMirror(without).split("\n").filter((l) => l === "no budget" || l === "M2: no budget").length === 2);
  assert.ok(sessionContext(without).split("\n").includes("M2: no budget"));
  const withIt = await mk(2);
  assert.deepEqual(withIt.issues, []);
  const line = "budget 2 · planned 2 · added 0";
  assert.ok(renderState(withIt).split("\n").includes(`- ${line}`));
  assert.ok(renderMirror(withIt).split("\n").includes(`M2: ${line}`));
  assert.ok(sessionContext(withIt).split("\n").includes(`M2: ${line}`));
});

test("PROG-AC-01 a card whose added is a list is a plan issue", async () => {
  const p = await planRepo({ cards: cards(1) });
  write(p.root, "docs/plan/tasks/M1/T-M1-01.md", readFileSync(join(p.root, "docs/plan/tasks/M1/T-M1-01.md"), "utf8").replace("size: M\n", "size: M\nadded:\n  - scope\n"));
  assert.ok(plan(p).issues.some((i) => i.includes("added must be one of")), plan(p).issues.join("\n"));
});
