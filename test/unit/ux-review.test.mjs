import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, gitRepo, lib, planRepo, write } from "../helpers.mjs";

const rv = await lib("reviews.mjs");
const task = await lib("task.mjs");
const { generate } = await lib("generate.mjs");
const { ROLE_LIBRARY } = await lib("config.mjs");
const { REVIEW_PAGES } = await lib("design.mjs");
const { loadPlan } = await lib("plan.mjs");
const { parseReviewFile } = await lib("design.mjs");
const { renderReport } = await lib("report.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const read = (root, f) => readFileSync(join(root, f), "utf8");
const ID = "T-M1-01";
const PAGE = `docs/design/reviews/${ID}.md`;
const AXES = REVIEW_PAGES.ux.axes;

/** A review file for a card: every axis passes, or the named axis fails (the verdict follows, unless overridden). */
function reviewFile({ card = ID, failing = null, verdict } = {}) {
  const rows = AXES.map((a) => `| ${a} | ${a === failing ? "fail" : "pass"} | fine |`).join("\n");
  return `---\ncard: ${card}\nkind: ux\nsubject: build\nverdict: ${verdict ?? (failing ? "fail" : "pass")}\n---\n\n# review\n\n## Axes\n\n| axis | result | words |\n|---|---|---|\n${rows}\n\n## Images\n\nnone\n\n## Findings\n\nnone\n`;
}

async function verified(extra = []) {
  const { root, config } = await planRepo({ cards: [{ id: ID, touch: ["src/**"] }, { id: "T-M1-02", touch: ["lib/**"] }, ...extra] });
  const ctx = fakeCtx(root, config, { now: () => new Date("2026-03-04T10:00:00.000Z"), parseReviewFile });
  task.startCard(ctx, ID);
  write(root, "src/a.ts", "a\n");
  assert.equal((await task.verifyCard(ctx, ID)).status, "done");
  return { root, config, ctx };
}
const rounds = (root) => rv.readReviews(root, ID).rounds;

test("UXL-AC-01 setup with both roles writes the two agent files with the rules, and choices explains each in en and th", () => {
  assert.deepEqual({ ...ROLE_LIBRARY["ux-reviewer"], summary: "" }, { core: false, tier: "planner", lane: "main", effort: "high", tools: "Read, Grep, Glob, Write, Bash", summary: "" });
  const root = gitRepo();
  generate(root, { people: { docLanguage: "en" }, stack: { packageManager: "npm" }, roles: { enabled: ["uxui-producer", "ux-reviewer"] } });
  const producer = read(root, ".claude/agents/uxui-producer.md").toLowerCase();
  const reviewer = read(root, ".claude/agents/ux-reviewer.md");
  assert.ok(producer.includes("task:mocks") && producer.includes("never edit product code"));
  assert.match(reviewer, /^tools: Read, Grep, Glob, Write, Bash$/m);
  const lower = reviewer.toLowerCase();
  for (const needle of ["never edit product code or mocks", "docs/design/reviews", "REVIEW_PAGES.ux", "pass rule", "@axe-core/playwright", "only when the project has it", "manual", "task:page", "--axis ux --page", "review backlog", "separate from", "no pick yet", "blocking", "24 × 24", "focus", "keyboard", "contrast", "token", "loading · empty · error · success · disabled"])
    assert.ok(lower.includes(needle.toLowerCase()), needle);
  assert.ok(!reviewer.includes("{{"), "every placeholder is filled");
  for (const lang of ["en", "th"]) {
    const out = cli(root, "choices", "--group", "5", "--lang", lang).stdout;
    for (const role of ["uxui-producer", "ux-reviewer"]) assert.ok(out.includes(role), `${role} explained in ${lang}`);
  }
  assert.match(cli(root, "choices", "--group", "5", "--lang", "th").stdout, /ux-reviewer[^\n]*[฀-๿]/);
});

test("UXL-AC-01 the implementer template, the ui-frontend skill and the /saf commands carry the picked-option rule and the UX loop", () => {
  const kit = (...p) => readFileSync(join(REPO, "kit", "tools-saf", "templates", ...p), "utf8");
  for (const f of [kit("agents", "implementer.md"), kit("skills", "ui-frontend", "SKILL.md")]) assert.match(f, /outranks/);
  for (const lang of ["en", "th"]) assert.match(kit(lang, "commands", "saf.md"), /ux-reviewer/);
});

test("UXL-AC-10 a ux pass with its page stores axis and page, the listing shows them, and an old round lists as spec", async () => {
  const { root, ctx } = await verified();
  write(root, PAGE, reviewFile());
  const old = rv.recordReview(ctx, ID, "pass");
  assert.equal(old.round, 1);
  const file = rv.reviewsPath(ID);
  const text = JSON.parse(read(root, file));
  delete text.rounds[0].axis; // a round written before this card has no axis
  write(root, file, JSON.stringify(text));
  const got = rv.recordReview(ctx, ID, "pass", { axis: "ux", page: PAGE });
  assert.equal(got.round, 2);
  const [, r] = rounds(root);
  assert.deepEqual([r.axis, r.page], ["ux", PAGE]);
  const lines = cli(root, "task", "review", ID).stdout.split("\n");
  assert.match(lines[0], /^round 1 · pass · spec · /);
  assert.match(lines[1], new RegExp(`^round 2 · pass · ux · .*${PAGE}`));
  const c = cli(root, "task", "review", ID, "pass", "--axis", "ux", "--page", PAGE);
  assert.equal(c.status, 0, c.stderr);
  assert.deepEqual(rounds(root)[2].page, PAGE);
});

test("UXL-AC-10 the report shows the axis of the rounds", async () => {
  const { root, config, ctx } = await verified();
  write(root, PAGE, reviewFile());
  rv.recordReview(ctx, ID, "pass", { axis: "ux", page: PAGE });
  const plan = loadPlan(root, config);
  const md = renderReport({ plan, files: [rv.reviewsPath(ID)], read: (f) => read(root, f) }, "M1");
  assert.match(md, /ux 1/);
  assert.ok(md.includes(`page ${PAGE}`), "the page path is in the review cell");
});

test("UXL-AC-11 a pass with a failing page, an unknown axis, another card's page, a missing page are each refused and nothing is written", async () => {
  const { root, ctx } = await verified();
  write(root, PAGE, reviewFile({ failing: "states" }));
  write(root, "docs/design/reviews/T-M1-02.md", reviewFile({ card: "T-M1-02" }));
  write(root, "docs/design/reviews/liar.md", reviewFile({ failing: "states", verdict: "pass" }));
  const refused = (result, opts, re) => {
    assert.throws(() => rv.recordReview(ctx, ID, result, { kinds: result === "fail" ? ["ux"] : [], ...opts }), re);
    assert.deepEqual(rounds(root), []);
  };
  refused("pass", { axis: "ux", page: PAGE }, /fail/);
  refused("pass", { axis: "design" }, /axis/);
  refused("pass", { axis: "ux", page: "docs/design/reviews/T-M1-02.md" }, /T-M1-02/);
  refused("pass", { axis: "ux", page: "docs/design/reviews/none.md" }, /none\.md/);
  refused("pass", { axis: "ux", page: "docs/design/reviews/liar.md" }, /verdict/);
  refused("fail", { axis: "ux", page: "docs/design/reviews/T-M1-02.md" }, /T-M1-02/);
  refused("fail", { axis: "ux", page: "docs/design/reviews/liar.md" }, /verdict/);
  const r = cli(root, "task", "review", ID, "pass", "--axis", "design");
  assert.equal(r.status, 1);
  assert.deepEqual(rounds(root), []);
  const ok = rv.recordReview(ctx, ID, "fail", { axis: "ux", page: PAGE, kinds: ["ux"] });
  assert.equal(ok.round, 1, "a failing page with a fail result is accepted");
});

test("UXL-AC-12 a ux fail after a spec fail holds the card (the stop rule counts every axis)", async () => {
  const { root, config, ctx } = await verified();
  rv.recordReview(ctx, ID, "fail", { kinds: ["spec-mismatch"] });
  write(root, "src/b.ts", "b\n");
  await task.verifyCard(ctx, ID);
  rv.recordReview(ctx, ID, "fail", { axis: "ux", kinds: ["ux"] });
  const plan = loadPlan(root, config);
  assert.equal(rv.isHeld(rounds(root), plan.approvals, ID), true);
  assert.equal(rv.stopState(rounds(root), plan.approvals, ID), "held");
});

test("REVIEW_KINDS has ux, REVIEW_AXES has spec and ux, and the usage line prints the descriptions of the kinds (B-011)", async () => {
  assert.deepEqual(Object.keys(rv.REVIEW_AXES), ["spec", "ux"]);
  assert.match(rv.REVIEW_KINDS.ux, /UX review/);
  const { root } = await verified();
  const r = cli(root, "task", "review");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--axis <spec\|ux>/);
  assert.match(r.stderr, /--page <file>/);
  assert.ok(r.stderr.includes(rv.REVIEW_KINDS.ux), "the description of a kind is printed");
});

