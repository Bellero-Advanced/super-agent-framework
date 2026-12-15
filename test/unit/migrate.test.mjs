import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, gitRepo, lib, tmp } from "../helpers.mjs";

const { generate, planSetup, planLines } = await lib("generate.mjs");
const { upgrade } = await import(pathToFileURL(join(REPO, "src", "install.mjs")).href);
after(cleanup);

const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`);
};
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const OLD = "node tools/workflow/verify.js";
const oldTool = () => {
  const root = gitRepo();
  put(root, "package.json", `{\n  "name": "old-app",\n  "scripts": {\n    "task:verify": "${OLD}",\n    "build": "tsc"\n  }\n}\n`);
  return root;
};
const scripts = (root) => JSON.parse(read(root, "package.json")).scripts;

test("ADOPT-AC-06 saf upgrade in a folder without tools/saf/ names init, the dry run and docs/migrate.md", async () => {
  const root = tmp();
  await assert.rejects(upgrade(root), (e) => {
    for (const part of ["tools/saf/", "init", "setup --answers", "--dry-run --diff", "docs/migrate.md"]) assert.ok(e.message.includes(part), `${part} in: ${e.message}`);
    assert.ok(!/run init first$/.test(e.message));
    return true;
  });
  const cli = spawnSync(process.execPath, [join(REPO, "bin", "cli.mjs"), "upgrade", "--dir", root], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /docs\/migrate\.md/);
});

test("ADOPT-AC-07 the dry run lists a script that runs another tool; setup keeps it; --repoint-scripts replaces only those", () => {
  const root = oldTool();
  const before = read(root, "package.json");
  const dry = planLines(planSetup(root, ANSWERS, { adopt: true }));
  assert.ok(dry.some((l) => l.includes("task:verify") && l.includes(`kept — runs another tool: ${OLD}`)), dry.join("\n"));
  assert.ok(!dry.some((l) => l.includes("build") && l.includes("runs another tool")));
  assert.equal(read(root, "package.json"), before, "the dry run writes nothing");
  const withFlag = planLines(planSetup(root, ANSWERS, { adopt: true, repointScripts: true }));
  assert.ok(withFlag.some((l) => l.includes("task:verify") && l.includes("repointed") && l.includes(OLD)), withFlag.join("\n"));
  assert.equal(read(root, "package.json"), before, "the dry run with the flag writes nothing");

  const kept = generate(root, ANSWERS, { adopt: true });
  assert.equal(scripts(root)["task:verify"], OLD);
  assert.deepEqual(kept.scripts.foreign.map((s) => s.name), ["task:verify"]);

  const again = generate(root, ANSWERS, { adopt: true, repointScripts: true });
  assert.equal(scripts(root)["task:verify"], "node tools/saf/bin/saf.mjs task verify");
  assert.equal(scripts(root).build, "tsc");
  assert.deepEqual(again.scripts.replaced, ["task:verify"]);
});

test("ADOPT-AC-07 a script that already runs SAF's engine is not listed and the flag changes nothing else", () => {
  const root = gitRepo();
  put(root, "package.json", '{"name":"x","scripts":{"task:verify":"node tools/saf/bin/saf.mjs task verify --x"}}\n');
  const lines = planLines(planSetup(root, ANSWERS, { adopt: true, repointScripts: true }));
  assert.ok(!lines.some((l) => l.includes("runs another tool") || l.includes("repointed")));
  generate(root, ANSWERS, { adopt: true, repointScripts: true });
  assert.equal(scripts(root)["task:verify"], "node tools/saf/bin/saf.mjs task verify --x");
});

test("ADOPT-AC-07 setup --repoint-scripts reaches the command line: the last lines name the scripts and the flag", () => {
  const root = oldTool();
  const answers = join(tmp(), "answers.json");
  put(dirname(answers), "answers.json", ANSWERS);
  const cli = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
  const run = (...a) => spawnSync(process.execPath, [cli, "setup", "--answers", answers, ...a], { cwd: root, encoding: "utf8" });
  const plain = run();
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout + plain.stderr, /task:verify.*--repoint-scripts/s);
  assert.equal(scripts(root)["task:verify"], OLD);
  const dry = run("--dry-run", "--repoint-scripts");
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(scripts(root)["task:verify"], OLD);
  const done = run("--repoint-scripts");
  assert.equal(done.status, 0, done.stderr);
  assert.equal(scripts(root)["task:verify"], "node tools/saf/bin/saf.mjs task verify");
});

test("ADOPT-AC-08 evidence not in SAF's shape moves to docs/archive/pre-saf/evidence/ and is listed; SAF-shaped evidence stays", () => {
  const root = gitRepo();
  put(root, "package.json", '{"name":"old-app"}\n');
  put(root, "docs/plan/milestones/M1.md", "---\nid: M1\ntitle: One\nstatus: active\ncards:\n  - T-M1-01\n---\n\n## Goal\n\nGo.\n");
  put(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  put(root, "docs/plan/evidence/T-M1-02.json", { taskId: "T-M1-02", passed: true });
  put(root, "docs/plan/evidence/notes.json", "not json at all");
  const plan = planSetup(root, ANSWERS, { adopt: true });
  const lines = planLines(plan);
  assert.ok(lines.some((l) => l.includes("docs/plan/evidence/T-M1-02.json") && l.includes("docs/archive/pre-saf/evidence/T-M1-02.json")), lines.join("\n"));
  assert.ok(!lines.some((l) => /^adopt .*evidence\/T-M1-01\.json/.test(l)), lines.join("\n"));
  assert.ok(existsSync(join(root, "docs/plan/evidence/T-M1-02.json")), "the dry run moved nothing");
  generate(root, ANSWERS, { adopt: true });
  assert.equal(read(root, "docs/archive/pre-saf/evidence/T-M1-02.json"), '{\n  "taskId": "T-M1-02",\n  "passed": true\n}\n');
  assert.ok(existsSync(join(root, "docs/archive/pre-saf/evidence/notes.json")));
  assert.ok(!existsSync(join(root, "docs/plan/evidence/T-M1-02.json")));
  assert.ok(existsSync(join(root, "docs/plan/evidence/T-M1-01.json")));
  const off = gitRepo();
  put(off, "package.json", '{"name":"old-app"}\n');
  put(off, "docs/plan/evidence/T-M1-02.json", { taskId: "T-M1-02" });
  generate(off, ANSWERS, { adopt: false });
  assert.ok(existsSync(join(off, "docs/plan/evidence/T-M1-02.json")), "adopt off moves nothing");
});

test("ADOPT-AC-09 the guide names the flag and the checks; README, install.md and the setup skill link it", () => {
  const guide = readFileSync(join(REPO, "docs", "migrate.md"), "utf8");
  for (const word of ["--repoint-scripts", "task:state -- --check", "task:lint", "done_before_cards", "docs/archive/pre-saf/evidence/", "--dry-run --diff", "saf.config.json", ".gitignore", "ENGINE_SCRIPTS"]) assert.ok(guide.includes(word), word);
  for (const file of ["README.md", "docs/install.md", "kit/claude/skills/saf-setup/SKILL.md"]) {
    assert.match(readFileSync(join(REPO, file), "utf8"), /migrate\.md/, file);
  }
});

const withPlan = (root) => put(root, "docs/plan/milestones/M1.md", "---\nid: M1\ntitle: One\nstatus: active\ncards:\n  - T-M1-01\n---\n\n## Goal\n\nGo.\n");

test("ADOPT-AC-08 a symlinked evidence folder, and a symlinked file in it, are never followed: nothing outside the project moves", () => {
  const root = gitRepo();
  put(root, "package.json", '{"name":"old-app"}\n');
  withPlan(root);
  const outside = tmp("saf-outside-");
  put(outside, "T-M1-02.json", { taskId: "T-M1-02" });
  try {
    symlinkSync(outside, join(root, "docs/plan/evidence"), "junction");
  } catch {
    return; // the machine cannot make links: nothing to prove here
  }
  const plan = planSetup(root, ANSWERS, { adopt: true });
  assert.ok(!planLines(plan).some((l) => l.includes("T-M1-02.json") && l.startsWith("adopt")));
  generate(root, ANSWERS, { adopt: true });
  assert.ok(existsSync(join(outside, "T-M1-02.json")), "the file outside the project stays");
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/evidence/T-M1-02.json")));
  assert.deepEqual(readdirSync(outside).filter((n) => n !== ".gitkeep"), ["T-M1-02.json"]); // setup's own .gitkeep is not a move
});

test("ADOPT-AC-08 a symlinked file inside the evidence folder is skipped", () => {
  const root = gitRepo();
  put(root, "package.json", '{"name":"old-app"}\n');
  withPlan(root);
  const outside = tmp("saf-outside-");
  put(outside, "other.json", { taskId: "x" });
  mkdirSync(join(root, "docs/plan/evidence"), { recursive: true });
  try {
    symlinkSync(join(outside, "other.json"), join(root, "docs/plan/evidence/T-M1-03.json"), "file");
  } catch {
    return;
  }
  generate(root, ANSWERS, { adopt: true });
  assert.ok(existsSync(join(outside, "other.json")));
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/evidence/T-M1-03.json")));
});

test("ADOPT-AC-07 control characters in another tool's command are not printed", () => {
  const root = gitRepo();
  put(root, "package.json", JSON.stringify({ name: "x", scripts: { "task:verify": "run\u001b[31m this\nnow" } }));
  const lines = planLines(planSetup(root, ANSWERS, { adopt: true }));
  const line = lines.find((l) => l.includes("task:verify") && l.includes("runs another tool"));
  assert.ok(line && !/[\u0000-\u001f]/.test(line), line);
});
