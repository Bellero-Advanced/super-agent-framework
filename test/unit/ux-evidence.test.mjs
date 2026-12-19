import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

const { REVIEW_PAGES } = await lib("design.mjs");
const { FRICTION_FILE, parseFriction } = await lib("friction.mjs");
const { MIRROR_FILE, STATE_FILE } = await lib("plan.mjs");
const { readReviews, reviewsPath } = await lib("reviews.mjs");
const { evidencePath, startCard, verifyCard } = await lib("task.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const ID = "T-M1-01";
const ART_PAGE = "docs/design/reviews/ux-evidence.md";
const UX_PAGE = "docs/design/reviews/build-review.md";
const read = (root, file) => readFileSync(join(root, file), "utf8");

function reviewPage(kind, verdict) {
  const rows = REVIEW_PAGES[kind].axes.map((axis, i) =>
    `| ${axis} | ${i === 0 ? verdict : "pass"} | checked |`).join("\n");
  return `---
card: ${ID}
kind: ${kind}
subject: build
verdict: ${verdict}
---

## Axes

| Axis | Result | Words |
|---|---|---|
${rows}

## Images

none

## Findings

none
`;
}

async function verified(verdict) {
  const { root, config } = await planRepo({ cards: [{ id: ID, touch: ["src/**"] }] });
  const ctx = fakeCtx(root, config);
  startCard(ctx, ID);
  write(root, "src/screen.mjs", "export const title = 'Home';\n");
  assert.equal((await verifyCard(ctx, ID)).status, "done");
  write(root, ART_PAGE, reviewPage("art", verdict));
  write(root, UX_PAGE, reviewPage("ux", verdict));
  return root;
}

function review(root, verdict, page, ...options) {
  const command = ["task", "review", ID, verdict, "--page", page, ...options];
  return spawnSync(process.execPath, [BIN, ...command], { cwd: root, encoding: "utf8" });
}

function snapshot(root) {
  return [reviewsPath(ID), FRICTION_FILE, evidencePath(ID), STATE_FILE, MIRROR_FILE]
    .map((file) => existsSync(join(root, file)) ? read(root, file) : null);
}

function assertArtRefused(t, root, verdict, ...options) {
  const before = snapshot(root);
  const refused = review(root, verdict, ART_PAGE, "--axis", "ux", ...options);
  assert.equal(refused.status, 1, refused.stderr || refused.stdout);
  assert.match(refused.stderr, /ux-evidence\.md.*kind art.*axis ux.*kind ux/);
  assert.deepEqual(snapshot(root), before);
  t.diagnostic(refused.stderr.trim());
}

test("UXEV-AC-01 a UX pass refuses matching art evidence and accepts a matching UX page", async (t) => {
  const root = await verified("pass");
  assertArtRefused(t, root, "pass");

  const accepted = review(root, "pass", UX_PAGE, "--axis", "ux");
  assert.equal(accepted.status, 0, accepted.stderr);
  const { rounds } = readReviews(root, ID);
  assert.equal(rounds.length, 1);
  const [round] = rounds;
  assert.deepEqual([round.result, round.axis, round.page], ["pass", "ux", UX_PAGE]);
});

test("UXEV-AC-02 a UX failure refuses matching art evidence before writes and logs a valid UX failure", async (t) => {
  const root = await verified("fail");
  const options = ["--kind", "framework,ux", "--area", "task:review"];
  assertArtRefused(t, root, "fail", ...options);

  const accepted = review(root, "fail", UX_PAGE, "--axis", "ux", ...options);
  assert.equal(accepted.status, 0, accepted.stderr);
  const { rounds } = readReviews(root, ID);
  assert.equal(rounds.length, 1);
  const [round] = rounds;
  assert.deepEqual([round.result, round.axis, round.page, round.kinds], ["fail", "ux", UX_PAGE, ["framework", "ux"]]);

  const { status, reviewFailed } = JSON.parse(read(root, evidencePath(ID)));
  assert.deepEqual([status, reviewFailed], ["failed", 1]);
  const { entries, issues } = parseFriction(read(root, FRICTION_FILE));
  assert.deepEqual(issues, []);
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.deepEqual([entry.card, entry.area, entry.summary], [ID, "task:review", `the ux review of ${ID} bounced on a gap in SAF`]);
});

test("the spec axis can still record an art page with a matching verdict", async () => {
  const root = await verified("pass");
  const accepted = review(root, "pass", ART_PAGE);
  assert.equal(accepted.status, 0, accepted.stderr);
  const { rounds: [round] } = readReviews(root, ID);
  assert.deepEqual([round.axis, round.page], ["spec", ART_PAGE]);
});