test("B-012 recordReview refuses when the lane on the branch evidence differs from the main evidence, and writes no rounds file", async () => {
  const { root, config } = await planRepo({ cards: [{ id: ID, touch: ["src/**"] }] });
  const ctx = fakeCtx(root, config, { now: () => new Date("2026-03-04T10:00:00.000Z"), parseReviewFile });
  const ev = task.startCard(ctx, ID, { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.ts", "1\n");
  await task.verifyCard(fakeCtx(lane, config), ID);
  const file = join(lane, task.evidencePath(ID));
  const onBranch = JSON.parse(readFileSync(file, "utf8"));
  onBranch.lane = 2;
  writeFileSync(file, `${JSON.stringify(onBranch, null, 2)}\n`);
  commitAll(lane, `${ID} work`);
  assert.throws(() => rv.recordReview(ctx, ID, "pass"), /lane 2.*lane 1/);
  assert.equal(existsSync(join(root, rv.reviewsPath(ID))), false);
});

test("B-014 B-015 INDEX has the UX/UI loop and review rows; the Commands block lists the review forms and flags", () => {
  const index = read(REPO, "docs/INDEX.md");
  assert.match(index, /UX\/UI loop[^\n]*card-lifecycle[^\n]*ux-loop/);
  assert.match(index, /Review rounds[^\n]*review-rounds/i);
  for (const f of ["CLAUDE.md", "kit/tools-saf/templates/en/CLAUDE.template.md", "kit/tools-saf/templates/th/CLAUDE.template.md"]) {
    const t = read(REPO, f);
    assert.ok(/lists the rounds|แสดงรายการรอบ/.test(t), `${f}: the listing form`);
    assert.ok(t.includes("--axis <spec|ux>") && t.includes("--page <file>"), `${f}: the new flags`);
  }
  assert.match(read(REPO, "docs/card-lifecycle.md"), /## UX\/UI loop/);
  assert.match(read(REPO, "docs/roles.md"), /\| `ux-reviewer` \|/);
});
