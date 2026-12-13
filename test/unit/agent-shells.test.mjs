import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, gitRepo, lib } from "../helpers.mjs";

const { generate } = await lib("generate.mjs");
after(cleanup);

/** docs/specs/agent-instructions.md rules 8-12 — what each rendered file must say. Data, not logic. */
const SHELL_CHECKS = [/^## Shells$/m, /pgrep -f/, /stop every background shell/i, /never poll the process list/i];
const CONTRACT_CHECKS = [/only after/i, /has finished/i, /final result line/i, /still running/i];
const NO_STASH = /never use `git stash`/i;
const WORKTREE = /git worktree add/;
const SAF_WAIT = {
  en: [/waits? for the agent's report/i, /never say(s)? "?passed"? before/i],
  th: [/รอรายงานของ agent/, /ห้ามบอกว่าผ่านก่อน/],
};
const LANES_POINTS = [/## Lanes run at the same time/, /task:env/, /never assert on machine-wide state/i, /clean up only what the test created/i];

const read = (root, rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");
const project = (people = {}) => {
  const root = gitRepo();
  generate(root, { people, stack: { packageManager: "npm" }, roles: { enabled: ["qa-runner", "release-operator"] }, policies: { deploy: { mode: "owner-order" } } }, { now: new Date("2026-01-02T00:00:00Z") });
  return root;
};

test("AGENT-AC-05 implementer, qa-runner and release-operator have the Shells rule and the completion contract", () => {
  const root = project();
  for (const name of ["implementer", "qa-runner", "release-operator"]) {
    const text = read(root, `.claude/agents/${name}.md`);
    for (const re of [...SHELL_CHECKS, ...CONTRACT_CHECKS]) assert.match(text, re, `${name}: ${re}`);
    assert.doesNotMatch(text, /\{\{|\}\}/, `${name}: rendered`);
  }
});

test("AGENT-AC-06 implementer and qa-runner forbid git stash and name the temporary worktree", () => {
  const root = project();
  for (const name of ["implementer", "qa-runner"]) {
    const text = read(root, `.claude/agents/${name}.md`);
    assert.match(text, NO_STASH, name);
    assert.match(text, WORKTREE, name);
  }
  const impl = read(root, ".claude/agents/implementer.md");
  assert.doesNotMatch(impl, /git stash push/, "no stash in the failing-first check");
  assert.match(impl, /copy the changed code files aside/);
});

test("AGENT-AC-07 /saf says the main session waits for the report and never says passed before reading it (en, th)", () => {
  for (const lang of ["en", "th"]) {
    const text = read(project({ docLanguage: lang }), ".claude/commands/saf.md");
    for (const re of SAF_WAIT[lang]) assert.match(text, re, `${lang}: ${re}`);
  }
});

test("AGENT-AC-08 the tests rule has the section Lanes run at the same time with the three points", () => {
  const text = read(project(), ".claude/rules/tests.md");
  for (const re of LANES_POINTS) assert.match(text, re, String(re));
});
