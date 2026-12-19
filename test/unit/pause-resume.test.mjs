import assert from "node:assert/strict";
import childProcess, { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { lockPath } from "../../kit/tools-saf/lib/mergelock.mjs";
import { basename, dirname, join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, tmp, write } from "../helpers.mjs";

/** `task:pause` and `task:resume` (docs/specs/pause-resume.md rules 1-8). Temporary repositories with real worktrees; the doctor's machine is a made-up probe. */
const task = await lib("task.mjs");
const pauseLib = await lib("pause.mjs");
const planLib = await lib("plan.mjs");
const budgetLib = await lib("budget.mjs");
const cfg = await lib("config.mjs");
const text = await lib("text.mjs");
after(cleanup);

const { pause, resume, planClean, PAUSE } = pauseLib;
const { RESUME_FILE, loadPlan, sessionContext } = planLib;
const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const GIB = 1024 ** 3;
const probe = {
  machine: () => ({ cores: 8, freeMemory: 16 * GIB, freeDisk: 100 * GIB, trackedBytes: 0 }),
  totalMemory: () => 32 * GIB,
  load: () => 0.25,
  tempDir: () => "/tmp",
  tempFreeDisk: () => 50 * GIB,
  tempEntries: () => [],
  worktrees: () => [],
  used: () => 0,
  measure: () => "free · load 0.25 per core",
  docker: () => {
    throw Object.assign(new Error("no docker"), { code: "ENOENT" });
  },
  platform: "linux",
};
const ctxOf = (root, config, extra = {}) => fakeCtx(root, config, { probe, now: () => new Date("2026-03-04T10:00:00.000Z"), ...extra });
const evFile = (id) => `docs/plan/evidence/${id}.json`;
const evOf = (root, id) => JSON.parse(readFileSync(join(root, evFile(id)), "utf8"));
const stepCard = (id, milestone, dir = "src") => `---\nid: ${id}\nmilestone: ${milestone}\ntitle: card ${id}\nsize: M\nrole: implementer\ntouch:\n  - "${dir}/**"\ndont_touch: []\ndepends: []\nscenarios: []\n---\n\n# ${id}\n\n## Done when\n\n- \`true\`\n\n## Steps\n\n1. alpha work\n2. beta work\n3. gamma work\n`;
const addedCard = (id) => stepCard(id, "M1", `d${id}`).replace("size: M\n", "size: M\nadded: scope\n");

/** Two active milestones, two lane cards (M1, M2), one main-folder card (M1), a due budget ask on M1, step 1 committed in the first lane. */
async function project(config = {}) {
  const moreAdded = Math.max(2, budgetLib.askStep(1));
  const extraIds = Array.from({ length: moreAdded }, (_, i) => `T-M1-${String(i + 3).padStart(2, "0")}`);
  const files = {
    "docs/plan/tasks/M1/T-M1-01.md": stepCard("T-M1-01", "M1"),
    "docs/plan/tasks/M1/T-M1-02.md": addedCard("T-M1-02"),
    "docs/plan/tasks/M2/T-M2-01.md": stepCard("T-M2-01", "M2", "lib"),
    ...Object.fromEntries(extraIds.map((id) => [`docs/plan/tasks/M1/${id}.md`, addedCard(id)])),
  };
  const made = await planRepo({ config, cards: [{ id: "T-M1-01" }, { id: "T-M1-02" }, ...extraIds.map((id) => ({ id })), { id: "T-M2-01" }], extra: [{ id: "M2", cards: ["T-M2-01"] }], files });
  write(made.root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\n.env\nnode_modules/\n.env.local\n");
  write(made.root, "env.test", "PORT=1\n");
  const plan = loadPlan(made.root, made.config);
  task.writeGenerated(made.root, plan);
  commitAll(made.root, "shape");
  const ctx = ctxOf(made.root, made.config);
  const a = task.startCard(ctx, "T-M1-01", { worktree: true });
  const b = task.startCard(ctx, "T-M2-01", { worktree: true });
  task.startCard(ctx, "T-M1-02", {});
  const laneA = join(made.root, a.worktree);
  write(laneA, "src/alpha.txt", "alpha\n");
  git(laneA, "add", "-A");
  git(laneA, "commit", "-q", "-m", "feat(M1): T-M1-01 step 1/3 alpha work");
  const m1 = readFileSync(join(made.root, "docs/plan/milestones/M1.md"), "utf8"); // the ask is due only now: a due ask refuses new starts
  write(made.root, "docs/plan/milestones/M1.md", m1.replace("status: active\n", "status: active\nbudget: 1\n"));
  task.writeGenerated(made.root, loadPlan(made.root, made.config));
  commitAll(made.root, "settle");
  return { ...made, ctx, laneA, laneB: join(made.root, b.worktree), a, b };
}
const heads = (root) => git(root, "rev-parse", "HEAD");
const branches = (root) => git(root, "branch", "--list", "--format=%(refname:short)");
const trees = (root) => git(root, "worktree", "list", "--porcelain");

test("PAUSE-AC-01 --dry-run lists every action and changes no file, branch or worktree", async () => {
  const p = await project({ workflow: { pause: { clean: ["dist/**"] } } });
  write(p.root, "dist/out.js", "x".repeat(2048));
  const before = { head: heads(p.root), branches: branches(p.root), trees: trees(p.root), a: evOf(p.root, "T-M1-01"), status: git(p.root, "status", "--porcelain", "--ignored") };
  const r = pause(p.ctx, { dryRun: true });
  const out = r.lines.join("\n");
  assert.equal(r.exit, 0, out);
  assert.match(out, /would close .*T-M1-01/);
  assert.match(out, /would close .*T-M2-01/);
  assert.match(out, /T-M1-02: main folder card/);
  assert.match(out, /would remove dist\//);
  assert.ok(out.includes(`would write ${RESUME_FILE}`), out);
  assert.match(r.lines.at(-1), /owner may set `status: paused`/);
  assert.deepEqual({ head: heads(p.root), branches: branches(p.root), trees: trees(p.root), a: evOf(p.root, "T-M1-01"), status: git(p.root, "status", "--porcelain", "--ignored") }, before);
  assert.equal(existsSync(join(p.root, RESUME_FILE)), false);
  assert.equal(existsSync(join(p.root, "dist/out.js")), true);
});

test("PAUSE-AC-01 recognizes a short Git path and keeps a different directory separate", async (t) => {
  const { root, ctx, laneA, laneB } = await project();
  const other = tmp("saf-different-worktree-");
  const short = join(root, "SAFLAN~1").replaceAll("\\", "/");
  const native = realpathSync.native;
  const exec = childProcess.execFileSync;
  t.mock.method(realpathSync, "native", (path) => path === short ? native(laneA) : native(path));
  t.mock.method(childProcess, "execFileSync", (file, args, options) => {
    const output = exec(file, args, options);
    if (file !== "git" || args[0] !== "worktree" || args[1] !== "list" || options.cwd !== root) return output;
    return output.replace(/(^|\0)worktree ([^\r\n\0]+)/gm, (line, prefix, path) => {
      if (native(path) === native(laneA)) return `${prefix}worktree ${short}`;
      if (native(path) === native(laneB)) return `${prefix}worktree ${other}`;
      return line;
    });
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const { lines, exit } = pause(ctx, { dryRun: true });
  const out = lines.join("\n");
  assert.match(out, /would close .*T-M1-01/);
  assert.match(out, /T-M2-01 is not a worktree of this repository/);
  assert.equal(exit, 1);
});

for (const dryRun of [true, false]) {
  const scenario = dryRun ? "PAUSE-AC-01 dry run" : "PAUSE-AC-03 pause";
  test(`${scenario} keeps registered lanes behind a linked worktree directory`, async () => {
    const p = await project();
    const outside = tmp("saf-linked-worktrees-");
    const base = dirname(p.laneA);
    write(p.root, ".gitignore", readFileSync(join(p.root, ".gitignore"), "utf8") + ".claude/worktrees\n");
    commitAll(p.root, "ignore linked worktree base");
    for (const lane of [p.laneA, p.laneB]) git(p.root, "worktree", "move", lane, join(outside, basename(lane)));
    rmSync(base, { recursive: true, force: true });
    symlinkSync(outside, base, "junction");

    const registeredLanes = () => trees(p.root).split(/\r?\n\r?\n/).slice(1);
    const before = registeredLanes();
    const { lines, exit } = pause(p.ctx, { dryRun });
    const out = lines.join("\n");
    assert.equal(exit, 1, out);
    assert.match(out, /T-M1-01: ✗ \.claude\/worktrees is a link .*worktree kept/);
    assert.match(out, /T-M2-01: ✗ \.claude\/worktrees is a link .*worktree kept/);
    assert.deepEqual(registeredLanes(), before);
    assert.equal(readFileSync(join(outside, basename(p.laneA), "src/alpha.txt"), "utf8"), "alpha\n");
  });
}

test("PAUSE-AC-02 pause writes the note (milestone counts, three cards with lane and next step, the budget ask), closes both worktrees, keeps branches, marks the evidence", async () => {
  const p = await project();
  const r = pause(p.ctx, {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  const note = readFileSync(join(p.root, RESUME_FILE), "utf8");
  assert.match(note, /^# Resume note/);
  assert.match(note, /- M1 milestone M1: 1\/\d+ cards done|- M1 milestone M1: 0\/\d+ cards done/);
  assert.match(note, /- M2 milestone M2: 0\/1 cards done/);
  for (const id of ["T-M1-01", "T-M1-02", "T-M2-01"]) assert.ok(note.includes(`- ${id} card ${id}`), `${id} in the note`);
  assert.match(note, /T-M1-01 .* lane 1 · branch card\/T-M1-01 .*next: step 2\/3 — beta work/);
  assert.match(note, /T-M2-01 .* branch card\/T-M2-01 .*next: step 1\/3 — alpha work/);
  assert.match(note, /T-M1-02 .* main folder .*next: step 1\/3 — alpha work/);
  assert.ok(note.includes(planLib.budgetAsk(loadPlan(p.root, p.config), "M1")), "the budget ask is in the note");
  assert.match(note, /## This machine at pause time/);
  assert.match(note, /cpu: 8 cores/);
  assert.equal(existsSync(p.laneA), false);
  assert.equal(existsSync(p.laneB), false);
  assert.match(branches(p.root), /card\/T-M1-01/);
  assert.match(branches(p.root), /card\/T-M2-01/);
  assert.equal(evOf(p.root, "T-M1-01").paused, "2026-03-04T10:00:00.000Z");
  assert.equal(evOf(p.root, "T-M2-01").paused, "2026-03-04T10:00:00.000Z");
  assert.equal("paused" in evOf(p.root, "T-M1-02"), false, "a main-folder card is only listed");
  assert.equal(git(p.root, "log", "-1", "--format=%s"), PAUSE.subject);
  assert.equal(git(p.root, "status", "--porcelain"), "");
  assert.match(git(p.root, "show", "--name-only", "--format=", "HEAD"), new RegExp(RESUME_FILE.replace(/[./]/g, "\\$&")));
  assert.equal(readFileSync(join(p.root, "docs/plan/milestones/M1.md"), "utf8").includes("status: paused"), false, "no milestone status is changed");
});

test("PAUSE-AC-02 a second pause rewrites the note and lists the closed lanes as closed; the paused time stays", async () => {
  const p = await project();
  pause(p.ctx, {});
  const first = evOf(p.root, "T-M1-01").paused;
  const r = pause({ ...p.ctx, now: () => new Date("2026-03-09T10:00:00.000Z") }, {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /T-M1-01: worktree .* already closed by an earlier pause/);
  assert.equal(evOf(p.root, "T-M1-01").paused, first);
  assert.match(readFileSync(join(p.root, RESUME_FILE), "utf8"), /2026-03-09/);
  assert.equal(git(p.root, "status", "--porcelain"), "");
});

test("PAUSE-AC-03 a lane worktree with an uncommitted file is kept and named, the other is closed, exit 1", async () => {
  const p = await project();
  write(p.laneA, "src/draft.txt", "unsaved\n");
  const r = pause(p.ctx, {});
  const out = r.lines.join("\n");
  assert.equal(r.exit, 1, out);
  assert.match(out, /T-M1-01: ✗ uncommitted files in .*src\/draft\.txt/);
  assert.equal(existsSync(join(p.laneA, "src/draft.txt")), true, "no work lost");
  assert.equal(existsSync(p.laneB), false);
  assert.equal("paused" in evOf(p.root, "T-M1-01"), false);
  assert.equal(typeof evOf(p.root, "T-M2-01").paused, "string");
  assert.match(readFileSync(join(p.root, RESUME_FILE), "utf8"), /T-M1-01 .*kept open: uncommitted files/);
});

test("PAUSE-AC-03 a main folder with an uncommitted file is refused by name before anything changes", async () => {
  const p = await project();
  write(p.root, "stray.txt", "x\n");
  assert.throws(() => pause(p.ctx, {}), (e) => e instanceof task.TaskError && /uncommitted files/.test(e.message) && e.message.includes("stray.txt"));
  assert.equal(existsSync(p.laneA), true);
  assert.equal(existsSync(join(p.root, RESUME_FILE)), false);
});

test("PAUSE-AC-03 a lane worktree already removed by hand is recorded as paused with 'worktree already gone'", async () => {
  const p = await project();
  rmSync(p.laneB, { recursive: true, force: true });
  assert.match(trees(p.root), /T-M2-01/, "git still lists the folder deleted by hand");
  const r = pause(p.ctx, {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /T-M2-01: worktree .* already gone — recorded as paused/);
  assert.equal(typeof evOf(p.root, "T-M2-01").paused, "string");
  assert.match(readFileSync(join(p.root, RESUME_FILE), "utf8"), /worktree already gone/);
  assert.doesNotMatch(trees(p.root), /T-M2-01/, "pruned from git's list");
  const back = resume(p.ctx);
  assert.equal(back.exit, 0, back.lines.join("\n"));
  assert.equal(git(p.laneB, "branch", "--show-current"), "card/T-M2-01", "resume reopens the card");
});

test("PAUSE-AC-03 pause and resume are refused in a lane, and while the merge lock is held", async () => {
  const p = await project();
  assert.throws(() => pause(ctxOf(p.laneA, p.config), {}), (e) => e instanceof task.TaskError && /worktree of lane/.test(e.message));
  assert.throws(() => resume(ctxOf(p.laneA, p.config)), (e) => e instanceof task.TaskError && /worktree of lane/.test(e.message));
  const lock = join(p.root, ".git", "MERGE_LOCK");
  writeFileSync(lock, JSON.stringify({ pid: process.pid, card: "T-M1-01", token: "t", at: new Date().toISOString() }));
  try {
    assert.throws(() => pause(p.ctx, {}), (e) => e instanceof task.TaskError);
    assert.throws(() => resume(p.ctx), (e) => e instanceof task.TaskError);
  } finally {
    writeFileSync(lock, "");
    git(p.root, "worktree", "list");
  }
});

test("PAUSE-AC-04 workflow.pause.clean removes the untracked dist/x and refuses the tracked src/a.js; nothing under src/ is deleted", async () => {
  const { root, config } = await planRepo({ config: { workflow: { pause: { clean: ["dist/**", "src/**"] } } }, cards: [{ id: "T-M1-01" }] });
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\n");
  write(root, "src/a.js", "tracked\n");
  commitAll(root, "src");
  write(root, "dist/x", "built\n");
  write(root, "dist/deep/y", "built\n");
  const plan = planClean(root, config, config.workflow.pause.clean);
  assert.deepEqual(plan.remove.map((u) => u.path), ["dist/"]);
  assert.deepEqual(plan.refused.map((f) => f.path), ["src/a.js"]);
  const r = pause(ctxOf(root, config), {});
  const out = r.lines.join("\n");
  assert.equal(r.exit, 1, out);
  assert.match(out, /removed dist\/ — /);
  assert.match(out, /✗ src\/a\.js matches "src\/\*\*" but git tracks it — not deleted/);
  assert.equal(existsSync(join(root, "dist/x")), false);
  assert.equal(readFileSync(join(root, "src/a.js"), "utf8"), "tracked\n");
});

test("PAUSE-AC-04 a glob that leaves the repository is refused before anything changes; a link is never followed", async () => {
  const bad = await planRepo({ config: { workflow: { pause: { clean: ["dist/**", "../outside/**"] } } }, cards: [{ id: "T-M1-01" }] });
  write(bad.root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\n");
  commitAll(bad.root, "ignore");
  write(bad.root, "dist/x", "built\n");
  assert.throws(() => pause(ctxOf(bad.root, bad.config), {}), (e) => e instanceof task.TaskError && /not inside the repository/.test(e.message));
  assert.equal(existsSync(join(bad.root, "dist/x")), true, "nothing was deleted");
  assert.deepEqual(pauseLib.cleanProblems(["/etc/**", "C:/x/**", "a\\b", "ok/**"]).length, 3);

  const { root, config } = await planRepo({ config: { workflow: { pause: { clean: ["dist/**"] } } }, cards: [{ id: "T-M1-01" }] });
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\n");
  commitAll(root, "ignore");
  const outside = tmp();
  write(outside, "keep.txt", "keep\n");
  mkdirSync(join(root, "dist"), { recursive: true });
  try {
    symlinkSync(outside, join(root, "dist", "link"), "dir");
  } catch {
    return; // this system does not allow links: nothing to test
  }
  const r = pause(ctxOf(root, config), {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  assert.equal(readFileSync(join(outside, "keep.txt"), "utf8"), "keep\n", "the target of the link is untouched");
});

test("PAUSE-AC-05 resume prints the note and puts both worktrees back on their branches with their commits; paused is cleared and the evidence is as before", async () => {
  const p = await project();
  const before = { a: readFileSync(join(p.root, evFile("T-M1-01")), "utf8"), b: readFileSync(join(p.root, evFile("T-M2-01")), "utf8") };
  const laneHead = git(p.laneA, "rev-parse", "HEAD");
  pause(p.ctx, {});
  const r = resume(p.ctx);
  const out = r.lines.join("\n");
  assert.equal(r.exit, 0, out);
  assert.match(out, /^# Resume note/);
  assert.match(out, /reopened T-M1-01/);
  assert.match(out, /reopened T-M2-01/);
  for (const [dir, branch] of [[p.laneA, "card/T-M1-01"], [p.laneB, "card/T-M2-01"]]) {
    assert.equal(existsSync(dir), true);
    assert.equal(git(dir, "branch", "--show-current"), branch);
    assert.equal(readFileSync(join(dir, ".saf-lane.json"), "utf8").includes('"lane"'), true);
  }
  assert.equal(git(p.laneA, "rev-parse", "HEAD"), laneHead, "the lane's commits are where they were");
  assert.equal(readFileSync(join(p.laneA, "src/alpha.txt"), "utf8"), "alpha\n");
  assert.equal(readFileSync(join(p.root, evFile("T-M1-01")), "utf8"), before.a);
  assert.equal(readFileSync(join(p.root, evFile("T-M2-01")), "utf8"), before.b);
  assert.equal(git(p.root, "status", "--porcelain"), "");
  const again = resume(p.ctx);
  assert.match(again.lines.join("\n"), /no paused card — nothing to reopen/);
  assert.equal(again.exit, 0);
});

test("PAUSE-AC-05 resume keeps missing lanes paused behind a linked worktree directory", async () => {
  const p = await project();
  const { exit } = pause(p.ctx, {});
  assert.equal(exit, 0);
  const outside = tmp("saf-linked-worktrees-");
  const base = dirname(p.laneA);
  rmSync(base, { recursive: true, force: true });
  symlinkSync(outside, base, "junction");

  const before = trees(p.root);
  const result = resume(p.ctx);
  const out = result.lines.join("\n");
  assert.equal(result.exit, 1, out);
  assert.match(out, /T-M1-01 not reopened: \.claude\/worktrees is a link/);
  assert.match(out, /T-M2-01 not reopened: \.claude\/worktrees is a link/);
  assert.equal(trees(p.root), before);
  assert.deepEqual(readdirSync(outside), []);
  assert.equal(typeof evOf(p.root, "T-M1-01").paused, "string");
});

test("PAUSE-AC-05 a card whose branch is gone is listed with the reason and left; the others are reopened (exit 1)", async () => {
  const p = await project();
  pause(p.ctx, {});
  git(p.root, "branch", "-D", "card/T-M2-01");
  const r = resume(p.ctx);
  const out = r.lines.join("\n");
  assert.equal(r.exit, 1, out);
  assert.match(out, /✗ T-M2-01 not reopened: .*branch card\/T-M2-01 is gone/);
  assert.match(out, /reopened T-M1-01/);
  assert.equal(typeof evOf(p.root, "T-M2-01").paused, "string", "left for the owner");
  assert.equal(existsSync(p.laneB), false);
});

test("PAUSE-AC-05 resume does not overwrite a folder that is there: one on another branch is refused", async () => {
  const p = await project();
  pause(p.ctx, {});
  mkdirSync(p.laneA, { recursive: true });
  write(p.laneA, "mine.txt", "mine\n");
  const r = resume(p.ctx);
  assert.equal(r.exit, 1, r.lines.join("\n"));
  assert.equal(readFileSync(join(p.laneA, "mine.txt"), "utf8"), "mine\n");
});

test("PAUSE-AC-05 a worktree path in the evidence that leaves the worktree folder is never opened or removed", async () => {
  const p = await project();
  pause(p.ctx, {});
  const raw = evOf(p.root, "T-M1-01");
  write(p.root, evFile("T-M1-01"), { ...raw, worktree: "../escape" });
  commitAll(p.root, "hostile evidence");
  const r = resume(p.ctx);
  assert.match(r.lines.join("\n"), /✗ T-M1-01 not reopened: .*not a path inside/);
  assert.equal(existsSync(join(p.root, "..", "escape")), false);
  const q = await project();
  const ev = evOf(q.root, "T-M1-01");
  write(q.root, evFile("T-M1-01"), { ...ev, worktree: "/tmp/elsewhere" });
  commitAll(q.root, "hostile evidence");
  const rp = pause(q.ctx, {});
  assert.match(rp.lines.join("\n"), /T-M1-01: ✗ .*not a path inside/);
  assert.equal(existsSync(q.laneA), true, "the real worktree was not touched");
});

test("PAUSE-AC-06 the session summary shows the paused line naming the note while any evidence has paused", async () => {
  const p = await project();
  assert.equal(sessionContext(loadPlan(p.root, p.config)).includes("Paused"), false);
  pause(p.ctx, {});
  const line = sessionContext(loadPlan(p.root, p.config)).split("\n").find((l) => l.startsWith("Paused"));
  assert.equal(line, `Paused 2026-03-04 — read ${RESUME_FILE}`);
  resume(p.ctx);
  assert.equal(sessionContext(loadPlan(p.root, p.config)).includes("Paused"), false);
});

test("PAUSE-AC-06 the paused line is written in the project's document language and en and th have the same note words", async () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(text.TEXT.th.pause), keys(text.TEXT.en.pause));
  assert.equal(typeof text.TEXT.th.sessionPaused, "function");
  assert.notEqual(text.TEXT.th.sessionPaused("d", "f"), text.TEXT.en.sessionPaused("d", "f"));
});

test("PAUSE-AC-02 the CLI takes only --dry-run once for pause and nothing for resume (exit 2), and runs for real", async () => {
  const p = await project();
  for (const args of [["pause", "--bogus"], ["pause", "--dry-run", "--dry-run"], ["pause", "extra"], ["resume", "--dry-run"], ["resume", "x"]]) {
    const r = cli(p.root, "task", ...args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, /usage: /);
  }
  assert.equal(existsSync(p.laneA), true, "nothing was done");
  const dry = cli(p.root, "task", "pause", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /would close/);
  assert.equal(existsSync(p.laneA), true);
});

test("PAUSE-AC-02 workflow.pause.clean defaults to an empty list, the schema takes only a list of texts, task:pause and task:resume are engine scripts and in the Commands block", () => {
  assert.deepEqual(cfg.resolveConfig({ version: 1 }).workflow.pause.clean, []);
  assert.deepEqual(cfg.validateConfig({ version: 1, workflow: { pause: { clean: ["dist/**"] } } }), []);
  assert.ok(cfg.validateConfig({ version: 1, workflow: { pause: { clean: "dist" } } }).length > 0);
  assert.ok(cfg.validateConfig({ version: 1, workflow: { pause: { other: [] } } }).length > 0);
  assert.equal(cfg.ENGINE_SCRIPTS["task:pause"], "task pause");
  assert.equal(cfg.ENGINE_SCRIPTS["task:resume"], "task resume");
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  assert.equal(pkg.scripts["task:pause"], "node tools/saf/bin/saf.mjs task pause");
  assert.equal(pkg.scripts["task:resume"], "node tools/saf/bin/saf.mjs task resume");
  for (const lang of ["en", "th"]) {
    const tpl = readFileSync(join(REPO, "kit", "tools-saf", "templates", lang, "CLAUDE.template.md"), "utf8");
    assert.match(tpl, /^\{\{cmd\.taskPause\}\}/m, lang);
    assert.match(tpl, /^\{\{cmd\.taskResume\}\}/m, lang);
  }
  assert.match(readFileSync(join(REPO, "CLAUDE.md"), "utf8"), /^npm run task:pause -- \[--dry-run\] +#/m);
  assert.match(readFileSync(join(REPO, "CLAUDE.md"), "utf8"), /^npm run task:resume +#/m);
});

test("PAUSE-AC-03 a lane with a git-ignored file that resume does not put back stays open, named in the output, the dry run and the note", async () => {
  const p = await project();
  write(p.laneA, ".env", "SECRET_FREE=1\n");
  const dry = pause(p.ctx, { dryRun: true });
  assert.match(dry.lines.join("\n"), /T-M1-01: ✗ git-ignored files in .* that resume does not put back: \.env — worktree kept \(would be kept\)/);
  assert.equal(existsSync(p.laneA), true);
  const r = pause(p.ctx, {});
  assert.equal(r.exit, 1, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /T-M1-01: ✗ git-ignored files in .*: \.env/);
  assert.equal(readFileSync(join(p.laneA, ".env"), "utf8"), "SECRET_FREE=1\n", "no work lost");
  assert.equal("paused" in evOf(p.root, "T-M1-01"), false);
  assert.match(readFileSync(join(p.root, RESUME_FILE), "utf8"), /T-M1-01 .*kept open: git-ignored files .*\.env/);
  assert.equal(existsSync(p.laneB), false, "the clean lane was still closed");
});

test("PAUSE-AC-03 the lane label, the laneEnv copy while it equals its source, and the install output do not keep a lane open; a changed copy does", async () => {
  const p = await project({ stack: { packageManager: "npm" }, workflow: { laneInstall: "npm ci", laneEnv: { from: "env.test", to: ".env.local" } } });
  assert.equal(readFileSync(join(p.laneA, ".env.local"), "utf8"), "PORT=1\n");
  mkdirSync(join(p.laneA, "node_modules", "pkg"), { recursive: true });
  write(p.laneA, "node_modules/pkg/index.js", "x\n");
  write(p.laneB, ".env.local", "PORT=2\n");
  const r = pause(p.ctx, {});
  assert.equal(existsSync(p.laneA), false, r.lines.join("\n"));
  assert.equal(existsSync(p.laneB), true);
  assert.match(r.lines.join("\n"), /T-M2-01: ✗ git-ignored files in .*: \.env\.local/);
  assert.match(readFileSync(join(p.root, RESUME_FILE), "utf8"), /npm run task:resume/, "the note names the commands of the project's package manager");
});

test("PAUSE-AC-03 a lane on a detached HEAD is kept with the reason and nothing is lost", async () => {
  const p = await project();
  git(p.laneA, "checkout", "-q", "--detach");
  const r = pause(p.ctx, {});
  assert.equal(r.exit, 1, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /T-M1-01: ✗ .* is on a detached HEAD, not on its card branch card\/T-M1-01/);
  assert.equal(existsSync(p.laneA), true);
  assert.equal("paused" in evOf(p.root, "T-M1-01"), false);
  git(p.laneA, "checkout", "-q", "-b", "other");
  assert.match(pause(p.ctx, {}).lines.join("\n"), /is on branch other, not on its card branch/);
});

test("PAUSE-AC-02 the note shows how many open owner questions a card has", async () => {
  const q = `---\nid: T-M1-01\nmilestone: M1\ntitle: asks\nsize: M\nrole: implementer\ntouch:\n  - "src/**"\ndont_touch: []\ndepends: []\nscenarios: []\n---\n\n# T-M1-01\n\n## Owner questions\n\n- [ ] first?\n- [ ] second?\n- [x] settled\n\n## Done when\n\n- \`true\`\n`;
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01" }], files: { "docs/plan/tasks/M1/T-M1-01.md": q } });
  const r = pause(ctxOf(root, config), {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  assert.match(readFileSync(join(root, RESUME_FILE), "utf8"), /- T-M1-01 has 2 open owner question\(s\) in its card file/);
});

test("PAUSE-AC-02 a note, or a folder above it, that is a link is refused before anything changes; the same guard stops a restore through a link", async () => {
  const p = await project();
  const outside = tmp();
  mkdirSync(join(p.root, "docs/plan/notes"), { recursive: true });
  rmSync(join(p.root, "docs/plan/notes"), { recursive: true, force: true });
  try {
    symlinkSync(outside, join(p.root, "docs/plan/notes"), "dir");
  } catch {
    return; // this system does not allow links
  }
  commitAll(p.root, "notes is a link");
  assert.throws(() => pause(p.ctx, {}), (e) => e instanceof task.TaskError && /docs\/plan\/notes is a link/.test(e.message) && /nothing was changed/.test(e.message));
  assert.equal(existsSync(p.laneA), true, "no worktree was closed");
  assert.equal(existsSync(join(outside, "resume.md")), false, "nothing written through the link");
});

test("PAUSE-AC-04 two globs that reach the same folder count it once; a link in the glob's path is not followed; a nested repository and the worktree folder are not entered", async () => {
  const { root, config } = await planRepo({ config: { workflow: { pause: { clean: ["dist/**", "dist/sub/**", "dist/sub/**", "linked/sub/**", ".claude/**"] } } }, cards: [{ id: "T-M1-01" }] });
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\nlinked\n");
  commitAll(root, "ignore");
  write(root, "dist/sub/a.txt", "a".repeat(1024));
  write(root, "dist/b.txt", "b".repeat(1024));
  write(root, "dist/nested/.git/HEAD", "ref: refs/heads/x\n");
  write(root, "dist/nested/keep.txt", "keep\n");
  write(root, ".claude/worktrees/keep/f.txt", "keep\n");
  const plan = planClean(root, config, config.workflow.pause.clean);
  assert.deepEqual(plan.remove.map((u) => u.path).sort(), ["dist/b.txt", "dist/sub/"], "dist/sub/ once, nothing inside dist/nested, nothing under the worktree folder");
  const outside = tmp();
  write(outside, "sub/keep.txt", "keep\n");
  let linked = true;
  try {
    symlinkSync(outside, join(root, "linked"), "dir");
  } catch {
    linked = false;
  }
  const r = pause(ctxOf(root, config), {});
  assert.equal(r.exit, 0, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /freed 2\.0 KiB/);
  assert.equal(existsSync(join(root, "dist/nested/keep.txt")), true);
  assert.equal(existsSync(join(root, ".claude/worktrees/keep/f.txt")), true);
  if (linked) assert.equal(readFileSync(join(outside, "sub/keep.txt"), "utf8"), "keep\n");
});

test("PAUSE-AC-04 a folder git cannot read is named as not readable (exit 1), not a stack trace", async () => {
  if (process.platform === "win32" || process.getuid?.() === 0) return; // modes are not reliable there
  const { root, config } = await planRepo({ config: { workflow: { pause: { clean: ["dist/**"] } } }, cards: [{ id: "T-M1-01" }] });
  write(root, ".gitignore", ".saf-lane.json\n.claude/worktrees/\ndist/\n");
  commitAll(root, "ignore");
  write(root, "dist/locked/f.txt", "x\n");
  chmodSync(join(root, "dist/locked"), 0o000);
  try {
    const r = pause(ctxOf(root, config), {});
    assert.equal(r.exit, 1, r.lines.join("\n"));
    assert.ok(r.lines.includes("✗ dist/locked is not readable — skipped"), r.lines.join("\n"));
    assert.equal(planClean(root, config, ["dist/**"]).unreadable[0], "dist/locked");
  } finally {
    chmodSync(join(root, "dist/locked"), 0o755);
  }
});

test("PAUSE-AC-05 a paused card whose evidence names a branch other than card/<id> is not reopened; a failed install says the worktree is back and still paused", async () => {
  const p = await project();
  pause(p.ctx, {});
  write(p.root, evFile("T-M1-01"), { ...evOf(p.root, "T-M1-01"), branch: "card/other" });
  commitAll(p.root, "odd branch");
  assert.match(resume(p.ctx).lines.join("\n"), /✗ T-M1-01 not reopened: .*branch card\/other is not card\/T-M1-01/);
  write(p.root, evFile("T-M1-01"), { ...evOf(p.root, "T-M1-01"), branch: "card/T-M1-01" });
  commitAll(p.root, "fixed");
  const r = resume(ctxOf(p.root, p.config, { install: "boom", runSync: () => 1 }));
  assert.match(r.lines.join("\n"), /✗ T-M1-01 not reopened: T-M1-01: worktree .* reopened on branch card\/T-M1-01 but step 5 failed: boom exited 1 — it is still marked paused/);
  assert.equal(typeof evOf(p.root, "T-M1-01").paused, "string");
  assert.equal(existsSync(p.laneA), true);
});

test("PAUSE-AC-06 a card that is done no longer counts as paused", async () => {
  const p = await project();
  pause(p.ctx, {});
  write(p.root, evFile("T-M1-01"), { ...evOf(p.root, "T-M1-01"), status: "done" });
  write(p.root, evFile("T-M2-01"), { ...evOf(p.root, "T-M2-01"), status: "done" });
  assert.equal(sessionContext(loadPlan(p.root, p.config)).includes("Paused"), false);
});

test("PAUSE-AC-02 a failing pre-commit hook rolls the pause back: files restored, evidence not paused, the closed worktrees reopened on their branches, the lock released", async () => {
  const p = await project();
  const hook = join(p.root, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  const before = { head: heads(p.root), a: readFileSync(join(p.root, evFile("T-M1-01")), "utf8") };
  assert.throws(() => pause(p.ctx, {}), (e) => e instanceof task.TaskError && /writing the note failed/.test(e.message) && /worktrees reopened from their branches: T-M1-01, T-M2-01/.test(e.message));
  assert.equal(heads(p.root), before.head);
  assert.equal(readFileSync(join(p.root, evFile("T-M1-01")), "utf8"), before.a);
  assert.equal(existsSync(join(p.root, RESUME_FILE)), false);
  assert.equal(git(p.root, "status", "--porcelain"), "");
  for (const [dir, b] of [[p.laneA, "card/T-M1-01"], [p.laneB, "card/T-M2-01"]]) assert.equal(git(dir, "branch", "--show-current"), b);
  assert.equal(existsSync(lockPath(p.root)), false, "the lock is released after the throw");
});

test("PAUSE-AC-02 the merge lock is held by the pause while it runs (named as a task:pause run) and a stale lock is taken over with one line", async () => {
  const p = await project();
  let seen = null;
  const spy = { ...probe, machine: () => {
    seen = JSON.parse(readFileSync(lockPath(p.root), "utf8"));
    return probe.machine();
  } };
  pause({ ...p.ctx, probe: spy }, {});
  assert.equal(seen?.card, "task:pause");
  assert.equal(seen?.pid, process.pid);
  assert.equal(existsSync(lockPath(p.root)), false, "released after the run");
  const q = await project();
  const dead = spawnSync(process.execPath, ["-e", "0"], { stdio: "ignore" }).pid;
  writeFileSync(lockPath(q.root), `${JSON.stringify({ card: "T-M9-09", pid: dead, at: "2026-12-13T10:00:00.000Z", token: "old" })}\n`);
  const r = pause(q.ctx, {});
  assert.equal(r.lines.filter((l) => /stale merge lock of T-M9-09 .*is not running\) — taken over/.test(l)).length, 1, r.lines.join("\n"));
});

test("PAUSE-AC-02 a restore through a link is refused: when the note commit fails and a folder of a saved file turned into a link, nothing is written through it", async () => {
  const p = await project();
  const outside = tmp();
  const hook = join(p.root, ".git", "hooks", "pre-commit");
  // the hook swaps docs/plan/notes for a link after the note was written, then fails the commit
  writeFileSync(hook, `#!/bin/sh\nrm -rf docs/plan/notes && ln -s "${outside}" docs/plan/notes || exit 1\nexit 1\n`);
  chmodSync(hook, 0o755);
  if (process.platform === "win32") return;
  assert.throws(() => pause(p.ctx, {}), (e) => e instanceof task.TaskError && /not restored: .*is a link/.test(e.message));
  assert.deepEqual(readdirSync(outside), [], "nothing was written through the link");
});
