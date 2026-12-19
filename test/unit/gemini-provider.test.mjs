import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, gitRepo, lib, planRepo, write } from "../helpers.mjs";

after(cleanup);
const read = (root, path) => readFileSync(join(root, path), "utf8");
const run = (cwd, script, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
const cli = (root, command, ...args) => run(root, join(REPO, "bin", "cli.mjs"), command, "--dir", root, ...args);
const sync = (root) => run(root, join("tools", "saf", "bin", "gemini.mjs"), "sync");
const geminiSkill = ".agents/skills/safgemini/SKILL.md";
const setupSkill = ".agents/skills/saf-saf-setup/SKILL.md";
const ok = (result) => assert.equal(result.status, 0, result.stderr);

test("GEM-AC-01 installer help, integration files and next actions match the selected provider", () => {
  assert.match(cli(REPO, "help").stdout, /claude\|codex\|both\|gemini\|all/);
  for (const target of ["", "claude", "codex", "both", "gemini", "all"]) {
    const root = gitRepo();
    const result = cli(root, "init", ...(target ? ["--provider", target] : []));
    ok(result);
    const gemini = ["gemini", "all"].includes(target);
    const codex = ["codex", "both", "all"].includes(target);
    for (const path of ["AGENTS.md", ".codex/hooks.json", ".agents/skills/saf/SKILL.md"]) {
      assert.equal(existsSync(join(root, path)), codex, path);
    }
    for (const path of ["GEMINI.md", geminiSkill]) {
      assert.equal(existsSync(join(root, path)), gemini, path);
    }
    assert.ok(existsSync(join(root, ".claude", "skills", "saf-setup", "SKILL.md")));
    if (gemini) {
      assert.match(result.stdout, /Gemini.*\.claude\/skills\/saf-setup\/SKILL.md/);
      assert.ok(existsSync(join(root, setupSkill)));
    }
    assert.equal(/Next: open Claude/.test(result.stdout), !["codex", "gemini"].includes(target));
  }

  const root = gitRepo();
  assert.notEqual(cli(root, "init", "--provider", "other").status, 0);
  assert.deepEqual(readdirSync(root), [".git"]);
  ok(cli(root, "init"));
  const before = read(root, "tools/saf/bin/handoff.mjs");
  assert.notEqual(cli(root, "upgrade", "--provider", "other").status, 0);
  assert.equal(read(root, "tools/saf/bin/handoff.mjs"), before);
  assert.ok(!existsSync(join(root, "GEMINI.md")));
});

test("GEM-AC-02 upgrade and repeat sync add reusable references and preserve custom instructions", () => {
  const root = gitRepo();
  write(root, "answers.json", { stack: { packageManager: "npm" } });
  ok(cli(root, "init", "--answers", join(root, "answers.json"), "--provider", "both"));
  const legacy = read(root, ".agents/skills/saf/SKILL.md");
  write(root, "GEMINI.md", "custom project policy\r\n");
  write(root, geminiSkill, "custom skill\r\n");
  const upgraded = cli(root, "upgrade", "--provider", "all");
  ok(upgraded);
  assert.match(upgraded.stdout, /Gemini.*node tools\/saf\/bin\/handoff.mjs/);
  write(root, ".claude/skills/check-local/SKILL.md", "local skill\n");
  for (let i = 0; i < 2; i++) {
    const synced = sync(root);
    ok(synced);
    for (const path of ["GEMINI.md", geminiSkill]) assert.ok(synced.stdout.includes(path));
    assert.match(synced.stdout, /node tools\/saf\/bin\/handoff.mjs/);
  }
  assert.equal(read(root, "GEMINI.md"), "custom project policy\r\n");
  assert.equal(read(root, geminiSkill), "custom skill\r\n");
  assert.equal(read(root, ".agents/skills/saf/SKILL.md"), legacy);
  assert.match(read(root, ".agents/skills/saf-check-local/SKILL.md"), /\.claude\/skills\/check-local\/SKILL.md/);
  assert.equal(readdirSync(join(root, ".agents", "skills")).filter((name) => name === "saf-check-local").length, 1);

  const fresh = gitRepo();
  ok(cli(fresh, "init", "--provider", "all", "--answers", join(root, "answers.json")));
  for (const path of ["GEMINI.md", geminiSkill, setupSkill, ".agents/skills/saf-handoff/SKILL.md"]) {
    assert.equal(read(fresh, path).replace(/\r\n/g, "\n"), read(REPO, path).replace(/\r\n/g, "\n"));
  }
  assert.match(read(fresh, "GEMINI.md"), /\.claude\/agents\/<role>\.md/);
  assert.match(read(fresh, "GEMINI.md"), /\.claude\/rules/);
  assert.ok(existsSync(join(fresh, ".claude", "agents", "spec-reviewer.md")));
});

test("GEM-AC-03 linked instruction destinations are refused and linked skill sources are skipped", (t) => {
  const external = gitRepo();
  write(external, "SKILL.md", "external");
  const target = join(external, "SKILL.md");
  const fileRoot = gitRepo();
  try {
    symlinkSync(target, join(fileRoot, "GEMINI.md"), "file");
  } catch (error) {
    if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;
    t.skip("Creating symlinks is unavailable");
    return;
  }
  const install = cli(fileRoot, "init", "--provider", "gemini");
  assert.notEqual(install.status, 0);
  assert.match(install.stderr, /Unsafe.*GEMINI\.md/);
  assert.equal(read(external, "SKILL.md"), "external");

  const root = gitRepo();
  ok(cli(root, "init", "--provider", "gemini"));
  symlinkSync(external, join(root, ".agents", "skills", "saf-linked-dir"), "junction");
  write(root, ".claude/skills/linked-dir/SKILL.md", "real source");
  const denied = sync(root);
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /Unsafe.*saf-linked-dir/);
  assert.equal(read(external, "SKILL.md"), "external");

  const sharedRoot = gitRepo();
  write(sharedRoot, ".claude/README.md", "local");
  symlinkSync(external, join(sharedRoot, ".claude", "skills"), "junction");
  const unsafeSetup = cli(sharedRoot, "init", "--provider", "gemini");
  assert.notEqual(unsafeSetup.status, 0);
  assert.match(unsafeSetup.stderr, /Unsafe.*skills/);
  assert.ok(!existsSync(join(external, "saf-setup")));

  const sourceRoot = gitRepo();
  ok(cli(sourceRoot, "init", "--provider", "gemini"));
  write(sourceRoot, ".claude/skills/linked-file/README.md", "local");
  symlinkSync(target, join(sourceRoot, ".claude", "skills", "linked-file", "SKILL.md"), "file");
  symlinkSync(external, join(sourceRoot, ".claude", "skills", "outside"), "junction");
  ok(sync(sourceRoot));
  for (const name of ["saf-linked-file", "saf-outside"]) {
    assert.ok(!existsSync(join(sourceRoot, ".agents", "skills", name)));
  }
});

