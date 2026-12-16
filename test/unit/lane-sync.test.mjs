import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

const task = await lib("task.mjs");
const rv = await lib("reviews.mjs");
const cfg = await lib("config.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const ID = "T-M1-01";
const CARD = `docs/plan/tasks/M1/${ID}.md`;
const SPEC = "docs/specs/s.md";
const cardText = (note) => `---\nid: ${ID}\nmilestone: M1\ntitle: card\nsize: M\nrole: implementer\nspec:\n  - ${SPEC}\ntouch:\n  - "src/**"\ndont_touch: []\ndepends: []\nscenarios: []\n---\n\n# ${ID}\n\n${note}\n\n## Done when\n\n- \`true\`\n`;
const open = async (config = {}, files = {}) => {
  const made = await planRepo({ config, cards: [{ id: ID }], files: { [SPEC]: "# spec v1\n", [CARD]: cardText("v1"), ...files } });
  const ctx = fakeCtx(made.root, made.config);
  const ev = task.startCard(ctx, ID, { worktree: true });
  return { ...made, ctx, lane: join(made.root, ev.worktree), ev };
};
const amend = (root) => {
  write(root, SPEC, "# spec v2\n");
  write(root, CARD, cardText("v2"));
  commitAll(root, "amend plan");
};

test("LSYNC-AC-01 task:sync-plan copies the card and spec into the lane as one plan-only commit that verify does not count", async () => {
  const { root, ctx, lane, config } = await open();
  amend(root);
  const before = git(lane, "rev-parse", "HEAD");
  const got = task.syncPlan(ctx, ID);
  assert.deepEqual([...got.files].sort(), [CARD, SPEC].sort());
  assert.equal(readFileSync(join(lane, SPEC), "utf8"), "# spec v2\n");
  assert.equal(readFileSync(join(lane, CARD), "utf8"), readFileSync(join(root, CARD), "utf8"));
  assert.equal(git(lane, "rev-list", "--count", `${before}..HEAD`), "1");
  assert.equal(git(lane, "log", "-1", "--format=%s"), `chore(plan): ${ID} sync plan from main`);
  assert.deepEqual(git(lane, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), [CARD, SPEC].sort());
  assert.equal(git(lane, "status", "--porcelain"), "");
  write(lane, "src/a.ts", "x\n");
  const ev = await task.verifyCard(fakeCtx(lane, config), ID);
  assert.equal(ev.status, "done");
  assert.deepEqual(ev.verified.files.changed, ["src/a.ts"]);
});

test("LSYNC-AC-02 an uncommitted change to the spec in the lane refuses, names the spec and copies nothing", async () => {
  const { root, ctx, lane } = await open();
  amend(root);
  write(lane, SPEC, "# my edit\n");
  const head = git(lane, "rev-parse", "HEAD");
  assert.throws(() => task.syncPlan(ctx, ID), (e) => e instanceof task.TaskError && e.message.includes(SPEC));
  assert.equal(readFileSync(join(lane, SPEC), "utf8"), "# my edit\n");
  assert.equal(readFileSync(join(lane, CARD), "utf8"), cardText("v1"));
  assert.equal(git(lane, "rev-parse", "HEAD"), head);
});

test("LSYNC-AC-03 nothing differs: already equal, no commit", async () => {
  const { ctx, lane } = await open();
  const head = git(lane, "rev-parse", "HEAD");
  const got = task.syncPlan(ctx, ID);
  assert.deepEqual(got.files, []);
  assert.equal(git(lane, "rev-parse", "HEAD"), head);
  const r = cli(ctx.root, "task", "sync-plan", ID);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /already equal/);
});

test("LSYNC-AC-01 sync-plan stays on the card's own files: a spec outside docs/specs, a missing spec and a symlink are refused", async () => {
  const { root, ctx } = await open();
  write(root, CARD, cardText("v2").replace(`  - ${SPEC}`, "  - ../outside.md"));
  assert.throws(() => task.syncPlan(ctx, ID), /docs\/specs/);
  write(root, CARD, cardText("v2").replace(SPEC, "docs/specs/gone.md"));
  assert.throws(() => task.syncPlan(ctx, ID), /docs\/specs\/gone\.md/);
  write(root, CARD, cardText("v1"));
  writeFileSync(join(root, "secret.txt"), "private\n");
  git(root, "rm", "-q", "-f", SPEC);
  mkdirSync(join(root, "docs", "specs"), { recursive: true });
  symlinkSync(join(root, "secret.txt"), join(root, SPEC));
  assert.throws(() => task.syncPlan(ctx, ID), /symlink|outside/);
});

