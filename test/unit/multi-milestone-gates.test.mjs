import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, git, gitRepo, lib, milestone, planRepo, tmp, write } from "../helpers.mjs";

/** Exit gates, task:culprit and task:release with several active milestones (docs/specs/multi-milestone.md rules 18-22, scenarios MMS-AC-13 to MMS-AC-17). */
const task = await lib("task.mjs");
const culprit = await lib("culprit.mjs");
const rel = await lib("release.mjs");
const lock = await lib("mergelock.mjs");
const config = await lib("config.mjs");
after(cleanup);

const ROOMY = { workflow: { lanes: { code: 3, main: 1 } } };
const c = (id, touch) => ({ id, touch: [touch] });
const holdLock = (root, card = "T-M9-09") => {
  writeFileSync(lock.lockPath(root), `${JSON.stringify({ card, pid: process.pid, at: "2026-12-13T10:00:00.000Z", token: "other" })}\n`);
  return lock.lockPath(root);
};
const noEvidence = (root) => !existsSync(join(root, task.evidencePath("M1")));

// ── MMS-AC-13 ────────────────────────────────────────────────────────────────

test("MMS-AC-13 task:verify <M> is refused before any gate command by a main-folder card of another milestone, then by a held merge lock; a lane card does not stop it", async () => {
  const cards = [c("T-M1-01", "a/**"), c("T-M2-01", "b/**")];
  const { root, config: cfg } = await planRepo({ config: ROOMY, cards, extra: [{ id: "M2", status: "active", cards: ["T-M2-01"] }], gates: [{ id: "G1", text: "unit", run: ["echo gate"] }] });
  task.startCard(fakeCtx(root, cfg), "T-M2-01");
  const first = fakeCtx(root, cfg);
  await assert.rejects(task.verifyMilestone(first, "M1"), (e) => {
    assert.match(e.message, /T-M2-01/);
    assert.match(e.message, /M2/);
    assert.match(e.message, /main folder/);
    assert.match(e.message, /task abandon T-M2-01/);
    return true;
  });
  assert.deepEqual(first.ran, [], "no gate command ran");
  assert.ok(noEvidence(root), "nothing was written");
  task.abandonCard(fakeCtx(root, cfg), "T-M2-01");

  const path = holdLock(root, "T-M3-03");
  const second = fakeCtx(root, cfg);
  await assert.rejects(task.verifyMilestone(second, "M1"), /merge of T-M3-03 is running/);
  assert.deepEqual(second.ran, []);
  assert.ok(noEvidence(root));
  writeFileSync(path, `${JSON.stringify({ card: "release M2", pid: process.pid, at: "2026-12-13T10:00:00.000Z", token: "other" })}\n`);
  await assert.rejects(task.verifyMilestone(fakeCtx(root, cfg), "M1"), /release M2 is running/, "a release holds the lock too");
  lock.releaseMergeLock(path, "other");

  task.startCard(fakeCtx(root, cfg), "T-M2-01", { worktree: true });
  const third = fakeCtx(root, cfg);
  const r = await task.verifyMilestone(third, "M1");
  assert.deepEqual(third.ran, ["echo gate"], "with only the lane card the gates run");
  assert.equal(r.evidence.verified.gates[0].pass, true);
});

// ── MMS-AC-14 ────────────────────────────────────────────────────────────────

test("MMS-AC-14 task:culprit M1 maps a failing commit of a card of M2 to that card and says it belongs to M2", async () => {
  const CHECK = `node -e "process.exit(require('fs').existsSync('marker.txt')?1:0)"`;
  const cards = ["T-M1-01", "T-M1-02", "T-M2-01"].map((id) => ({ id, touch: ["src/**", "marker.txt"] }));
  const made = await planRepo({ config: { stack: { packageManager: "none", commands: { test: CHECK } } }, cards, extra: [{ id: "M2", status: "active", cards: ["T-M2-01"] }] });
  const base = git(made.root, "rev-parse", "HEAD");
  write(made.root, "src/a.js", "export const a = 1;\n");
  commitAll(made.root, "feat(M1): T-M1-01 work");
  write(made.root, "marker.txt", "broken\n");
  write(made.root, "src/b.js", "export const b = 1;\n");
  commitAll(made.root, "merge(M2): T-M2-01 add b (task:merge lane 2)");
  write(made.root, "src/c.js", "export const c = 1;\n");
  commitAll(made.root, "feat(M1): T-M1-02 work");
  task.writeJson(made.root, task.evidencePath("T-M1-01"), { id: "T-M1-01", milestone: "M1", status: "done", started: { at: "2026-01-01T00:00:00Z", base, dirty: {} }, attempts: 1, verified: { pass: true, files: { changed: ["src/a.js"], outside: [], forbidden: [] } } });
  commitAll(made.root, "evidence");
  const r = await culprit.findCulprit({ root: made.root, config: made.config, install: null, log: () => {} }, "M1");
  assert.equal(r.kind, "found");
  assert.equal(r.card, "T-M2-01");
  assert.equal(r.cardMilestone, "M2");
  const text = culprit.culpritLines(r).join("\n");
  assert.match(text, /card: T-M2-01 .*belongs to M2/);
});

