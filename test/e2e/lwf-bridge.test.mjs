import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const bridge = fileURLToPath(new URL("../../scripts/lwf-bridge.mjs", import.meta.url));
const engine = "tools/saf/bin/saf.mjs";
const handoff = ".agents/skills/lwf/scripts/handoff.mjs";
const legacy = "docs/plan/evidence/T-M1-01.json";
const id = "T-M101-01";

function run(dir, bin, args, status = 0) {
  const r = spawnSync(bin, args, { cwd: dir, encoding: "utf8" });
  if (status === null) assert.notEqual(r.status, 0, r.stdout + r.stderr);
  else assert.equal(r.status, status, r.stdout + r.stderr);
  return r.stdout + r.stderr;
}

const git = (dir, ...args) => run(dir, "git", ["--no-optional-locks", ...args]);
const saf = (dir, ...args) => run(dir, process.execPath, [engine, ...args]);
const install = (dir, flag, status = 0, extra = []) => run(dir, process.execPath, [bridge, "--dir", dir, ...extra, ...(flag ? [flag] : [])], status);
const handoffOf = (name) => `.agents/skills/${name}/scripts/handoff.mjs`;
const read = (dir, path) => readFileSync(join(dir, path), "utf8").replaceAll("\r\n", "\n");

function write(dir, path, data) {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function snapshot(dir, root = dir) {
  return Object.fromEntries(readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === ".git") return [];
    const file = join(dir, entry.name);
    return entry.isDirectory() ? Object.entries(snapshot(file, root)) : [[relative(root, file).split(sep).join("/"), readFileSync(file)]];
  }));
}

function fixture(t, { keep = false, name = "lwf" } = {}) {
  const label = name.toUpperCase();
  const parent = mkdtempSync(join(realpathSync.native(tmpdir()), "saf-lwf-"));
  if (!keep) t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, "project");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Fixture");
  git(dir, "config", "user.email", "fixture" + "@" + "example.invalid");
  for (const policy of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) write(dir, policy, "Existing project policy.");
  write(dir, "package.json", '{"scripts":{"task:state":"node tools/workflow/legacy.mjs"}}\n');
  write(dir, "tools/workflow/legacy.mjs", 'console.log("LWF script");\n');
  write(dir, "docs/plan/STATE.md", "LWF active card T-M1-01\n");
  write(dir, `.${name}/plan.md`, `${label} mirror\n`);
  write(dir, legacy, JSON.stringify({ id: "T-M1-01", status: "in_progress", worktree: ".claude/worktrees/T-M1-01", branch: "card/T-M1-01", legacyProof: true }));
  write(dir, "docs/plan/evidence/unknown.json", "[]");
  write(dir, "app.txt", "original\n");
  write(dir, ".gitignore", "/.claude/worktrees/\n*.json\n!package.json\n!docs/plan/evidence/*.json\n");
  write(dir, handoffOf(name), `console.log("${label} lane .claude/worktrees/T-M1-01 review held");\n`);
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "Initial fixture");
  git(dir, "worktree", "add", "-qb", "card/T-M1-01", ".claude/worktrees/T-M1-01");
  write(dir, ".claude/worktrees/T-M1-01/app.txt", "LWF draft\n");
  return dir;
}

test("LWF-AC-01 preview and repeat preserve active LWF and working changes", (t) => {
  const dir = fixture(t);
  write(dir, "app.txt", "dirty application\n");
  write(dir, "AGENTS.md", "Existing project policy.\r\nDirty policy.\r\n");
  const before = snapshot(dir);
  const head = git(dir, "rev-parse", "HEAD");
  assert.match(install(dir), /preview/i);
  assert.match(install(dir, "--dry-run"), /docs\/saf-plan\/STATE.md/);
  assert.deepEqual(snapshot(dir), before);
  install(dir, "--apply");
  assert.match(saf(dir, "config", "--check"), /valid/);
  saf(dir, "task", "state", "--check");
  assert.equal(saf(dir, "version").trim(), read(dirname(dirname(bridge)), "kit/tools-saf/VERSION").trim());
  const after = snapshot(dir);
  for (const [file, data] of Object.entries(before)) {
    const actual = policies.includes(file) ? after[file].subarray(0, data.length) : after[file];
    assert.deepEqual(actual, data, file);
  }
  assert.equal(git(dir, "rev-parse", "HEAD"), head);
  assert.match(install(dir, "--apply"), /no changes/i);
  assert.deepEqual(snapshot(dir), after);
});

