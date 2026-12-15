import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { cleanup, gitRepo, lib } from "../helpers.mjs";

const { generate, planSetup, planLines } = await lib("generate.mjs");
after(cleanup);

const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const OLD_DECISIONS = "# Our decisions\n\nSome text.\n\n| ID | Decision |\n|---|---|\n| D-001 | a |\n| D-002 | b |\n| D-003 | c |\n| D-004 | d |\n\nClosing words.\n";
const OLD_CLAUDE = "# Old rules\n\n- never deploy on Friday\r\n- tabs not spaces\n";
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const project = (files) => {
  const root = gitRepo();
  put(root, "package.json", '{"name":"old-app"}\n');
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  return root;
};

test("ADOPT-AC-01 an existing docs/DECISIONS.md is kept; SAF's rows follow from D-005 under their own heading", () => {
  const root = project({ "docs/DECISIONS.md": OLD_DECISIONS });
  generate(root, ANSWERS, { adopt: true });
  const text = read(root, "docs/DECISIONS.md");
  assert.ok(text.startsWith(OLD_DECISIONS), "the old bytes are untouched");
  const added = text.slice(OLD_DECISIONS.length);
  assert.match(added, /## SAF setup decisions/);
  assert.match(added, /\| D-005 \|/);
  assert.doesNotMatch(added, /\| D-00[1-4] \|/);
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/docs/DECISIONS.md")));
  const again = planSetup(root, ANSWERS);
  const keptLine = again.actions.find((x) => x.path === "docs/DECISIONS.md");
  assert.equal(keptLine.action, "keep-edited");
  assert.match(keptLine.reason, /the project's own file — SAF never wrote it, kept as it is/);
  assert.doesNotMatch(keptLine.reason, /adopt is off/);
});

test("ADOPT-AC-01 ids that are not D-<n>: SAF's rows start at D-001 and the plan warns", () => {
  const root = project({ "docs/DECISIONS.md": "# Decisions\n\n1. we use tabs\n" });
  const plan = planSetup(root, ANSWERS, { adopt: true });
  assert.ok(plan.report.warnings.some((w) => /no D-<n> ids/.test(w)));
  generate(root, ANSWERS, { adopt: true });
  assert.match(read(root, "docs/DECISIONS.md"), /\| D-001 \|/);
});

test("ADOPT-AC-02 an existing CLAUDE.md becomes docs/project-rules.md with the same bytes, imported by the new one and listed in INDEX", () => {
  const root = project({ "CLAUDE.md": OLD_CLAUDE });
  generate(root, ANSWERS, { adopt: true });
  assert.equal(read(root, "docs/project-rules.md"), OLD_CLAUDE);
  const claude = read(root, "CLAUDE.md");
  assert.match(claude, /## Project rules from before SAF — binding\n\n@docs\/project-rules\.md\n/);
  assert.match(read(root, "docs/INDEX.md"), /\[project-rules\.md\]\(project-rules\.md\)/);
  assert.match(read(root, "docs/DECISIONS.md"), /project-rules\.md` holds the project's rules/);
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/CLAUDE.md")));
});

test("ADOPT-AC-03 an existing docs/project-rules.md: the old CLAUDE.md goes to project-rules.1.md and both are imported", () => {
  const root = project({ "CLAUDE.md": OLD_CLAUDE, "docs/project-rules.md": "# the project's own\n" });
  generate(root, ANSWERS, { adopt: true });
  assert.equal(read(root, "docs/project-rules.md"), "# the project's own\n");
  assert.equal(read(root, "docs/project-rules.1.md"), OLD_CLAUDE);
  const claude = read(root, "CLAUDE.md");
  assert.match(claude, /@docs\/project-rules\.md\n@docs\/project-rules\.1\.md\n/);
});

test("ADOPT-AC-04 the dry run says keep docs/DECISIONS.md and move CLAUDE.md, and writes nothing", () => {
  const root = project({ "CLAUDE.md": OLD_CLAUDE, "docs/DECISIONS.md": OLD_DECISIONS });
  const lines = planLines(planSetup(root, ANSWERS, { adopt: true }));
  assert.ok(lines.some((l) => /^keep\s+docs\/DECISIONS\.md\s+existing decisions SAF did not write/.test(l)), lines.join("\n"));
  assert.ok(lines.some((l) => /^move\s+CLAUDE\.md → docs\/project-rules\.md\s+existing CLAUDE\.md SAF did not write/.test(l)), lines.join("\n"));
  assert.ok(!lines.some((l) => /pre-saf/.test(l) && /CLAUDE\.md|DECISIONS\.md/.test(l)), "nothing about them is archived");
  assert.equal(read(root, "CLAUDE.md"), OLD_CLAUDE);
  assert.equal(read(root, "docs/DECISIONS.md"), OLD_DECISIONS);
  assert.ok(!existsSync(join(root, "docs/project-rules.md")));
});

test("ADOPT-AC-05 a re-run keeps an edited docs/project-rules.md, the DECISIONS rows and the import", () => {
  const root = project({ "CLAUDE.md": OLD_CLAUDE, "docs/DECISIONS.md": OLD_DECISIONS });
  generate(root, ANSWERS, { adopt: true });
  const edited = `${OLD_CLAUDE}- one more rule\n`;
  writeFileSync(join(root, "docs/project-rules.md"), edited);
  const decisions = read(root, "docs/DECISIONS.md");
  generate(root, ANSWERS);
  assert.equal(read(root, "docs/project-rules.md"), edited);
  assert.equal(read(root, "docs/DECISIONS.md"), decisions);
  assert.match(read(root, "CLAUDE.md"), /@docs\/project-rules\.md\n/);
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/docs/DECISIONS.md")));
});

test("adopt-rules rule 6: adopt off: neither file is moved or imported", () => {
  const root = project({ "CLAUDE.md": OLD_CLAUDE, "docs/DECISIONS.md": OLD_DECISIONS });
  const plan = planSetup(root, ANSWERS, { adopt: false });
  assert.equal(plan.merges.rulesMove, null);
  assert.ok(!/project-rules/.test(plan.actions.find((a) => a.path === "CLAUDE.md").content));
  const lines = planLines(plan);
  for (const f of ["CLAUDE.md", "docs/DECISIONS.md"]) assert.ok(lines.some((l) => l.startsWith("keep-edited") && l.includes(f) && /adopt is off — the project's rules stay where they are and are not imported/.test(l)), lines.join("\n"));
  generate(root, ANSWERS, { adopt: false });
  assert.equal(read(root, "CLAUDE.md"), OLD_CLAUDE);
  assert.equal(read(root, "docs/DECISIONS.md"), OLD_DECISIONS);
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/CLAUDE.md")));
  generate(root, ANSWERS, { adopt: false }); // a second run: the project's rules are still not archived
  assert.equal(read(root, "CLAUDE.md"), OLD_CLAUDE);
  assert.equal(read(root, "docs/DECISIONS.md"), OLD_DECISIONS);
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/CLAUDE.md")));
  assert.ok(!existsSync(join(root, "docs/archive/pre-saf/docs/DECISIONS.md")));
});

test("adopt-rules: the Thai texts use the Thai DECISIONS status word and the dry-run reasons and warning come from the text table", async () => {
  const { textFor } = await lib("text.mjs");
  assert.match(textFor("th").adoptRules.rulesRowDecision("docs/project-rules.md"), /ตัดสินแล้ว/);
  assert.doesNotMatch(textFor("th").adoptRules.rulesRowDecision("docs/project-rules.md"), /decided/);
  const th = { ...ANSWERS, people: { docLanguage: "th", chatLanguage: "th" } };
  const root = project({ "CLAUDE.md": OLD_CLAUDE, "docs/DECISIONS.md": "# x\n" });
  const plan = planSetup(root, th, { adopt: true });
  const lines = planLines(plan).join("\n");
  assert.ok(!/existing CLAUDE\.md SAF did not write/.test(lines), "the reason is in the document language");
  assert.ok(!plan.report.warnings.some((w) => /no D-<n> ids/.test(w)));
  assert.ok(plan.report.warnings.some((w) => w === textFor("th").adoptRules.noIds));
});
