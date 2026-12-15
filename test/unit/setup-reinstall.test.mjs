import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { REPO, cleanup, gitRepo, lib, tmp, write } from "../helpers.mjs";

const { generate, planSetup, planLines } = await lib("generate.mjs");
const { readPack } = await lib("packs.mjs");
const { init } = await import(pathToFileURL(join(REPO, "src", "install.mjs")).href);
after(cleanup);

const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const NOW = new Date("2026-01-02T03:04:05Z");
const at = (root, rel) => join(root, ...rel.split("/"));
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const put = (root, rel, text) => {
  mkdirSync(dirname(at(root, rel)), { recursive: true });
  writeFileSync(at(root, rel), text);
};

/** Every file below a folder, bytes hashed. */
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

/** A project with a plan, evidence and an unknown agent file, whose manifest was deleted. */
async function reinstallable() {
  const root = gitRepo();
  await init(root, { answers: ANSWERS, now: NOW });
  put(root, "docs/plan/evidence/T-M1-01.json", `${JSON.stringify({ id: "T-M1-01", milestone: "M1", status: "done", started: { at: "2026-01-02T00:00:00.000Z" }, verified: { at: "2026-01-02T01:00:00.000Z", pass: true, commands: [] } })}\n`);
  put(root, "docs/plan/notes.md", "# my plan notes\n");
  put(root, "docs/DECISIONS.md", `${read(root, "docs/DECISIONS.md")}\n| D-900 | ours | decided |\n`);
  put(root, ".claude/agents/mine.md", "mine\n");
  put(root, "docs/plan/milestones/M1.md", `${read(root, "docs/plan/milestones/M1.md")}\nOur own line.\n`);
  rmSync(at(root, ".saf/manifest.json"));
  return root;
}

test("RERUN-AC-21 a reinstall (plan intact, no manifest) archives nothing under docs/plan, keeps edited living files, still adopts the agents file and says why", async () => {
  const root = await reinstallable();
  const before = tree(root, "docs/plan");
  const plan = planSetup(root, ANSWERS, { now: NOW, adopt: true });
  assert.deepEqual(tree(root, "docs/plan"), before, "the dry run moves nothing");
  const adopted = plan.merges.adopt.map((a) => a.path);
  assert.ok(adopted.includes(".claude/agents/mine.md"));
  assert.ok(adopted.length > 1 && adopted.every((p) => p.startsWith(".claude/")), "agent folders are adopted, nothing else");
  assert.ok(!plan.report.archived.some((a) => a.startsWith("docs/plan/")));
  const act = (path) => plan.actions.find((a) => a.path === path);
  assert.ok(act("docs/plan/milestones/M1.md"), "the milestone file is a planned file");
  assert.equal(act("docs/plan/milestones/M1.md").action, "keep-edited");
  assert.ok(act("docs/DECISIONS.md"), "DECISIONS.md is a planned file");
  assert.equal(act("docs/DECISIONS.md").action, "keep", "the project's own DECISIONS.md is kept and SAF's rows are appended");
  const reasons = planLines(plan).filter((l) => l.startsWith("adopt-skip"));
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], /docs\/plan/);
  assert.equal(plan.report.warnings.filter((w) => /already holds a plan/.test(w)).length, 1);

  generate(root, ANSWERS, { now: NOW, adopt: true });
  const evidence = "docs/plan/evidence/T-M1-01.json";
  assert.equal(before[evidence], tree(root, "docs/plan")[evidence]);
  assert.equal(before["docs/plan/notes.md"], tree(root, "docs/plan")["docs/plan/notes.md"]);
  assert.match(read(root, "docs/plan/milestones/M1.md"), /Our own line\./);
  assert.deepEqual(tree(root, "docs/archive/pre-saf/docs/plan"), {}, "nothing from docs/plan reached the archive");
  assert.match(read(root, "docs/DECISIONS.md"), /D-900/, "the project's DECISIONS rows stay");
  assert.match(read(root, "docs/DECISIONS.md"), /## SAF setup decisions[\s\S]*\| D-901 \|/, "SAF's rows follow the highest id");
  assert.ok(!existsSync(at(root, "docs/archive/pre-saf/docs/DECISIONS.md")), "DECISIONS.md is not archived");

  // a second run changes nothing and the kept files stay kept
  const settled = { plan: tree(root, "docs/plan"), archive: tree(root, "docs/archive"), decisions: read(root, "docs/DECISIONS.md") };
  const again = planSetup(root, ANSWERS, { now: NOW });
  assert.equal(again.actions.find((a) => a.path === "docs/plan/milestones/M1.md").action, "keep-edited");
  generate(root, ANSWERS, { now: NOW });
  assert.deepEqual({ plan: tree(root, "docs/plan"), archive: tree(root, "docs/archive"), decisions: read(root, "docs/DECISIONS.md") }, settled);
  assert.match(read(root, "docs/plan/milestones/M1.md"), /Our own line\./);
  assert.ok(existsSync(at(root, "docs/archive/pre-saf/.claude/agents/mine.md")));
  assert.ok(!existsSync(at(root, ".claude/agents/mine.md")));
});

test("RERUN-AC-21 docs/plan without a milestone is still adopted as before", () => {
  const root = tmp();
  put(root, "docs/plan/notes.md", "# loose notes\n");
  const plan = planSetup(root, ANSWERS, { now: NOW, adopt: true });
  assert.ok(plan.merges.adopt.some((a) => a.path === "docs/plan/notes.md"));
  assert.ok(!planLines(plan).some((l) => l.startsWith("adopt-skip")));
});

test("B-117 a hand-edited manifest packs record without a skills list does not stop setup when the pack hash no longer matches", () => {
  const src = tmp("saf-pack-src-");
  write(src, "saf-pack.json", { name: "team-pack", version: "1.0.0", description: "Our team skills", skills: ["alpha"] });
  write(src, "skills/alpha/SKILL.md", "---\nname: alpha\ndescription: Does alpha things\n---\n\n# alpha\n");
  const root = tmp("saf-pack-proj-");
  const answers = (sha256) => ({ stack: { packageManager: "npm" }, skills: { packs: [], external: [{ path: src, sha256 }] } });
  generate(root, answers(readPack(src).hash));
  const file = at(root, ".saf/manifest.json");
  const m = JSON.parse(readFileSync(file, "utf8"));
  delete m.packs["team-pack"].skills;
  writeFileSync(file, JSON.stringify(m));
  const { report } = generate(root, answers("0".repeat(64)));
  assert.ok(report.warnings.some((w) => w.includes("team-pack")));
});