test("LWF-AC-02 handoff runs LWF first and retains its output and failure", (t) => {
  const dir = fixture(t);
  install(dir, "--apply");
  const args = ["tools/saf/bin/handoff.mjs"];
  const output = run(dir, process.execPath, args);
  assert.match(output, /^LWF lane .*review held\s+[\s\S]*SAF[\s\S]*No active SAF cards/);
  assert.doesNotMatch(output, /Run task:next from main/i);
  for (const path of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".agents/skills/saf/SKILL.md", ".claude/commands/saf.md"]) {
    assert.match(read(dir, path), /node tools\/saf\/bin\/handoff\.mjs/);
    assert.match(read(dir, path), /binding/);
  }
  write(dir, handoff, 'console.log("LWF STOP: review held");\nprocess.exitCode = 7;\n');
  assert.match(run(dir, process.execPath, args, 7), /^LWF STOP: review held/);
});

test("LWF-AC-03 local diagnostics label legacy data and leave files unchanged", (t) => {
  const dir = fixture(t);
  install(dir, "--apply");
  const before = snapshot(dir);
  const output = run(dir, process.execPath, ["tools/saf/bin/lwf-status.mjs"]);
  assert.match(output, /docs\/plan\/evidence\/T-M1-01.json[\s\S]*in_progress[\s\S]*legacyProof/);
  assert.match(output, /unknown.json[\s\S]*unsupported/i);
  assert.match(output, /LWF remains authoritative/);
  assert.match(output, /SAF verification/);
  saf(dir, "config", "--check");
  saf(dir, "task", "state", "--check");
  saf(dir, "task", "lint");
  assert.deepEqual(snapshot(dir), before);
  write(dir, "docs/saf-discovery/fixture.json", "{}");
  assert.match(git(dir, "ls-files", "--others", "--exclude-standard"), /^docs\/saf-discovery\/fixture.json$/m);
});