const DUMMY = "API_URL=http://localhost:9999\nTOKEN=dummy\n";
test("LSYNC-AC-04 task:start --worktree copies the tracked test env to the ignored file before the install step", async () => {
  const order = [];
  const { root, config } = await planRepo({
    config: { workflow: { laneEnv: { from: ".env.test", to: ".env.local" } } },
    cards: [{ id: ID }],
    files: { ".env.test": DUMMY },
  });
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\n.env.local\n");
  commitAll(root, "ignore env");
  const ctx = fakeCtx(root, config, {
    install: "install-step",
    runSync: (command, dir) => {
      order.push([command, existsSync(join(dir, ".env.local")) ? readFileSync(join(dir, ".env.local"), "utf8") : null]);
      return 0;
    },
  });
  const ev = task.startCard(ctx, ID, { worktree: true });
  assert.deepEqual(order, [["install-step", DUMMY]]);
  assert.equal(readFileSync(join(root, ev.worktree, ".env.local"), "utf8"), DUMMY);
  assert.equal(git(join(root, ev.worktree), "status", "--porcelain"), "");
});

test("LSYNC-AC-05 a laneEnv from that is untracked or holds a secret is refused at load; a to that is not ignored refuses task:start --worktree", async () => {
  const set = (root, laneEnv) => write(root, "saf.config.json", { version: 1, stack: { packageManager: "none" }, workflow: { laneEnv } });
  const { root } = await planRepo({ cards: [{ id: ID }], files: { ".env.test": DUMMY } });
  set(root, { from: ".env.test", to: ".env.local" });
  assert.equal(cfg.loadConfig(root).workflow.laneEnv.to, ".env.local");
  write(root, ".env.nope", DUMMY);
  set(root, { from: ".env.nope", to: ".env.local" });
  assert.throws(() => cfg.loadConfig(root), (e) => e instanceof cfg.ConfigError && e.message.includes(".env.nope") && /tracked/.test(e.message));
  write(root, ".env.key", `KEY=${["sk", "ant", "x".repeat(30)].join("-")}\n`);
  git(root, "add", ".env.key");
  set(root, { from: ".env.key", to: ".env.local" });
  assert.throws(() => cfg.loadConfig(root), (e) => e.message.includes(".env.key") && /secret/.test(e.message) && !e.message.includes("xxxx"));
  set(root, { from: "../x", to: ".env.local" });
  assert.throws(() => cfg.loadConfig(root), /inside the project/);
  set(root, { from: ".env.test", to: "sub/.env.local" });
  assert.throws(() => cfg.loadConfig(root), /file name/);
  set(root, { from: ".env.test", to: ".env.local" });
  commitAll(root, "config");
  const config = cfg.loadConfig(root);
  assert.throws(() => task.startCard(fakeCtx(root, config), ID, { worktree: true }), (e) => e instanceof task.TaskError && e.message.includes(".env.local") && /ignored/.test(e.message));
  assert.equal(existsSync(join(root, ".claude", "worktrees", ID)), false, "nothing created");
});

test("LSYNC-AC-06 a review fail of a lane card whose spec differs names task:sync-plan; an equal lane does not", async () => {
  const { root, ctx, lane, config } = await open();
  write(lane, "src/a.ts", "x\n");
  assert.equal((await task.verifyCard(fakeCtx(lane, config), ID)).status, "done");
  commitAll(lane, "work");
  amend(root);
  const r = cli(root, "task", "review", ID, "fail", "--kind", "missing-test");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`sync-plan ${ID}`));
  assert.ok(r.stdout.includes(SPEC), "names the differing spec");
  task.syncPlan(ctx, ID);
  const same = rv.recordReview(ctx, ID, "fail", { kinds: ["missing-test"] });
  assert.equal(same.syncPlan, undefined, "equal files: no hint");
  assert.equal(same.worktree !== null, true);
});

