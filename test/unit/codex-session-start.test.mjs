import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { gitRepo, lib, REPO } from "../helpers.mjs";
const { runHook } = await lib("codex.mjs");
const START = { hook_event_name: "SessionStart" };
const node = (args, input) => spawnSync(process.execPath, args, { cwd: REPO, input, encoding: "utf8" });

test("NATIVE-AC-11 the real session head reaches Codex as a JSON object", () => {
  const codex = node([join(REPO, "tools/saf/bin/codex.mjs"), "hook"], JSON.stringify(START));
  assert.equal(codex.status, 0, codex.stderr);
  const plain = node([join(REPO, "tools/saf/bin/saf.mjs"), "hook", "session-start"], JSON.stringify(START));
  assert.equal(plain.status, 0, plain.stderr);
  const text = plain.stdout.trim();
  assert.ok(text.startsWith("["), "Claude Code still gets plain text starting with [");
  const out = JSON.parse(codex.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
  assert.equal(out.hookSpecificOutput.additionalContext, text);
});

test("NATIVE-AC-11 empty text gives an empty object", () => {
  const root = gitRepo();
  assert.deepEqual(JSON.parse(runHook(root, START, () => ({ status: 0, stdout: " \n" }))), {});
});

test("NATIVE-AC-11 quote, backslash and line break read back unchanged", () => {
  const root = gitRepo();
  const text = '[SAF] say "hi" \\ path\nsecond line';
  const out = JSON.parse(runHook(root, START, () => ({ status: 0, stdout: `\n${text}\n` })));
  assert.equal(out.hookSpecificOutput.additionalContext, text);
});