test("LWF-AC-04 native worktree, verification, independent review gate and reporting coexist", (t) => {
  const keep = process.env.SAF_BRIDGE_KEEP_FIXTURE === "1";
  const dir = fixture(t, { keep });
  install(dir, "--apply");
  const protectedPaths = [legacy, ".lwf/plan.md", "docs/plan/STATE.md", "package.json", "tools/workflow/legacy.mjs", ".claude/worktrees/T-M1-01/app.txt"];
  const before = protectedPaths.map((path) => read(dir, path));
  write(dir, "docs/saf-plan/milestones/M101.md", `---\nid: M101\ntitle: Fixture native milestone\nstatus: planned\nbudget: 1\ncards: []\n---\n# Milestone\n`);
  assert.match(saf(dir, "task", "new", "M101", "--title", "Fixture native card"), new RegExp(id));
  const draft = read(dir, `docs/saf-plan/tasks/M101/${id}.md`);
  assert.match(draft, /docs\/saf-specs\/example.md/);
  const exclusions = JSON.parse(draft.match(/^dont_touch: (.+)$/m)[1]);
  for (const path of ["tools/workflow/**", "docs/plan/**", ".lwf/**", ".agents/skills/lwf/**", ".claude/worktrees/**"]) {
    assert.ok(exclusions.includes(path), `draft must exclude ${path}`);
  }
  assert.ok(!exclusions.includes("docs/saf-plan/**"));
  assert.ok(!exclusions.includes(".saf/worktrees/**"));
  const milestone = "docs/saf-plan/milestones/M101.md";
  write(dir, milestone, read(dir, milestone).replace("status: planned", "status: active").replace("cards: []", `cards: [${id}]`));
  write(dir, "docs/saf-specs/fixture.md", "# Fixture spec\n\nSet the fixture application text.\n");
  write(dir, `docs/saf-plan/tasks/M101/${id}.md`, `---\nid: ${id}\nmilestone: M101\ntitle: Fixture native card\nspec: [docs/saf-specs/fixture.md]\ndepends: []\nsize: M\nrole: implementer\ntouch: [app.txt]\ndont_touch: []\nscenarios: []\n---\n# Native card\n\n## Done when\n\n- \`node --version\` — passes by design: fixture runtime preflight\n- \`node check-app.mjs\`\n`);
  write(dir, "check-app.mjs", 'import assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\nassert.equal(readFileSync("app.txt", "utf8").trim(), "native work");\n');
  saf(dir, "task", "state");
  git(dir, "add", ".");
  git(dir, "add", "-f", "saf.config.json", ".saf/lwf-bridge.json", "tools/saf");
  git(dir, "commit", "-qm", "Install bridge and plan fixture card");
  saf(dir, "task", "start", id, "--worktree");
  const lane = join(dir, ".saf", "worktrees", id);
  assert.equal(git(lane, "branch", "--show-current").trim(), `saf-card/${id}`);
  const handoffCommand = ["tools/saf/bin/handoff.mjs"];
  const active = run(dir, process.execPath, handoffCommand);
  assert.ok(active.includes(`node tools/saf/bin/saf.mjs task verify ${id}`));
  assert.doesNotMatch(active, /task:verify/);
  write(lane, "app.txt", "native work\n");
  git(lane, "add", "app.txt");
  git(lane, "commit", "-qm", "Change fixture application");
  assert.match(saf(lane, "task", "verify", id), /passed/);
  const evidence = `docs/saf-plan/evidence/${id}.json`;
  assert.equal(JSON.parse(read(lane, evidence)).verified.pass, true);
  git(lane, "add", evidence);
  git(lane, "commit", "-qm", "Record native verification");
  const verified = run(dir, process.execPath, handoffCommand);
  assert.ok(verified.includes(`node tools/saf/bin/saf.mjs task diff ${id}`));
  assert.doesNotMatch(verified, /task:diff/);
  saf(dir, "task", "diff", id);
  assert.match(read(lane, `.saf/memory/review/${id}.diff`), /native work/);
  assert.match(run(dir, process.execPath, [engine, "task", "merge", id], 3), /review/i);
  if (keep) console.log(`Bridge demo fixture: ${dir}`);
  else {
    // Synthetic review record exercises engine integration. No human or agent review is asserted.
    saf(dir, "task", "review", id, "pass", "--note", "Synthetic fixture review gate");
    const review = `docs/saf-plan/evidence/reviews/${id}.json`;
    git(dir, "add", review);
    git(dir, "commit", "-qm", "Record fixture-only review");
    saf(dir, "task", "merge", id);
    assert.equal(read(dir, "app.txt"), "native work\n");
  }
  saf(dir, "task", "report", "M101");
  assert.match(read(dir, "docs/saf-plan/reports/M101.md"), new RegExp(id));
  assert.deepEqual(protectedPaths.map((path) => read(dir, path)), before);
});

