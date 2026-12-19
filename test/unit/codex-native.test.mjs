import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanup, gitRepo, lib, REPO, write } from "../helpers.mjs";
const { installCodex, runHook } = await lib("codex.mjs");
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
after(cleanup);

test("NATIVE-AC-01 both providers generate model and effort settings and preserve user files", () => {
  const root = gitRepo();
  write(root, "answers.json", { stack: { packageManager: "npm" }, models: { pairing: "off" } });
  const init = spawnSync(process.execPath, [join(REPO, "bin/cli.mjs"), "init", "--dir", root, "--provider", "both", "--answers", join(root, "answers.json")], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  const reviewer = ".codex/agents/spec-reviewer.toml";
  assert.ok(existsSync(join(root, reviewer)));
  write(root, ".claude/agents/tester.md", "---\nmodel: claude-opus-5-5\neffort: high\n---\n");
  write(root, ".claude/agents/builder.md", "---\nmodel: claude-sonnet-5-5\neffort: medium\n---\n");
  write(root, reviewer, "custom");
  write(root, ".codex/hooks.json", "{}");
  const sync = spawnSync(process.execPath, [join(root, "tools/saf/bin/codex.mjs"), "sync"]);
  assert.equal(sync.status, 0, sync.stderr.toString());
  assert.match(read(root, ".codex/agents/tester.toml"), /gpt-6.3-astra[\s\S]*effort = "high"/);
  assert.match(read(root, ".codex/agents/builder.toml"), /gpt-6.2-sol[\s\S]*effort = "medium"/);
  assert.match(read(root, ".agents/skills/saf-handoff/SKILL.md"), /\.claude\/skills\/handoff/);
  assert.equal(read(root, reviewer), "custom");
  assert.equal(read(root, ".codex/hooks.json"), "{}");
});

test("NATIVE-AC-02 check all patch paths including move targets and stop on refusal", () => {
  const root = gitRepo();
  const request = { hook_event_name: "PreToolUse", tool_name: "apply_patch", cwd: root,
    tool_input: { command: "*** Begin Patch\n*** Add File: a\n+x\n*** Update File: b\n*** Move to: c\n*** Delete File: d\n*** End Patch" } };
  const checked = [];
  const invoke = (name, body) => {
    assert.equal(name, "pre-edit");
    checked.push(body.tool_input.file_path);
    return { status: checked.length === 4 ? 2 : 0, stderr: "denied", stdout: "" };
  };
  assert.throws(() => runHook(root, request, invoke), /denied/);
  assert.deepEqual(checked, ["a","b","c","d"].map(f => resolve(root, f)));
  assert.throws(() => runHook(root, { ...request, tool_input: {} }, invoke), /Missing/);
});

test("NATIVE-AC-03 session, stop and Bash adapt SAF without granting tool permissions", () => {
  const root = gitRepo();
  installCodex(root);
  const { hooks } = JSON.parse(read(root, ".codex/hooks.json"));
  assert.deepEqual(Object.keys(hooks), ["SessionStart", "Stop", "PreToolUse"]);
  const call = (name, body) => {
    if (name === "pre-bash") {
      assert.equal(body.tool_input.command, "git status");
      return { status: 2, stderr: "refused" };
    }
    return { status: 0, stdout: name === "session-start" ? "summary" : '{"hookSpecificOutput":{"additionalContext":"notice"}}' };
  };
  assert.equal(JSON.parse(runHook(root, { hook_event_name: "SessionStart" }, call)).hookSpecificOutput.additionalContext, "summary");
  assert.deepEqual(JSON.parse(runHook(root, { hook_event_name: "Stop" }, call)), { systemMessage: "notice" });
  assert.throws(() => runHook(root, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git status" } }, call), /refused/);
  for (const hook_event_name of ["SessionStart", "Stop", "PreToolUse"]) {
    const result = spawnSync(process.execPath, [join(REPO, "tools/saf/bin/codex.mjs"), "hook"], {
      input: JSON.stringify({ hook_event_name, tool_name: "Bash", tool_input: { command: "git status" } }), encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.trim());
  }
});

test("NATIVE-AC-03 Stop stays advisory on error, timeout and malformed output", () => {
  const root = gitRepo();
  for (const result of [{ status: 2 }, { status: null }, { status: 0, stdout: "not json" }]) {
    const output = JSON.parse(runHook(root, { hook_event_name: "Stop" }, () => result));
    assert.match(output.systemMessage, /unavailable/);
    assert.equal(output.decision, undefined);
  }
});
