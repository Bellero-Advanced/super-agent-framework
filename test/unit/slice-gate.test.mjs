import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { spawnSync } from "node:child_process";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** Slice gate and report lead (docs/specs/owner-progress.md rules 9-13, scenarios PROG-AC-05 to PROG-AC-07). */
const { loadPlan, sessionContext, renderState, renderMirror } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
const task = await lib("task.mjs");
after(cleanup);

const ids = (n) => Array.from({ length: n }, (_, i) => `T-M1-${String(i + 1).padStart(2, "0")}`);
const cards = (n) => ids(n).map((id, i) => ({ id, touch: [`d${i + 1}/**`] }));
const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const TEXT = "the owner saw the login screen";

/** Replace the `gates:` block (YAML lines) and add body sections of M1.md, then commit. */
function shape(root, { gates, body = "" }) {
  const f = "docs/plan/milestones/M1.md";
  const src = readFileSync(join(root, f), "utf8").replace(/\r\n/g, "\n");
  const [head, rest] = src.split(/\n---\n/);
  write(root, f, `${head.replace(/^gates:[\s\S]*$/m, "")}\n${gates}\n---\n${rest}${body}`);
  commitAll(root, "shape");
}
const slice = (k, id = "look") => `  - id: ${id}\n    text: ${TEXT}\n    slice: ${k}`;
const plan = (p) => loadPlan(p.root, p.config);
const cli = (p, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: p.root, encoding: "utf8" });
const finish = async (p, id) => {
  const ctx = fakeCtx(p.root, p.config);
  task.startCard(ctx, id);
  assert.equal((await task.verifyCard(ctx, id)).status, "done");
  commitAll(p.root, `done ${id}`);
};

test("PROG-AC-05 a slice gate with run, two slice gates and a slice above the card count are plan issues naming the gate", async () => {
  const p = await planRepo({ cards: cards(3) });
  shape(p.root, { gates: `gates:\n${slice(2)}\n    run:\n      - "true"` });
  assert.ok(plan(p).issues.some((i) => i.includes('gate "look" has slice and run')), plan(p).issues.join("\n"));
  shape(p.root, { gates: `gates:\n${slice(1, "a")}\n${slice(2, "b")}` });
  assert.ok(plan(p).issues.some((i) => i.includes("only one gate may have slice") && i.includes("a, b")), plan(p).issues.join("\n"));
  shape(p.root, { gates: `gates:\n${slice(9)}` });
  assert.ok(plan(p).issues.some((i) => i.includes('gate "look" slice is 9 but the milestone has 3 cards')), plan(p).issues.join("\n"));
  shape(p.root, { gates: `gates:\n${slice(0)}` });
  assert.ok(plan(p).issues.some((i) => i.includes('gate "look" slice must be a positive whole number')), plan(p).issues.join("\n"));
  shape(p.root, { gates: `gates:\n${slice(2)}` });
  assert.deepEqual(plan(p).issues, []);
});

test("PROG-AC-06 at slice cards done the milestone refuses every start with the rule-10 line until the owner's look is recorded", async () => {
  const p = await planRepo({ cards: cards(3) });
  shape(p.root, { gates: `gates:\n${slice(1)}` });
  assert.equal(task.startCard(fakeCtx(p.root, p.config), "T-M1-01").status, "in_progress", "no card done yet: starts");
  assert.equal((await task.verifyCard(fakeCtx(p.root, p.config), "T-M1-01")).status, "done");
  commitAll(p.root, "done");
  const line = `M1 slice gate look: 1 cards are done and the owner has not seen "${TEXT}" — show it to the owner, then record it with`;
  assert.ok(sessionContext(plan(p)).split("\n").some((l) => l.startsWith(`⚠ ${line}`) && l.includes('task approve M1 --slice look --said "…"')), sessionContext(plan(p)));
  assert.throws(() => task.startCard(fakeCtx(p.root, p.config), "T-M1-02"), (e) => e.message.startsWith(`✗ ${line}`));
  assert.equal(git(p.root, "status", "--porcelain", "-uall"), "", "nothing written");
  const ok = cli(p, "task", "approve", "M1", "--slice", "look", "--said", "seen");
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  commitAll(p.root, "approval");
  assert.ok(!sessionContext(plan(p)).includes("slice gate"));
  assert.equal(task.startCard(fakeCtx(p.root, p.config), "T-M1-02").status, "in_progress");
});

test("PROG-AC-07 the report opens with What the owner can see; verify records the slice gate as passed by approval 1; every view shows it as passed", async () => {
  const p = await planRepo({ cards: cards(1) });
  const body = "\n## Owner can see\n\n- the login screen on your own phone\n";
  shape(p.root, { gates: `gates:\n${slice(1)}`, body });
  await finish(p, "T-M1-01");
  const report = () => renderReport({ plan: plan(p), files: listRepoFiles(p.root), read: (f) => readFileSync(join(p.root, f), "utf8") }, "M1");
  assert.ok(report().includes("not seen yet — due after 1 cards"), report());
  assert.equal(cli(p, "task", "approve", "M1", "--slice", "look", "--said", "I saw it").status, 0);
  assert.equal(cli(p, "task", "approve", "T-M1-01", "--files", "docs/plan/milestones/M1.md", "--said", "files ok").status, 0);
  commitAll(p.root, "approvals");
  const md = report();
  const heads = md.split("\n").filter((l) => l.startsWith("## "));
  assert.equal(heads[0], "## What the owner can see", md);
  const sec = md.split("\n## ")[1];
  assert.ok(sec.includes("the login screen on your own phone"), sec);
  assert.ok(/Slice gate: seen \d{4}-\d{2}-\d{2} \d{2}:\d{2}: "I saw it"/.test(sec), sec);
  assert.ok(/ · slice · look · "I saw it"/.test(sec) && /· files · .*"files ok"/.test(sec), sec);
  assert.ok(md.indexOf("## What the owner can see") < md.indexOf("## Cards"));
  const run = await task.verifyMilestone(fakeCtx(p.root, p.config), "M1");
  const g = run.evidence.verified.gates.find((x) => x.id === "look");
  assert.deepEqual([g.pass, g.by], [true, "approval 1"]);
  assert.equal(run.pass, true);
  const row = (text) => text.split("\n").find((l) => l.startsWith("| look |"));
  assert.ok(row(report()).includes("✓"), row(report()));
  assert.ok(row(renderState(plan(p))).includes("✓"), renderState(plan(p)));
  assert.ok(/\[x\] look/.test(renderMirror(plan(p))), renderMirror(plan(p)));
});

test("PROG-AC-07 without the section the report says so; without the verify run the slice gate is a manual check", async () => {
  const p = await planRepo({ cards: cards(1) });
  shape(p.root, { gates: `gates:\n${slice(1)}` });
  const md = renderReport({ plan: plan(p), files: [], read: () => "" }, "M1");
  assert.ok(md.split("\n## ")[1].includes('the milestone file has no "Owner can see" section'), md);
  assert.ok(md.includes("| look | the owner saw the login screen | manual check |"), md);
  const run = await task.verifyMilestone(fakeCtx(p.root, p.config), "M1");
  assert.equal(run.evidence.verified.gates[0].pass, null);
});