test("LWF-AC-05 missing inputs, conflicts and linked outputs refuse before writing", (t) => {
  const dir = fixture(t);
  rmSync(join(dir, handoff));
  const missing = snapshot(dir);
  assert.match(install(dir, "--apply", 1), /handoff\.mjs/);
  assert.deepEqual(snapshot(dir), missing);
  write(dir, handoff, 'console.log("LWF");\n');
  write(dir, "tools/saf/bin/saf.mjs", "conflicting content");
  const conflict = snapshot(dir);
  assert.match(install(dir, "--apply", 1), /conflict/i);
  assert.deepEqual(snapshot(dir), conflict);
  rmSync(join(dir, "tools/saf"), { recursive: true });
  const outside = mkdtempSync(join(realpathSync.native(tmpdir()), "saf-lwf-outside-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, join(dir, ".saf"), "junction");
  assert.match(install(dir, "--apply", 1), /linked/i);
  assert.deepEqual(readdirSync(outside), []);
  rmSync(join(dir, ".saf"));
  const clean = snapshot(dir);
  install(dir, "--apply");
  write(dir, "tools/saf/bin/saf.mjs", "modified after install");
  const edited = snapshot(dir);
  assert.match(install(dir, "--apply", 1), /conflict/i);
  assert.deepEqual(snapshot(dir), edited);
  assert.deepEqual(edited["package.json"], clean["package.json"]);
});

test("LWF-AC-05 tracked policy deletions refuse installation for staged and unstaged changes", (t) => {
  const dir = fixture(t);
  rmSync(join(dir, "AGENTS.md"));
  const before = snapshot(dir);
  for (const flag of ["--dry-run", "--apply"]) {
    assert.match(install(dir, flag, 1), /pending tracked deletion.*AGENTS\.md/);
    assert.deepEqual(snapshot(dir), before);
  }
  git(dir, "add", "-u", "AGENTS.md");
  write(dir, "AGENTS.md", "A local file at the staged deletion path.");
  const staged = snapshot(dir);
  const index = git(dir, "diff", "--cached", "--name-status");
  assert.match(install(dir, "--apply", 1), /pending tracked deletion.*AGENTS\.md/);
  assert.deepEqual(snapshot(dir), staged);
  assert.equal(git(dir, "diff", "--cached", "--name-status"), index);
});

test("LWF-AC-05 rerun preserves a tracked bridge file deletion", (t) => {
  const dir = fixture(t);
  install(dir, "--apply");
  git(dir, "add", "tools/saf/bin/handoff.mjs");
  git(dir, "commit", "-qm", "Track the bridge handoff");
  const file = "tools/saf/bin/handoff.mjs";
  rmSync(join(dir, file));
  const before = snapshot(dir);
  assert.match(install(dir, "--apply", 1), /pending tracked deletion.*tools\/saf\/bin\/handoff\.mjs/);
  assert.deepEqual(snapshot(dir), before);
  git(dir, "add", "-u", file);
  assert.match(install(dir, "--apply", 1), /pending tracked deletion.*tools\/saf\/bin\/handoff\.mjs/);
  assert.deepEqual(snapshot(dir), before);
});

test("LWF-AC-05 a checkout reached through a directory link is refused", (t) => {
  const dir = fixture(t);
  const alias = `${dir}-alias`;
  symlinkSync(dir, alias, "junction");
  t.after(() => rmSync(alias, { force: true }));
  const before = snapshot(dir);
  for (const flag of ["--dry-run", "--apply"]) {
    const out = run(dir, process.execPath, [bridge, "--dir", alias, flag], 1);
    assert.match(out, /unlinked LWF main Git checkout root/);
    assert.deepEqual(snapshot(dir), before);
  }
});

const allowed = /letters, digits/;
const usage = /usage: node scripts\/lwf-bridge\.mjs --dir <project> \[--legacy-name <name>\]/;
const policies = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".agents/skills/saf/SKILL.md", ".claude/commands/saf.md"];

test("LWF-AC-06 a legacy name other than the default is used for inputs, handoff, protection and diagnostics", (t) => {
  const dir = fixture(t, { name: "acme" });
  const before = snapshot(dir);
  assert.deepEqual(before[handoffOf("acme")], readFileSync(join(dir, handoffOf("acme"))));
  assert.match(install(dir, "--dry-run", 1), /\.lwf\/plan\.md/);
  assert.deepEqual(snapshot(dir), before);
  const name = ["--legacy-name", "acme"];
  const preview = install(dir, "--dry-run", 0, name);
  assert.match(preview, /preview/i);
  assert.match(preview, /docs\/saf-plan\/STATE.md/);
  assert.deepEqual(snapshot(dir), before);
  install(dir, "--apply", 0, name);
  const installed = snapshot(dir);
  for (const [file, data] of Object.entries(before)) {
    const actual = policies.includes(file) ? installed[file].subarray(0, data.length) : installed[file];
    assert.deepEqual(actual, data, file);
  }
  const args = ["tools/saf/bin/handoff.mjs"];
  assert.match(run(dir, process.execPath, args), /^ACME lane .*review held\s+[\s\S]*SAF[\s\S]*No active SAF cards/);
  write(dir, handoffOf("acme"), 'console.log("ACME STOP");\nprocess.exitCode = 9;\n');
  assert.match(run(dir, process.execPath, args, 9), /^ACME STOP/);
  write(dir, handoffOf("acme"), before[handoffOf("acme")]);
  for (const path of policies) {
    assert.match(read(dir, path), /SAF alongside ACME|Run `node tools\/saf\/bin\/handoff\.mjs`/);
    assert.doesNotMatch(read(dir, path), /LWF/);
  }
  for (const path of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) assert.match(read(dir, path), /SAF alongside ACME/);
  const forbidden = JSON.parse(read(dir, "saf.config.json")).policies.forbiddenPaths;
  assert.ok(forbidden.includes(".acme/**") && forbidden.includes(".agents/skills/acme/**"));
  assert.ok(!forbidden.includes(".lwf/**") && !forbidden.includes(".agents/skills/lwf/**"));
  assert.match(run(dir, process.execPath, ["tools/saf/bin/lwf-status.mjs"]), /ACME remains authoritative/);
  const after = snapshot(dir);
  assert.match(install(dir, "--apply", 0, name), /no changes/i);
  assert.deepEqual(snapshot(dir), after);
});

test("LWF-AC-07 bad names and bad argument forms refuse before anything is written", (t) => {
  const dir = fixture(t);
  const before = snapshot(dir);
  const outside = () => readdirSync(dirname(dir)).filter((entry) => entry !== "project");
  const bad = ["../acme", "acme/x", "acme\\x", "..", ".acme", "-acme", "acme x", "acme.x", "acme\n", "", "a".repeat(200)];
  for (const mode of ["--dry-run", "--apply"]) {
    for (const value of bad) {
      const out = install(dir, mode, 1, ["--legacy-name", value]);
      assert.match(out, /SAF bridge refused: /, JSON.stringify(value));
      assert.match(out, /--legacy-name/, JSON.stringify(value));
      assert.match(out, allowed, JSON.stringify(value));
      assert.deepEqual(snapshot(dir), before, JSON.stringify(value));
      assert.deepEqual(outside(), [], JSON.stringify(value));
    }
    assert.match(run(dir, process.execPath, [bridge, mode, "--dir", dir, "--legacy-name"], 1), usage);
    assert.match(install(dir, mode, 1, ["--legacy-name", "lwf", "--legacy-name", "lwf"]), usage);
    assert.match(install(dir, mode, 1, ["--bogus"]), usage);
    assert.match(run(dir, process.execPath, [bridge, mode], 1), usage);
    assert.deepEqual(snapshot(dir), before);
    assert.deepEqual(outside(), []);
  }
  assert.ok(!existsSync(join(dir, "tools/saf")));
});

test("LWF-AC-08 the default name equals --legacy-name lwf and argument order does not matter", (t) => {
  const dir = fixture(t);
  const before = snapshot(dir);
  const plain = install(dir, "--dry-run");
  assert.equal(install(dir, "--dry-run", 0, ["--legacy-name", "lwf"]), plain);
  assert.deepEqual(snapshot(dir), before);
  install(dir, "--apply", 0, ["--legacy-name", "lwf"]);
  const after = snapshot(dir);
  for (const path of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]) assert.match(read(dir, path), /SAF alongside LWF/);
  assert.match(run(dir, process.execPath, [bridge, "--apply", "--dir", dir]), /no changes/i);
  assert.match(run(dir, process.execPath, [bridge, "--legacy-name", "lwf", "--apply", "--dir", dir]), /no changes/i);
  assert.deepEqual(snapshot(dir), after);
});

