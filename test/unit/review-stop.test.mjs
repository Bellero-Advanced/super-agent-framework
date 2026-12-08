import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, fakeCtx, lib, planRepo, write, card } from "../helpers.mjs";

const rv = await lib("reviews.mjs");
const ap = await lib("approvals.mjs");
const task = await lib("task.mjs");
const { loadConfig } = await lib("config.mjs");
const { loadPlan, sessionContext } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
after(cleanup);

const CARDS = [{ id: "T-M1-01", touch: ["src/**"] }];
const START = Date.parse("2026-03-04T10:00:00.000Z");
const LANES = { workflow: { lanes: { code: 2, main: 1 } } };
const FAILS = rv.REVIEW_STOP.fails;

/** A clock that moves one minute per call, so "newer than the last failed round" is decidable. */
function ctxOf(root, config) {
  let n = 0;
  const lines = [];
  const ctx = fakeCtx(root, config, { now: () => new Date(START + 60000 * n++), log: (l) => lines.push(l) });
  return { ctx, lines };
}
const evidence = (root, id) => JSON.parse(readFileSync(join(root, task.evidencePath(id)), "utf8"));
const rounds = (root, id) => rv.readReviews(root, id).rounds;
const planOf = (root, config) => loadPlan(root, config);

/** A started main-folder card that passed verify and then failed `fails` review rounds (each followed by a passing verify, except the last). */
async function failedCard(fails) {
  const { root, config } = await planRepo({ cards: CARDS });
  const { ctx, lines } = ctxOf(root, config);
  task.startCard(ctx, "T-M1-01");
  write(root, "src/a.ts", "a\n");
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  for (let i = 0; i < fails; i++) {
    rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"] });
    if (i < fails - 1) assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  }
  return { root, config, ctx, lines };
}

test("STOP-AC-01 the fail that reaches the limit prints the held text; review, verify are refused, nothing is counted", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  const { ctx, lines } = ctxOf(root, config);
  task.startCard(ctx, "T-M1-01");
  write(root, "src/a.ts", "a\n");
  await task.verifyCard(ctx, "T-M1-01");
  for (let i = 0; i < FAILS - 1; i++) {
    rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"] });
    assert.equal(lines.filter((l) => l.includes("is held")).length, 0, "not held before the limit");
    await task.verifyCard(ctx, "T-M1-01");
  }
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"] });
  const held = lines.find((l) => l.includes("is held"));
  assert.ok(held, lines.join("\n"));
  assert.ok(held.startsWith(`■ T-M1-01 is held: ${FAILS} review rounds failed (spec-mismatch) — do not start another round.`), held);
  for (const word of ["more", "accept", "defer", "cut"]) assert.ok(held.includes(word), word);
  assert.ok(held.includes("task:approve T-M1-01 --stop <pick> --said") || held.includes("task approve T-M1-01 --stop <pick> --said"), held);
  const before = { attempts: evidence(root, "T-M1-01").attempts, rounds: rounds(root, "T-M1-01").length };
  assert.throws(() => rv.recordReview(ctx, "T-M1-01", "pass"), (e) => e instanceof task.TaskError && e.message.includes("is held"));
  await assert.rejects(task.verifyCard(ctx, "T-M1-01"), (e) => e instanceof task.TaskError && e.message.includes("is held"));
  assert.deepEqual({ attempts: evidence(root, "T-M1-01").attempts, rounds: rounds(root, "T-M1-01").length }, before, "no attempt, no round");
  assert.equal(rv.listRounds(ctx, "T-M1-01").length, before.rounds, "the rounds are still listed");
});

test("STOP-AC-02 after --stop more verify runs; the next failed round holds the card again", async () => {
  const { root, config, ctx, lines } = await failedCard(FAILS);
  ap.recordApproval(ctx, "T-M1-01", { kinds: { stop: "more" }, said: "one more" });
  assert.equal(rv.isHeld(rounds(root, "T-M1-01"), planOf(root, config).approvals, "T-M1-01"), false);
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done");
  const seen = lines.length;
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
  assert.ok(lines.slice(seen).some((l) => l.includes("is held") && l.includes(`${FAILS + 1} review rounds failed`)), lines.slice(seen).join("\n"));
  assert.equal(rv.isHeld(rounds(root, "T-M1-01"), planOf(root, config).approvals, "T-M1-01"), true);
});

test("STOP-AC-03 after --stop accept verify passes without another round and the report says owner accepted", async () => {
  const { root, config, ctx } = await failedCard(FAILS);
  ap.recordApproval(ctx, "T-M1-01", { kinds: { stop: "accept" }, said: "good enough" });
  const ev = await task.verifyCard(ctx, "T-M1-01");
  assert.equal(ev.status, "done");
  assert.equal(rounds(root, "T-M1-01").length, FAILS, "no new round");
  const md = renderReport({ plan: planOf(root, config), files: listRepoFiles(root), read: (rel) => readFileSync(join(root, rel), "utf8") }, "M1");
  const row = md.split("\n").find((l) => l.startsWith("| T-M1-01 "));
  assert.ok(row.includes(`${FAILS} (${FAILS} fail) · owner accepted |`), row);
});