const DUMMY2 = "A=1\n";
const laneEnvRepo = async () => {
  const made = await planRepo({ config: { workflow: { laneEnv: { from: ".env.test", to: ".env.local" } } }, cards: [{ id: ID }], files: { ".env.test": DUMMY2 } });
  write(made.root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\n.env.local\n");
  commitAll(made.root, "ignore env");
  return made;
};

test("LSYNC-AC-01 a milestone that lists a card the lane has no file for is refused up front and nothing is copied", async () => {
  const { root, ctx, lane } = await open();
  amend(root);
  write(root, "docs/plan/milestones/M1.md", readFileSync(join(root, "docs/plan/milestones/M1.md"), "utf8").replace(`cards:\n  - ${ID}`, `cards:\n  - ${ID}\n  - T-M1-02`));
  write(root, "docs/plan/tasks/M1/T-M1-02.md", cardText("two").replace(ID, "T-M1-02"));
  commitAll(root, "add a card");
  const head = git(lane, "rev-parse", "HEAD");
  assert.throws(() => task.syncPlan(ctx, ID), (e) => e instanceof task.TaskError && /T-M1-02/.test(e.message) && /nothing copied/.test(e.message));
  assert.equal(git(lane, "rev-parse", "HEAD"), head);
  assert.equal(readFileSync(join(lane, SPEC), "utf8"), "# spec v1\n");
});

test("LSYNC-AC-01 sync-plan refuses uncommitted files in the main folder, a held merge lock and a symlink on the lane side", async () => {
  const { root, ctx, lane } = await open();
  amend(root);
  write(root, SPEC, "# draft\n");
  assert.throws(() => task.syncPlan(ctx, ID), (e) => e.message.includes(SPEC) && /main folder/.test(e.message));
  git(root, "checkout", "--", SPEC);
  const lock = (await lib("mergelock.mjs")).takeMergeLock(root, "T-OTHER");
  assert.throws(() => task.syncPlan(ctx, ID), /running/);
  lock.release();
  rmSync(join(lane, SPEC));
  symlinkSync(join(root, "secret.txt"), join(lane, SPEC));
  commitAll(lane, "a link in the lane");
  assert.throws(() => task.syncPlan(ctx, ID), /symlink/);
});

test("LSYNC-AC-01 readInside refuses a .. segment even when nothing is a symlink", async () => {
  const { root } = await open();
  mkdirSync(join(root, "a"), { recursive: true });
  write(root, "b.txt", "x\n");
  assert.throws(() => rv.readInside(join(root, "a"), "../b.txt"), /inside the project/);
  assert.equal(rv.readInside(root, "b.txt").toString(), "x\n");
});

test("LSYNC-AC-04 --resume copies the env, keeps a differing one, and refuses links, hard links and engine names", async () => {
  const { root, config } = await laneEnvRepo();
  let ctx = fakeCtx(root, config);
  const ev = task.startCard(ctx, ID, { worktree: true });
  const dest = join(root, ev.worktree, ".env.local");
  rmSync(dest);
  task.startCard(ctx, ID, { worktree: true, resume: true });
  assert.equal(readFileSync(dest, "utf8"), DUMMY2, "resume copies it");
  writeFileSync(dest, "MINE=1\n");
  const logs = [];
  ctx = fakeCtx(root, config, { log: (l) => logs.push(l) });
  task.startCard(ctx, ID, { worktree: true, resume: true });
  assert.equal(readFileSync(dest, "utf8"), "MINE=1\n", "a differing file is kept");
  assert.ok(logs.some((l) => l.includes(".env.local")), "and says so");
  rmSync(dest);
  symlinkSync(join(root, "nowhere", "target"), dest); // a broken link
  assert.throws(() => task.startCard(ctx, ID, { worktree: true, resume: true }), /link/);
  assert.equal(existsSync(join(root, "nowhere")), false, "nothing written through the link");
  rmSync(dest);
  linkSync(join(root, ".env.test"), dest);
  assert.throws(() => task.startCard(ctx, ID, { worktree: true, resume: true }), /hard link/);
  const bad = (to) => cfg.laneEnvProblem(root, { from: ".env.test", to }, config, { cache: false });
  for (const name of [".saf-lane.json", "saf.config.json", ".git"]) assert.match(bad(name), /owns/);
  assert.equal(bad(".env.local"), null);
});

test("LSYNC-AC-05 a from that is too big or a link is refused, and a repeated load does not scan again", async () => {
  const { root, config } = await laneEnvRepo();
  const ask = (opts) => cfg.laneEnvProblem(root, { from: ".env.test", to: ".env.local" }, config, opts);
  assert.equal(ask({}), null);
  write(root, ".env.test", `${"A=1\n".repeat(80000)}`);
  assert.match(ask({ cache: false }), /bytes/);
  write(root, ".env.test", DUMMY2);
  rmSync(join(root, ".env.test"));
  symlinkSync(join(root, "elsewhere"), join(root, ".env.test"));
  assert.match(ask({ cache: false }), /link/);
});
