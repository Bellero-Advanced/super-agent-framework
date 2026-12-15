import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** The slice gate does not count self-fix cards (docs/specs/owner-progress.md rule 10, scenario PROG-AC-09). */
const { loadPlan, sliceOf } = await lib("plan.mjs");
const task = await lib("task.mjs");
after(cleanup);

const ids = ["T-M1-01", "T-M1-02", "T-M1-03", "T-M1-04"];

async function repo() {
  const p = await planRepo({ cards: ids.map((id, i) => ({ id, touch: [`d${i + 1}/**`] })) });
  const cardFile = "docs/plan/tasks/M1/T-M1-01.md";
  write(p.root, cardFile, readFileSync(join(p.root, cardFile), "utf8").replace("role: implementer\n", "role: implementer\nadded: self-fix\n"));
  const f = "docs/plan/milestones/M1.md";
  const src = readFileSync(join(p.root, f), "utf8").replace(/\r\n/g, "\n");
  const [head, rest] = src.split(/\n---\n/);
  write(p.root, f, `${head.replace(/^gates:[\s\S]*$/m, "")}\ngates:\n  - id: look\n    text: the owner saw it\n    slice: 2\n---\n${rest}`);
  commitAll(p.root, "shape");
  return p;
}
const finish = async (p, id) => {
  const ctx = fakeCtx(p.root, p.config);
  task.startCard(ctx, id);
  assert.equal((await task.verifyCard(ctx, id)).status, "done");
  commitAll(p.root, `done ${id}`);
};

test("PROG-AC-09 slice 2 with one self-fix and one other card done: the third card starts; with two counted cards done a start is refused", async () => {
  const p = await repo();
  await finish(p, "T-M1-01");
  await finish(p, "T-M1-02");
  assert.equal(sliceOf(loadPlan(p.root, p.config), "M1").done, 1, "the self-fix card is not counted");
  assert.equal(task.startCard(fakeCtx(p.root, p.config), "T-M1-03").status, "in_progress");
  assert.equal((await task.verifyCard(fakeCtx(p.root, p.config), "T-M1-03")).status, "done");
  commitAll(p.root, "done T-M1-03");
  assert.throws(() => task.startCard(fakeCtx(p.root, p.config), "T-M1-04"), (e) => e.message.includes("slice gate look: 2 cards are done"));
});