// ── the release fixtures ─────────────────────────────────────────────────────

const NAME = "demo-pkg";
const changelog = "# Changelog\n\n## Unreleased\n\n### Added\n\n- a thing\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n";

/** M1 closed with its gate evidence, M2 active with two cards; everything pushed to a bare remote. */
function fixture({ m1Cards = ["T-M1-01"] } = {}) {
  const remote = tmp("saf-mms-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, workflow: { lanes: { code: 3, main: 1 } }, policies: { release: { auto: "on", versionFiles: ["VERSION"] } } };
  write(root, "saf.config.json", raw);
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\n");
  write(root, "package.json", { name: NAME, version: "0.4.0" });
  write(root, "VERSION", "0.4.0\n");
  write(root, "CHANGELOG.md", changelog);
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: m1Cards }));
  write(root, "docs/plan/milestones/M2.md", milestone({ id: "M2", status: "active", cards: ["T-M2-01", "T-M2-02"] }));
  for (const id of [...m1Cards, "T-M2-01", "T-M2-02"]) write(root, `docs/plan/tasks/${id.split("-")[1]}/${id}.md`, card({ id, touch: [`${id}/**`] }));
  for (const id of m1Cards) write(root, `docs/plan/evidence/${id}.json`, { id, status: "done" });
  const head = commitAll(root, "work");
  git(root, "tag", "-a", "v0.4.0", "-m", "0.4.0");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, remote, head, config: config.resolveConfig(raw) };
}
const push = (root, msg) => {
  commitAll(root, msg);
  git(root, "push", "-q", "origin", "main");
};
/** A `gh` fake that reports one finished, green run for the commit asked about (rule 28: --prepare reads CI of HEAD). */
const greenGh = () => {
  let sha = "";
  return (args) => {
    if (args[1] === "list") sha = args[args.indexOf("--commit") + 1];
    const run = { status: "completed", conclusion: "success", headSha: sha };
    return args[1] === "list" ? { code: 0, out: JSON.stringify([{ databaseId: 77, ...run }]), err: "" } : { code: 0, out: JSON.stringify({ ...run, jobs: [{ name: "test", status: "completed", conclusion: "success" }] }), err: "" };
  };
};
function runner(root, onCall, { noGh = false } = {}) {
  const real = rel.commandRunner(root);
  const gh = greenGh();
  const run = (cmd, args) => {
    onCall?.(cmd, args);
    if (cmd === "npm") return { code: 1, out: "", err: "npm error code E404" };
    if (cmd === "gh") return noGh ? { code: 127, out: "", err: "gh: not found" } : gh(args);
    return real(cmd, args);
  };
  return run;
}
const ctxOf = (f, onCall, opts) => ({ root: f.root, config: f.config, run: runner(f.root, onCall, opts), now: () => new Date("2026-02-03T10:00:00Z") });
const lines = (fn, ctx, mid = "M1") => {
  const l = [];
  const code = fn(ctx, mid, { out: (s) => l.push(s) });
  return { code, l, text: l.join("\n") };
};
const guardOf = (ctx, id) => rel.releaseGuards(ctx, "M1").find((g) => g.id === id);

// ── MMS-AC-15 ────────────────────────────────────────────────────────────────

test("MMS-AC-15 G-branch passes with only a lane card of M2 in progress, fails naming a main-folder card of M2, and fails while the merge lock is held", () => {
  const f = fixture();
  const ctx = ctxOf(f);
  task.startCard(fakeCtx(f.root, f.config), "T-M2-01", { worktree: true });
  push(f.root, "chore(plan): start T-M2-01 lane");
  assert.equal(guardOf(ctx, "G-branch").ok, true, guardOf(ctx, "G-branch").reason);
  task.startCard(fakeCtx(f.root, f.config), "T-M2-02");
  push(f.root, "chore(plan): start T-M2-02");
  const g = guardOf(ctx, "G-branch");
  assert.equal(g.ok, false);
  assert.match(g.reason, /card T-M2-02 is in progress/);
  assert.doesNotMatch(g.reason, /T-M2-01/);
  task.abandonCard(fakeCtx(f.root, f.config), "T-M2-02");
  push(f.root, "chore(plan): abandon T-M2-02");
  assert.equal(guardOf(ctx, "G-branch").ok, true);
  const path = holdLock(f.root, "T-M3-03");
  const held = guardOf(ctx, "G-branch");
  assert.equal(held.ok, false);
  assert.match(held.reason, /merge of T-M3-03 is running/);
  lock.releaseMergeLock(path, "other");
});