test("LWF-AC-09 preview and apply refuse a case mismatch in either legacy directory", (t) => {
  const dir = fixture(t, { name: "acme" });
  const check = (name, message) => {
    const before = snapshot(dir);
    for (const flag of ["--dry-run", "--apply"]) {
      assert.match(install(dir, flag, 1, ["--legacy-name", name]), message);
      assert.deepEqual(snapshot(dir), before);
    }
  };

  check("ACME", /case mismatch.*expected spelling: "\.acme"/);
  const skills = join(dir, ".agents", "skills");
  // Use an intermediate name so the directory entry changes even on a case-insensitive filesystem.
  renameSync(join(skills, "acme"), join(skills, "temporary-skill"));
  renameSync(join(skills, "temporary-skill"), join(skills, "ACME"));
  check("acme", /case mismatch.*expected spelling: "ACME"/);
});

test("LWF-AC-10 a different-name rerun refuses missing inputs before checking conflicts", (t) => {
  const dir = fixture(t, { name: "acme" });
  install(dir, "--apply", 0, ["--legacy-name", "acme"]);
  const extra = ["--legacy-name", "another"];
  const installed = snapshot(dir);
  assert.match(install(dir, "--apply", 1, extra), /missing required ANOTHER input \.another\/plan\.md/);
  assert.deepEqual(snapshot(dir), installed);

  write(dir, ".another/plan.md", "Other workflow plan\r\n");
  write(dir, handoffOf("another"), "console.log('other workflow handoff');\r\n");
  const withBoth = snapshot(dir);
  assert.match(install(dir, "--apply", 1, extra), /conflicting file tools\/saf\/bin\/handoff\.mjs/);
  assert.deepEqual(snapshot(dir), withBoth);
});
