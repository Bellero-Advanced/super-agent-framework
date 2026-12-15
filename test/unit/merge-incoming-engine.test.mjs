import assert from "node:assert/strict";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Spec merge-allowed rules 7-12: the incoming engine judges its own rules. */
const task = await lib("task.mjs");
const { loadConfig } = await lib("config.mjs");
after(cleanup);

const KIT = join(REPO, "kit", "tools-saf");
const read = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const edit = (dir, rel, from, to) => {
  const text = read(dir, rel);
  assert.ok(text.includes(from), `${rel} holds the text to change`);
  write(dir, rel, text.replace(from, to));
};
const refused = (e, ...names) => {
  assert.equal(e.exitCode, 3);
  assert.match(e.message, /changed after verification/);
  for (const n of names) assert.ok(e.message.includes(n), `${n} named`);
  return true;
};

/** A temp project whose engine is a copy of kit/tools-saf in tools/saf/, with a lane open on T-M1-01. */
async function engineLane({ touch = ["tools/saf/**"], extra = [] } = {}) {
  const { root, config } = await planRepo({
    config: { workflow: { lanes: { code: 2, main: 1 } } },
    cards: [{ id: "T-M1-01", touch }],
    extra,
  });
  cpSync(KIT, join(root, "tools", "saf"), { recursive: true });
  commitAll(root, "engine");
  const logged = [];
  const ctx = fakeCtx(root, config, { log: (l) => logged.push(l) });
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  return { root, ctx, logged, lane: join(root, ev.worktree) };
}

const verify = async (lane) => {
  const v = await task.verifyCard(fakeCtx(lane, loadConfig(lane)), "T-M1-01");
  assert.equal(v.status, "done", JSON.stringify(v.verified?.commands));
};

const ALWAYS = '".saf/memory/**", FRICTION_FILE';

test("MALLOW-AC-04 a path only the branch's engine always allows merges in one step", async () => {
  const { root, ctx, lane } = await engineLane();
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "docs/plan/extra.md", "extra\n");
  commitAll(lane, "extra");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.ok(git(root, "ls-files").split("\n").includes("docs/plan/extra.md"));
});

// the smallest real plan rule to relax: "at most one milestone may be status: active" (plan.mjs validatePlan), as the raised side-milestone cap of E15
test("MALLOW-AC-05 a plan rule only the branch's engine relaxes is checked by the merged engine", async () => {
  const { root, ctx, lane } = await engineLane({ touch: ["tools/saf/**", "docs/plan/milestones/**"], extra: [{ id: "M2", status: "planned", cards: [] }] });
  edit(lane, "tools/saf/lib/plan.mjs", "if (active.length > 1)", "if (active.length > 2)");
  edit(lane, "docs/plan/milestones/M2.md", "status: planned", "status: active");
  // the lane verifies with its own engine: the main engine would already refuse two active milestones
  const laneTask = await import(pathToFileURL(join(lane, "tools", "saf", "lib", "task.mjs")).href);
  const laneConfig = await import(pathToFileURL(join(lane, "tools", "saf", "lib", "config.mjs")).href);
  const v = await laneTask.verifyCard(fakeCtx(lane, laneConfig.loadConfig(lane)), "T-M1-01");
  assert.equal(v.status, "done", JSON.stringify(v.verified?.commands));
  commitAll(lane, "T-M1-01 work");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.match(read(root, "docs/plan/milestones/M2.md"), /status: active/);
});

test("MALLOW-AC-06 an engine that cannot list its allowed paths adds none and the merge says why", async () => {
  const { root, ctx, logged, lane } = await engineLane();
  edit(lane, "tools/saf/lib/plan.mjs", ALWAYS, '".saf/memory/**", "docs/plan/extra.md", FRICTION_FILE');
  write(lane, "tools/saf/bin/saf.mjs", `if (process.argv[2] === "internal") process.exit(1);\n${read(lane, "tools/saf/bin/saf.mjs")}`);
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  write(lane, "docs/plan/extra.md", "extra\n");
  commitAll(lane, "extra");
  await assert.rejects(task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => refused(e, "docs/plan/extra.md"));
  const warnings = logged.filter((l) => /always-allowed/.test(l));
  assert.equal(warnings.length, 1, `one warning line: ${JSON.stringify(logged)}`);
  assert.match(warnings[0], /exit 1/);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("MALLOW-AC-07 a branch that changes no engine file starts no child process", async () => {
  const { root, config } = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }] });
  const calls = [];
  const ctx = fakeCtx(root, config, { engineChild: (...args) => (calls.push(args), { status: 0, stdout: "[]", stderr: "" }) });
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.ts", "a\n");
  await verify(lane);
  commitAll(lane, "T-M1-01 work");
  await task.mergeCard(ctx, "T-M1-01", { checks: [] });
  assert.equal(calls.length, 0);
  assert.match(git(root, "log", "-1", "--format=%s"), /merge\(M1\): T-M1-01/);
  assert.ok(git(root, "ls-files").split("\n").includes("src/a.ts"));
});

test("B-110 the refusal for a broken plan lists the first five problems and counts the rest", async () => {
  const broken = [2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `T-M1-0${n}`, depends: ["T-M1-99"] }));
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }, ...broken] });
  await assert.rejects(task.mergeCard(fakeCtx(root, config), "T-M1-01", { checks: [] }), (e) => {
    assert.equal(e.exitCode, 3);
    assert.match(e.message, /the plan has 7 problem\(s\)/);
    for (const n of [2, 3, 4, 5, 6]) assert.ok(e.message.includes(`T-M1-0${n}.md`), `T-M1-0${n} listed`);
    assert.ok(!e.message.includes("T-M1-07.md"), "the sixth problem is counted, not listed");
    assert.match(e.message, /…and 2 more/);
    return true;
  });
});
