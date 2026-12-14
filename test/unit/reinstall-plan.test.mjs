import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { REPO, cleanup, gitRepo, lib, tmp } from "../helpers.mjs";

/** Reinstall into a project that already has a plan, second round (docs/specs/setup-rerun.md rule 37 · review backlog B-132, B-133, B-137 · T-M6-12). */
const { generate, planSetup, planLines } = await lib("generate.mjs");
const { init } = await import(pathToFileURL(join(REPO, "src", "install.mjs")).href);
const SAF_CLI = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
after(cleanup);

const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const NOW = new Date("2026-01-02T03:04:05Z");
const at = (root, rel) => join(root, ...rel.split("/"));
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const put = (root, rel, text) => {
  mkdirSync(dirname(at(root, rel)), { recursive: true });
  writeFileSync(at(root, rel), text);
};
function tree(root, rel) {
  const out = {};
  const dir = at(root, rel);
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${rel}/${e.name}`;
    if (e.isDirectory()) Object.assign(out, tree(root, p));
    else out[p] = createHash("sha256").update(readFileSync(at(root, p))).digest("hex");
  }
  return out;
}
const count = (text, re) => text.split("\n").filter((l) => re.test(l)).length;

/** A project with a SAF plan (an edited M1.md, evidence, a card), whose manifest was deleted. */
async function reinstallable() {
  const root = gitRepo();
  await init(root, { answers: ANSWERS, now: NOW });
  put(root, "docs/plan/evidence/T-M1-01.json", `${JSON.stringify({ id: "T-M1-01", milestone: "M1", status: "done", started: { at: "2026-01-02T00:00:00.000Z" }, verified: { at: "2026-01-02T01:00:00.000Z", pass: true, commands: [] } })}\n`);
  put(root, "docs/plan/milestones/M1.md", `${read(root, "docs/plan/milestones/M1.md")}\nOur own line.\n`);
  rmSync(at(root, ".saf/manifest.json"));
  return root;
}
const everything = (root) => ({ ...tree(root, "docs"), ...tree(root, ".claude"), ...tree(root, ".saf") });

test("RERUN-AC-23 a first run with a plan and adopt off archives and replaces no plan file, and says the plan-kept reason once in the dry run and once in the output", async () => {
  const root = await reinstallable();
  const before = tree(root, "docs/plan");
  const plan = planSetup(root, ANSWERS, { now: NOW, adopt: false });
  assert.equal(plan.adopt, false);
  assert.deepEqual(tree(root, "docs/plan"), before, "the dry run moves nothing");
  assert.ok(!plan.report.archived.some((a) => a.startsWith("docs/plan/")), plan.report.archived.join("\n"));
  assert.equal(plan.actions.find((a) => a.path === "docs/plan/milestones/M1.md").action, "keep-edited");
  const shown = planLines(plan);
  assert.equal(count(shown.join("\n"), /already holds a plan/), 1, shown.join("\n"));
  assert.equal(shown.filter((l) => l.startsWith("plan-kept")).length, 1, "with adopt off the line is not labelled adopt-skip");
  assert.ok(!shown.some((l) => l.startsWith("adopt-skip")));
  const { report } = generate(root, ANSWERS, { now: NOW, adopt: false });
  assert.equal(report.warnings.filter((w) => /already holds a plan/.test(w)).length, 1, report.warnings.join("\n"));
  assert.match(read(root, "docs/plan/milestones/M1.md"), /Our own line\./);
  assert.deepEqual(tree(root, "docs/archive/pre-saf/docs/plan"), {}, "nothing from docs/plan reached the archive");
  assert.equal(before["docs/plan/evidence/T-M1-01.json"], tree(root, "docs/plan")["docs/plan/evidence/T-M1-01.json"]);
});

test("RERUN-AC-23 with adopt on the dry run says the reason once too (B-137): the adopt-skip line, not the warning list", async () => {
  const root = await reinstallable();
  const shown = planLines(planSetup(root, ANSWERS, { now: NOW, adopt: true }));
  assert.equal(count(shown.join("\n"), /already holds a plan/), 1, shown.join("\n"));
  assert.equal(shown.filter((l) => l.startsWith("adopt-skip")).length, 1);
});

test("RERUN-AC-24 a plan file that cannot be read stops setup with one line naming it by its project path and the reason; nothing is written", async (t) => {
  if (process.platform === "win32") return t.skip("file permissions differ on Windows");
  const root = await reinstallable();
  const file = "docs/plan/tasks/M0/T-M0-01.md";
  assert.ok(existsSync(at(root, file)), "the first card is there");
  const before = everything(root);
  chmodSync(at(root, file), 0o000);
  try {
    readFileSync(at(root, file));
    chmodSync(at(root, file), 0o644);
    return t.skip("this user can read a file without permission (root)");
  } catch {}
  try {
    const answers = join(tmp("saf-reinstall-answers-"), "answers.json");
    writeFileSync(answers, JSON.stringify(ANSWERS));
    const r = spawnSync(process.execPath, [SAF_CLI, "setup", "--answers", answers, "--adopt"], { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const lines = r.stderr.split("\n").filter(Boolean);
    assert.equal(lines.length, 1, r.stderr);
    assert.match(lines[0], new RegExp(`${file.replace(/[./]/g, "\\$&")} cannot be read \\(permission denied\\)`));
    assert.ok(!r.stderr.includes(root), "no absolute path");
    assert.ok(!/\n\s+at /.test(r.stderr), "no stack trace");
    chmodSync(at(root, file), 0o644);
    assert.deepEqual(everything(root), before, "nothing was written");
    assert.ok(!existsSync(at(root, ".saf/manifest.json")));
  } finally {
    chmodSync(at(root, file), 0o644);
  }
});