test("STOP-AC-04 a held lane card is refused by task:merge with exit 3; after defer the text names defer and task:abandon", async () => {
  const { root, config } = await planRepo({ config: LANES, cards: CARDS });
  const { ctx } = ctxOf(root, config);
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.ts", "a\n");
  assert.equal((await task.verifyCard(fakeCtx(lane, loadConfig(lane)), "T-M1-01")).status, "done");
  commitAll(lane, "T-M1-01 work");
  for (let i = 0; i < FAILS; i++) rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["spec-mismatch"] });
  commitAll(root, "reviews");
  const refused = await task.mergeCard(ctx, "T-M1-01", { checks: [] }).then(
    () => null,
    (e) => e,
  );
  assert.ok(refused instanceof task.MergeStop, String(refused));
  assert.equal(refused.exitCode, 3);
  assert.ok(refused.message.includes("is held"), refused.message);
  ap.recordApproval(ctx, "T-M1-01", { kinds: { stop: "defer" }, said: "later" });
  commitAll(root, "answer");
  const again = await task.mergeCard(ctx, "T-M1-01", { checks: [] }).then(
    () => null,
    (e) => e,
  );
  assert.equal(again?.exitCode, 3);
  assert.ok(/the owner chose defer/.test(again.message) && /task:abandon|task abandon/.test(again.message), again?.message);
});

/** A card file with the given extra frontmatter line and body. */
function tasteCard(id, front, body = "") {
  const base = card({ id }).replace("role: implementer\n", `role: implementer\n${front}`);
  return `${base}${body}`;
}
const list = (n) => Array.from({ length: n }, (_, i) => `- option ${i + 1}`).join("\n");

test("STOP-AC-05 taste cards need Options with the allowed count; a bad taste value is an issue", async () => {
  const { min, max } = rv.TASTE_LIMITS;
  const { root, config } = await planRepo({ cards: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `T-M1-0${n}`, touch: ["src/**"] })) });
  const want = (id) => `docs/plan/tasks/M1/${id}.md: a taste card needs "## Options" with ${min}–${max} options shown side by side`;
  const put = (n, text) => write(root, `docs/plan/tasks/M1/T-M1-0${n}.md`, text);
  put(1, tasteCard("T-M1-01", "taste: true\n")); // no section
  put(2, tasteCard("T-M1-02", "taste: true\n", `\n## Options\n\n${list(min - 1)}\n`)); // too few
  put(3, tasteCard("T-M1-03", "taste: true\n", `\n## Options\n\n${list(max + 1)}\n`)); // too many
  put(4, tasteCard("T-M1-04", 'taste: "yes"\n'));
  put(5, tasteCard("T-M1-05", "taste: true\n", `\n## Options\n\n${list(min)}\n`)); // fine
  put(6, tasteCard("T-M1-06", "taste: true\n", `\n## ตัวเลือก\n\n${list(max)}\n`)); // Thai heading, fine
  put(7, tasteCard("T-M1-07", "taste: true\n", `\n## Options\n\n\`\`\`\n${list(max + 2)}\n\`\`\`\n${list(min - 1)}\n`)); // the fence is not counted → too few
  const issues = planOf(root, config).issues;
  assert.deepEqual(
    issues.filter((i) => i.includes("taste")),
    [want("T-M1-01"), want("T-M1-02"), want("T-M1-03"), "docs/plan/tasks/M1/T-M1-04.md: taste must be true or false", want("T-M1-07")],
  );
});

test("STOP-AC-05 task:start of a taste card prints the taste line", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  write(root, "docs/plan/tasks/M1/T-M1-01.md", tasteCard("T-M1-01", "taste: true\n", `\n## Options\n\n${list(rv.TASTE_LIMITS.min)}\n`));
  commitAll(root, "taste");
  const { ctx, lines } = ctxOf(root, config);
  task.startCard(ctx, "T-M1-01");
  assert.ok(lines.some((l) => l.startsWith("taste card — show the options side by side and record the owner's pick with") && l.includes("--files … --pick …")), lines.join("\n"));
});

test("STOP-AC-06 the session summary shows one line per held card; after --stop more it is gone", async () => {
  const { root, config, ctx } = await failedCard(FAILS);
  const line = "⚠ T-M1-01 held after " + FAILS + " failed reviews — ask the owner: more · accept · defer · cut";
  const lines = sessionContext(planOf(root, config)).split("\n");
  assert.equal(lines.filter((l) => l === line).length, 1, lines.join("\n"));
  ap.recordApproval(ctx, "T-M1-01", { kinds: { stop: "more" }, said: "again" });
  assert.ok(!sessionContext(planOf(root, config)).includes("held after"));
});

test("STOP-AC-06 a done card is never held, whatever its old rounds were and without an answer", async () => {
  const { root, config } = await failedCard(FAILS);
  const ev = evidence(root, "T-M1-01");
  task.writeJson(root, task.evidencePath("T-M1-01"), { ...ev, status: "done" });
  const plan = planOf(root, config);
  assert.equal(rv.isHeld(rounds(root, "T-M1-01"), plan.approvals, "T-M1-01"), true, "the rounds alone would hold it");
  assert.equal(rv.cardHeld(plan, "T-M1-01"), false);
  assert.equal(rv.stopRefusal(plan, "T-M1-01"), null);
  assert.ok(!sessionContext(plan).includes("held after"));
});

test("STOP-AC-01 an unreadable reviews file makes verify refuse the card instead of reading it as not held", async () => {
  const { root, config, ctx } = await failedCard(1);
  write(root, rv.reviewsPath("T-M1-01"), "{ not json");
  await assert.rejects(task.verifyCard(ctx, "T-M1-01"), (e) => e instanceof task.TaskError && e.message.includes(rv.reviewsPath("T-M1-01")) && e.message.includes("cannot be counted"));
  assert.equal(evidence(root, "T-M1-01").attempts, 1, "no attempt counted");
  assert.ok(planOf(root, config).issues.length === 0, "not a plan issue");
});