test("GEM-AC-04 Gemini handoff stays read-only and respects dirty, stale, verified and held states", async () => {
  const id = "T-M1-01";
  const { startCard, verifyCard } = await lib("task.mjs");
  const { recordReview } = await lib("reviews.mjs");
  const { root, config } = await planRepo({ config: { workflow: { lanes: { code: 3, main: 1 } } }, cards: [{ id }] });
  ok(cli(root, "init", "--provider", "gemini"));
  commitAll(root, "install Gemini");
  const { worktree } = startCard(fakeCtx(root, config), id, { worktree: true });
  const lane = join(root, worktree);
  const evidence = "docs/plan/evidence/T-M1-01.json";
  const docs = read(lane, "GEMINI.md");
  const command = /node (tools\/saf\/bin\/handoff\.mjs)/.exec(docs)[1];
  const snapshot = () => [root, lane].map((dir) => [
    git(dir, "rev-parse", "HEAD"), git(dir, "status", "--porcelain"),
    git(dir, "diff"), git(dir, "diff", "--cached"), read(dir, evidence),
  ]);
  function relevantLane(next) {
    const before = snapshot();
    const states = [root, lane].map((dir) => {
      const result = run(dir, join(dir, command));
      ok(result);
      return JSON.parse(result.stdout);
    });
    assert.deepEqual(states[0], states[1]);
    const [state] = states[0];
    assert.equal(state.id, id);
    assert.equal(realpathSync.native(state.lane), realpathSync.native(lane));
    assert.match(state.next, next);
    assert.deepEqual(snapshot(), before);
    return state;
  }

  write(lane, "src/work.ts", "unfinished");
  git(lane, "add", "src/work.ts");
  write(lane, "src/work.ts", "uncommitted edit");
  assert.match(relevantLane(/task:verify/).changes, /AM src\/work.ts/);
  assert.equal(read(lane, "src/work.ts"), "uncommitted edit");

  await verifyCard(fakeCtx(lane, config), id);
  commitAll(lane, "source and evidence together");
  relevantLane(/task:verify/);
  await verifyCard(fakeCtx(lane, config), id);
  commitAll(lane, "evidence only");
  relevantLane(/independent reviewer/);

  for (let round = 1; round <= 2; round++) {
    recordReview(fakeCtx(root, config), id, "fail", { kinds: ["docs"], note: "Review correction" });
    if (round === 1) {
      write(lane, "src/work.ts", "corrected");
      commitAll(lane, "correct source");
      await verifyCard(fakeCtx(lane, config), id);
      commitAll(lane, "evidence after correction");
    }
  }
  assert.equal(relevantLane(/Stop.*owner decision/).stop, "held");
});