// ── MMS-AC-16 ────────────────────────────────────────────────────────────────

test("MMS-AC-16 --prepare and --tag hold the merge lock as `release M1` for their whole run: task:merge exits 3 naming it, and the lock file is gone after every way out", async () => {
  const f = fixture();
  task.startCard(fakeCtx(f.root, f.config), "T-M2-01", { worktree: true });
  push(f.root, "chore(plan): start T-M2-01 lane");
  const seen = [];
  let refused;
  const ctx = ctxOf(f, (cmd, args) => {
    seen.push(lock.lockState(f.root));
    if (cmd === "git" && args[0] === "push" && !refused) refused = task.mergeCard(fakeCtx(f.root, f.config), "T-M2-01", { checks: [] });
  });
  const r = lines(rel.prepareRelease, ctx);
  assert.equal(r.code, 0, r.text);
  assert.ok(seen.length > 5 && seen.every((s) => s.state === "held" && s.card === "release M1"), "held as `release M1` at every call");
  await assert.rejects(refused, (e) => {
    assert.equal(e.exitCode, 3);
    assert.match(e.message, /release M1/);
    return true;
  });
  assert.ok(!existsSync(lock.lockPath(f.root)), "released after --prepare");

  // --tag: a guard fails (no `gh`), the lock is still held during the guards and gone after
  const tagSeen = [];
  const t = lines(rel.tagRelease, ctxOf(f, () => tagSeen.push(lock.lockState(f.root)), { noGh: true }));
  assert.equal(t.code, 1, t.text);
  assert.ok(tagSeen.length && tagSeen.every((s) => s.state === "held" && s.card === "release M1"));
  assert.ok(!existsSync(lock.lockPath(f.root)), "released after a refused --tag");

  // a guard that fails, and a run that throws, also leave no lock
  const bad = fixture();
  write(bad.root, "saf.config.json", { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "off" } } });
  push(bad.root, "auto off");
  assert.equal(lines(rel.prepareRelease, ctxOf(bad)).code, 1);
  assert.ok(!existsSync(lock.lockPath(bad.root)));
  const boom = ctxOf(bad, () => {
    throw new Error("run broke");
  });
  assert.throws(() => rel.prepareRelease(boom, "M1", { out: () => {} }), /run broke/);
  assert.ok(!existsSync(lock.lockPath(bad.root)), "released when the run throws");
});

test("MMS-AC-16 a release step is refused, writing nothing, while another merge holds the lock", () => {
  const f = fixture();
  const path = holdLock(f.root, "T-M2-01");
  const before = git(f.root, "rev-parse", "HEAD");
  const r = lines(rel.prepareRelease, ctxOf(f));
  assert.equal(r.code, 1);
  assert.match(r.text, /merge of T-M2-01/);
  assert.match(r.text, /nothing was changed/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), before);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).token, "other", "the other lock is not touched");
});

// ── MMS-AC-17 ────────────────────────────────────────────────────────────────

test("MMS-AC-17 the dry run and the release-log entry list the cards of other milestones released with M1 and not M1's own", () => {
  const f = fixture({ m1Cards: ["T-M1-01", "T-M1-02"] });
  push(f.root, "merge(M2): T-M2-01 first lane card (task:merge lane 1)");
  push(f.root, "feat(M1): T-M1-02 more");
  const dry = lines(rel.runRelease, ctxOf(f));
  const also = dry.l.find((x) => x.startsWith("also released"));
  assert.ok(also, dry.text);
  assert.match(also, /T-M2-01/);
  assert.doesNotMatch(also, /T-M1-02/);
  const prep = lines(rel.prepareRelease, ctxOf(f));
  assert.equal(prep.code, 0, prep.text);
  const log = readFileSync(join(f.root, "docs/plan/releases.md"), "utf8");
  assert.match(log, /also released T-M2-01$/m);
  assert.doesNotMatch(log, /T-M1-02/);
  assert.equal(rel.readReleaseLog(log).length, 1, "the entry still parses");
});

test("MMS-AC-17 with no card of another milestone in the range the line is left out", () => {
  const f = fixture({ m1Cards: ["T-M1-01", "T-M1-02"] });
  push(f.root, "feat(M1): T-M1-02 more");
  const dry = lines(rel.runRelease, ctxOf(f));
  assert.ok(!dry.l.some((x) => /also released/.test(x)), dry.text);
});
