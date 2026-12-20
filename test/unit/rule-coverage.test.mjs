import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, gitRepo, lib } from "../helpers.mjs";

const { generate } = await lib("generate.mjs");
after(cleanup);

const read = (root, rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");
const project = (docLanguage, reviewerDiff) => {
  const root = gitRepo();
  generate(root, {
    people: { docLanguage },
    stack: { packageManager: "npm" },
    models: { effort: "by-size" },
    tokenSaving: { reviewerDiff },
  }, { now: new Date("2026-01-02T00:00:00Z") });
  return root;
};

test("AGENT-AC-09 both implementer roles report every numbered rule after verify and before each review", () => {
  const root = project("en", true);
  for (const role of ["implementer", "implementer-medium"]) {
    const text = read(root, `.claude/agents/${role}.md`);
    const checks = text.split("## Before you report\n")[1].split(/^Report in /m)[0];
    const report = text.split(/^Report in /m)[1];
    for (const re of [
      /after verification and before each review/i,
      /one row per numbered rule in each spec listed on the card/i,
      /spec name.*rule number.*file:line.*test name/i,
      /explain each missing code or test entry.*rules outside the card/i,
      /if there are no numbered rules, say so/i,
      /refresh the table after fixes/i,
    ]) assert.match(checks, re, `${role}: ${re}`);
    assert.match(report, /rule coverage table/);
  }
});

test("AGENT-AC-10 both commands hand the table to the reviewer for an independent check", () => {
  for (const reviewerDiff of [true, false]) {
    const en = project("en", reviewerDiff);
    assert.match(read(en, ".claude/commands/saf.md"), /forward the implementer's rule coverage table with each review request/i);
    const th = project("th", reviewerDiff);
    assert.match(read(th, ".claude/commands/saf.md"), /ส่งตารางของผู้ลงมือที่โยงกฎกับโค้ดและเทสต์ไปพร้อมคำขอรีวิวทุกครั้ง/);
    const reviewer = read(en, ".claude/agents/spec-reviewer.md");
    assert.match(reviewer, /read the implementer's rule coverage table first/i);
    assert.match(reviewer, /check its claims independently against the specs, code and tests/i);
    assert.match(reviewer, /continue with every existing check.*evidence.*verdict/is);
    assert.match(reviewer, reviewerDiff ? /a diff file of the card's changes/ : /the list of changed files/);
  }
});