test("GEM-AC-02 a kit-only upgrade still gives first setup instructions", () => {
  const root = gitRepo();
  ok(cli(root, "init"));
  const upgraded = cli(root, "upgrade", "--provider", "gemini");
  ok(upgraded);
  assert.match(upgraded.stdout, /Gemini.*\.claude\/skills\/saf-setup\/SKILL.md/);
  assert.doesNotMatch(upgraded.stdout, /Gemini:.*to resume/);
  assert.ok(existsSync(join(root, ".saf", "manifest.json")));
  assert.ok(!existsSync(join(root, "docs", "plan", "STATE.md")));
});

test("GEM-AC-02 a shared skill named gemini coexists with the Gemini entry in either installation order", () => {
  const shared = ".agents/skills/saf-gemini/SKILL.md";
  for (const target of ["both", "gemini"]) {
    const root = gitRepo();
    ok(cli(root, "init", "--provider", target));
    write(root, ".claude/skills/gemini/SKILL.md", "Project skill for Gemini");
    if (target === "both") ok(run(root, join("tools", "saf", "bin", "codex.mjs"), "sync"));
    ok(cli(root, "upgrade", "--provider", "all"));
    ok(sync(root));
    assert.match(read(root, shared), /\.claude\/skills\/gemini\/SKILL.md/);
    assert.match(read(root, geminiSkill), /Read GEMINI\.md/);
  }
});

test("GEM-AC-03 installation refuses linked core skill directories or files before writing", (t) => {
  for (const command of ["init", "upgrade"]) {
    for (const kind of ["folder", "file"]) {
      const root = gitRepo();
      const external = gitRepo();
      ok(cli(root, "init"));
      write(root, "answers.json", { stack: { packageManager: "npm" } });
      const skill = join(root, ".claude", "skills", "handoff");
      const destination = join(external, "SKILL.md");
      if (kind === "file") write(root, ".claude/skills/handoff/README.md", "custom");
      try {
        if (kind === "folder") symlinkSync(external, skill, "junction");
        else symlinkSync(destination, join(skill, "SKILL.md"), "file");
      } catch (error) {
        if (!["EPERM", "EACCES", "ENOSYS"].includes(error.code)) throw error;
        t.skip("Creating symlinks is unavailable");
        return;
      }
      const answers = command === "init" ? ["--answers", join(root, "answers.json")] : [];
      const result = cli(root, command, "--provider", "gemini", ...answers);
      assert.notEqual(result.status, 0, `${command} followed a linked skill ${kind}`);
      assert.match(result.stderr, /Unsafe.*handoff/);
      assert.ok(!existsSync(destination));
      assert.ok(!existsSync(join(root, "GEMINI.md")));
    }
  }
});
