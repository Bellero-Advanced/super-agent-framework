import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

const ap = await lib("approvals.mjs");
const task = await lib("task.mjs");
const { loadPlan } = await lib("plan.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const CARDS = [{ id: "T-M1-01", touch: ["src/**"] }, { id: "T-M1-02", touch: ["lib/**"] }];
const AT = "2026-03-04T10:00:00.000Z";
const FILES = { "src/a.png": "a-v1\n", "docs/b.md": "b-v1\n" };
const sha256 = async (text) => (await import("node:crypto")).createHash("sha256").update(text).digest("hex");
const withNow = (root, config) => fakeCtx(root, config, { now: () => new Date(AT) });
const approvals = (root, target) => JSON.parse(readFileSync(join(root, ap.approvalsPath(target)), "utf8"));
const noFile = (root, target) => assert.equal(existsSync(join(root, ap.approvalsPath(target))), false, "no approvals file");

test("APPR-AC-01 two approvals are appended with the sha256 of the bytes, the pick, the words and head; nothing else changes", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  const ctx = withNow(root, config);
  const first = ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png", "docs/b.md"] }, said: "ok B", pick: "option B" });
  assert.equal(first.n, 1);
  assert.deepEqual(git(root, "status", "--porcelain", "-uall").split("\n"), [`?? ${ap.approvalsPath("M1")}`]);
  const second = ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png"] }, said: "again" });
  assert.equal(second.n, 2);
  const file = approvals(root, "M1");
  assert.equal(file.target, "M1");
  const [r1, r2] = file.records;
  assert.deepEqual([r1.n, r1.at, r1.kind, r1.said, r1.pick, r1.head], [1, AT, "files", "ok B", "option B", git(root, "rev-parse", "HEAD")]);
  assert.deepEqual(r1.files, { "src/a.png": await sha256("a-v1\n"), "docs/b.md": await sha256("b-v1\n") });
  assert.deepEqual([r2.n, r2.pick, Object.keys(r2.files)], [2, undefined, ["src/a.png"]]);
  assert.deepEqual(git(root, "status", "--porcelain", "-uall").split("\n"), [`?? ${ap.approvalsPath("M1")}`], "only the approvals file is new");
  assert.deepEqual(loadPlan(root, config).issues, [], "the approvals sub-folder is not card evidence");
  assert.equal(ap.latestPick(ap.readApprovals(root), "M1", "budget"), null);
  const out = cli(root, "task", "approve", "M1", "--said", "third", "--files", "docs/b.md");
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /approval #3/);
  assert.match(out.stdout, /git commit -m "chore\(plan\): approval M1 3" -- docs\/plan\/evidence\/approvals\/M1\.json/);
  assert.match(cli(root, "task", "approve", "M1").stdout, /#1 · files src\/a\.png, docs\/b\.md/);
});

test("APPR-AC-01 budget and stop picks are read back through latestPick", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  const ctx = withNow(root, config);
  ap.recordApproval(ctx, "M1", { kinds: { budget: "continue" }, said: "go on" });
  ap.recordApproval(ctx, "M1", { kinds: { budget: "split" }, said: "split it" });
  ap.recordApproval(ctx, "T-M1-01", { kinds: { stop: "accept" }, said: "fine" });
  const all = ap.readApprovals(root);
  assert.equal(ap.latestPick(all, "M1", "budget").pick, "split");
  assert.equal(ap.latestPick(all, "T-M1-01", "stop").pick, "accept");
});

test("APPR-AC-02 verify fails a card that changed an approved file before any command; a new approval lets it pass", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  const ctx = withNow(root, config);
  task.startCard(ctx, "T-M1-01");
  ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png"] }, said: "ok A" });
  write(root, "src/a.png", "a-v2\n");
  const lines = [];
  const logCtx = { ...ctx, log: (l) => lines.push(l) };
  const failed = await task.verifyCard(logCtx, "T-M1-01");
  assert.equal(failed.status, "failed");
  assert.deepEqual(failed.verified.approvals, [{ path: "src/a.png", target: "M1", n: 1 }]);
  assert.deepEqual(failed.verified.commands, [], "no command ran");
  assert.deepEqual(ctx.ran, []);
  assert.ok(lines.some((l) => l.includes('✗ src/a.png was approved by the owner (M1 #1, 2026-03-04: "ok A") and has changed — show the owner and record a new approval (') && l.includes("task approve M1 --files src/a.png")), lines.join("\n"));
  ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png"] }, said: "new ok" });
  const again = await task.verifyCard(ctx, "T-M1-01");
  assert.equal(again.status, "done");
  assert.equal(again.attempts, 2);
});

test("APPR-AC-02 a deleted approved file counts as changed; a file approved after the card started and not changed passes", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  const ctx = withNow(root, config);
  task.startCard(ctx, "T-M1-01");
  write(root, "src/new.ts", "n\n");
  ap.recordApproval(ctx, "T-M1-01", { kinds: { files: ["src/new.ts"] }, said: "fine" });
  assert.equal((await task.verifyCard(ctx, "T-M1-01")).status, "done", "approved after the start, not changed since");
  const fresh = await planRepo({ cards: CARDS, files: FILES });
  const c2 = withNow(fresh.root, fresh.config);
  task.startCard(c2, "T-M1-01");
  ap.recordApproval(c2, "M1", { kinds: { files: ["src/a.png"] }, said: "ok" });
  rmSync(join(fresh.root, "src/a.png"));
  const ev = await task.verifyCard(c2, "T-M1-01");
  assert.deepEqual(ev.verified.approvals.map((a) => a.path), ["src/a.png"]);
});

test("APPR-AC-02 task:merge refuses a lane card that changed a file approved on main after the lane opened", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  const ctx = withNow(root, config);
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.png", "a-v2\n");
  assert.equal((await task.verifyCard(fakeCtx(lane, config), "T-M1-01")).status, "done");
  commitAll(lane, "T-M1-01 work");
  ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png"] }, said: "keep v1" });
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "approval");
  await assert.rejects(() => task.mergeCard(ctx, "T-M1-01", { checks: [] }), (e) => e.exitCode === 3 && /src\/a\.png was approved by the owner \(M1 #1/.test(e.message));
});

test("APPR-AC-03 refusals exit 1 naming the cause and write no approvals file", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: { ...FILES }, gates: [{ id: "nogate", text: "a gate" }] });
  const ctx = withNow(root, config);
  mkdirSync(join(root, "adir"));
  const key = `sk-${"a1B2".repeat(12)}`;
  const refuse = (target, input, re) => {
    assert.throws(() => ap.recordApproval(ctx, target, input), re);
    noFile(root, target);
  };
  refuse("M9", { kinds: { files: ["src/a.png"] }, said: "x" }, /unknown target "M9"/);
  refuse("M1", { kinds: { files: ["src/a.png"] } }, /--said is required/);
  refuse("M1", { kinds: { files: ["src/a.png"] }, said: `my key ${key}` }, /looks like a secret/);
  refuse("M1", { kinds: { files: ["src/a.png"] }, said: "x", pick: `${key}` }, /--pick looks like a secret/);
  refuse("M1", { kinds: { files: ["../x"] }, said: "x" }, /must not contain \.\./);
  refuse("M1", { kinds: { files: ["adir"] }, said: "x" }, /not a regular file/);
  refuse("M1", { kinds: { files: ["src/none.png"] }, said: "x" }, /no such file/);
  refuse("M1", { kinds: { files: ["src/a.png"], budget: "cut" }, said: "x" }, /one kind/);
  refuse("M1", { kinds: {}, said: "x" }, /give one kind/);
  refuse("M1", { kinds: { budget: "maybe" }, said: "x" }, /one of continue, cut, split/);
  refuse("M1", { kinds: { slice: "missing" }, said: "x" }, /no gate "missing"/);
  refuse("M1", { kinds: { slice: "nogate" }, said: "x" }, /no slice:/);
  refuse("M1", { kinds: { stop: "more" }, said: "x" }, /recorded on a card/);
  refuse("T-M1-01", { kinds: { budget: "cut" }, said: "x" }, /recorded on a milestone/);
  refuse("M1", { kinds: { budget: "cut" }, said: "a\nb" }, /one line/);
  refuse("M1", { kinds: { budget: "cut" }, said: `a${" · "}b` }, /must not contain/);
  refuse("M1", { kinds: { budget: "cut" }, said: "x".repeat(ap.APPROVAL_LIMITS.said + 1) }, /at most/);
  const viaCli = cli(root, "task", "approve", "M1", "--said", "x", "--stop", "more");
  assert.equal(viaCli.status, 1);
  assert.match(viaCli.stderr, /recorded on a card/);
  assert.equal(cli(root, "task", "approve").status, 2, "no target and no --check is a usage error");
  assert.equal(cli(root, "task", "approve", "M1", "--said").status, 2, "a flag without a value is a usage error");
  noFile(root, "M1");
});

test("APPR-AC-04 a lane worktree refuses to record an approval and names the main-folder command", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  const ev = task.startCard(withNow(root, config), "T-M1-02", { worktree: true });
  const lane = join(root, ev.worktree);
  const refused = cli(lane, "task", "approve", "M1", "--files", "src/a.png", "--said", "x");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /worktree of lane 1.*task approve M1.*main folder|main folder.*task approve M1/s);
  assert.equal(existsSync(join(lane, ap.approvalsPath("M1"))), false);
  assert.equal(existsSync(join(root, ap.approvalsPath("M1"))), false);
});

test("APPR-AC-05 --check prints changed and missing with exit 1 and ok with exit 0 once both are restored", async () => {
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  ap.recordApproval(withNow(root, config), "M1", { kinds: { files: ["src/a.png", "docs/b.md"] }, said: "ok" });
  assert.equal(cli(root, "task", "approve", "--check").status, 0);
  write(root, "src/a.png", "changed\n");
  rmSync(join(root, "docs/b.md"));
  const { rows } = ap.checkApprovals(root);
  assert.deepEqual(rows.map((r) => [r.path, r.state]), [["docs/b.md", "missing"], ["src/a.png", "changed"]]);
  const bad = cli(root, "task", "approve", "--check");
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /missing\s+docs\/b\.md \(M1 #1\)/);
  assert.match(bad.stdout, /changed\s+src\/a\.png \(M1 #1\)/);
  assert.doesNotMatch(bad.stdout, /^ok/m);
  write(root, "src/a.png", "a-v1\n");
  write(root, "docs/b.md", "b-v1\n");
  const good = cli(root, "task", "approve", "--check");
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /^ok\s+src\/a\.png/m);
});

test("APPR-AC-06 an approvals file that is not valid JSON, or not of the record shape, is a plan issue naming the file", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  write(root, ap.approvalsPath("M1"), "{ not json");
  assert.deepEqual(loadPlan(root, config).issues, [`${ap.approvalsPath("M1")}: JSON is not readable`]);
  const check = cli(root, "task", "state", "--check");
  assert.equal(check.status, 1);
  assert.ok((check.stdout + check.stderr).includes(ap.approvalsPath("M1")));
  write(root, ap.approvalsPath("M1"), { target: "M1", records: [{ n: 2, at: AT, kind: "files", said: "x", head: "h", files: {} }] });
  assert.match(loadPlan(root, config).issues[0], /M1\.json: not a list of approval records/);
  assert.throws(() => ap.recordApproval(withNow(root, config), "M1", { kinds: { budget: "cut" }, said: "x" }), /nothing written/);
});

test("APPR-AC-02 a Done-when command that rewrites an approved file fails verify and records verified.approvals", async () => {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"], criteria: ["REWRITE"] }], files: FILES });
  const ctx = withNow(root, config);
  task.startCard(ctx, "T-M1-01");
  ap.recordApproval(ctx, "M1", { kinds: { files: ["src/a.png"] }, said: "ok A" });
  const lines = [];
  const run = async (cmd) => {
    write(root, "src/a.png", "rewritten\n");
    return { cmd, exit: 0, ms: 1, tail: [] };
  };
  const ev = await task.verifyCard({ ...ctx, run, log: (l) => lines.push(l) }, "T-M1-01");
  assert.equal(ev.status, "failed");
  assert.equal(ev.verified.commands.length, 1, "the command did run");
  assert.deepEqual(ev.verified.approvals, [{ path: "src/a.png", target: "M1", n: 1 }]);
  assert.ok(lines.some((l) => l.includes("src/a.png was approved by the owner (M1 #1")));
});

test("APPR-AC-06 a hand-edited approvals file with escape codes or a path outside the project is a plan issue, and a folder named x.json is skipped", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  const rec = (over) => ({ target: "M1", records: [{ n: 1, at: AT, kind: "files", said: "ok", head: "h", files: { "src/a.png": "0".repeat(64) }, ...over }] });
  write(root, ap.approvalsPath("M1"), rec({ said: "\u001b[31mred" }));
  assert.match(loadPlan(root, config).issues[0], /M1\.json: not a list of approval records/);
  write(root, ap.approvalsPath("M1"), rec({ files: { "../outside": "0".repeat(64) } }));
  assert.match(loadPlan(root, config).issues[0], /M1\.json: not a list/);
  write(root, ap.approvalsPath("M1"), rec({ pick: "a\u0007b" }));
  assert.equal(loadPlan(root, config).issues.length, 1);
  rmSync(join(root, ap.approvalsPath("M1")));
  mkdirSync(join(root, ap.approvalsDir(), "dir.json"), { recursive: true });
  assert.deepEqual(ap.readApprovals(root).issues, []);
  assert.deepEqual(loadPlan(root, config).issues, []);
  assert.equal(cli(root, "task", "approve", "--check").status, 0);
});

test("APPR-AC-03 --pick is refused with --budget and --stop, and a flag given twice is a usage error", async () => {
  const { root, config } = await planRepo({ cards: CARDS });
  assert.throws(() => ap.recordApproval(withNow(root, config), "M1", { kinds: { budget: "cut" }, said: "x", pick: "p" }), /--pick goes with --files or --slice/);
  noFile(root, "M1");
  const twice = cli(root, "task", "approve", "M1", "--said", "a", "--said", "b", "--budget", "cut");
  assert.equal(twice.status, 2);
  assert.match(twice.stderr, /--said is given twice/);
  noFile(root, "M1");
});

test("APPR-AC-03 a linked file and a file behind a linked folder are refused (skipped where links cannot be made)", async () => {
  const { symlinkSync } = await import("node:fs");
  const { root, config } = await planRepo({ cards: CARDS, files: FILES });
  try {
    symlinkSync(join(root, "src", "a.png"), join(root, "src", "link.png"), "file");
    symlinkSync(join(root, "docs"), join(root, "linkdocs"), "junction");
  } catch {
    return; // this machine cannot create links: nothing to prove here
  }
  const ctx = withNow(root, config);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { files: ["src/link.png"] }, said: "x" }), /symbolic link/);
  assert.throws(() => ap.recordApproval(ctx, "M1", { kinds: { files: ["linkdocs/b.md"] }, said: "x" }), /symbolic link/);
  noFile(root, "M1");
});

test("APPR-AC-01 a slice approval of a slice gate is recorded with its gate and read back", async () => {
  const { root, config } = await planRepo({ cards: CARDS, gates: [{ id: "look", text: "the owner sees it\n    slice: 1" }] });
  const got = ap.recordApproval(withNow(root, config), "M1", { kinds: { slice: "look" }, said: "seen" });
  assert.equal(got.record.gate, "look");
  const found = ap.latestPick(ap.readApprovals(root), "M1", "slice");
  assert.deepEqual([found.gate, found.said, found.n], ["look", "seen", 1]);
});
