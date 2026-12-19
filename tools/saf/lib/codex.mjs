import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
const names = (dir) => stat(dir)?.isDirectory() ? readdirSync(dir) : [];
const models = { opus: "gpt-6.3-astra", sonnet: "gpt-6.2-sol" };
const events = ["SessionStart", "Stop", "PreToolUse"];
const hooks = Object.fromEntries(events.map((event) => [event, [{
  ...(event === "PreToolUse" ? { matcher: "Bash|apply_patch" } : {}),
  hooks: [{ type: "command", command: 'node "$(git rev-parse --show-toplevel)/tools/saf/bin/codex.mjs" hook', timeout: 60 }],
}]]));

// Additive provider files may contain local policy.
export function addProviderFile(root, rel, body, onConflict) {
  const parts = rel.split("/");
  const name = parts.pop();
  let dir = root;
  for (const part of parts) {
    dir = join(dir, part);
    const info = stat(dir);
    if (info && !info.isDirectory()) throw new Error(`Unsafe directory: ${dir}`);
    if (!info) mkdirSync(dir);
  }
  const path = join(dir, name);
  const info = stat(path);
  if (!info) writeFileSync(path, body, { flag: "wx" });
  else if (!info.isFile() || readFileSync(path, "utf8") !== body) onConflict(rel, info);
}

export function installCodex(root, log = () => {}) {
  const add = (rel, body) => addProviderFile(root, rel, body,
    () => log(`Preserved custom ${rel}. Review its SAF integration manually.`));
  add(".codex/hooks.json", JSON.stringify({ hooks }, null, 2) + "\n");
  const shared = join(root, ".claude");
  if (!stat(shared)?.isDirectory()) return;
  const agents = join(shared, "agents");
  for (const file of names(agents)) {
    if (!/^[a-z0-9][a-z0-9_-]*\.md$/.test(file) || !stat(join(agents, file))?.isFile()) continue;
    const name = file.slice(0, -3);
    const header = readFileSync(join(agents, file), "utf8").split(/^---\s*$/m)[1] ?? "";
    const family = /^model:[ \t]*["']?(?:claude-)?(opus|sonnet)\b/m.exec(header)?.[1];
    const effort = /^effort:[ \t]*["']?(low|medium|high|xhigh)\b/m.exec(header)?.[1];
    const fields = {
      name, description: `SAF ${name} role from .claude/agents/${file}`,
      ...(family && { model: models[family] }),
      ...(effort && { model_reasoning_effort: effort }),
      developer_instructions: `Read AGENTS.md, .claude/agents/${file} and matching .claude/rules before working. Follow the role's duties and tool restrictions. Keep the SAF approval, verification and independent review gates. Reviewers must be fresh and read-only.`,
    };
    add(`.codex/agents/${name}.toml`, Object.entries(fields).map(([k, v]) => `${k} = ${JSON.stringify(v)}\n`).join(""));
  }
  addSharedSkills(root, add);
  log("Review Codex hooks with /hooks. After setup or skill changes run node tools/saf/bin/codex.mjs sync.");
}

// Both providers use one reference per installed skill. Only follow real source directories and files.
export function addSharedSkills(root, add) {
  const shared = join(root, ".claude");
  if (!stat(shared)?.isDirectory()) return;
  const skills = join(shared, "skills");
  for (const name of names(skills)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !stat(join(skills, name))?.isDirectory() || !stat(join(skills, name, "SKILL.md"))?.isFile()) continue;
    add(`.agents/skills/saf-${name}/SKILL.md`, `---
name: saf-${name}
description: Use the shared SAF ${name} skill when requested.
---

Read .claude/skills/${name}/SKILL.md first. Follow its instructions with the same role and approval limits. Resolve its references relative to .claude/skills/${name}/.
`);
  }
}

export function runHook(root, input, invoke = (name, data) => spawnSync(process.execPath,
  [join(root, "tools/saf/bin/saf.mjs"), "hook", name],
  { cwd: root, input: JSON.stringify(data), encoding: "utf8", timeout: 25000 })) {
  const event = input.hook_event_name;
  const call = (name, data = input) => {
    const result = invoke(name, data);
    if (result.status !== 0) throw new Error(result.stderr?.trim() || `SAF ${name} failed`);
    return result.stdout.trim();
  };
  if (event === "SessionStart") return call("session-start");
  if (event === "Stop") {
    // Exit 2 would instruct Codex to continue. A failed advisory check must never do that.
    try {
      const message = JSON.parse(call("check-stop") || "{}").hookSpecificOutput?.additionalContext;
      return JSON.stringify(typeof message === "string" ? { systemMessage: message } : {});
    } catch {
      return JSON.stringify({ systemMessage: "SAF Stop check unavailable. Check the card evidence manually." });
    }
  }
  if (event !== "PreToolUse") throw new Error("Unknown Codex hook");
  if (input.tool_name === "Bash") call("pre-bash");
  else if (input.tool_name === "apply_patch") {
    const patch = input.tool_input?.command;
    const files = typeof patch === "string" ? [...patch.matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to): (.+)$/gm)] : [];
    if (!files.length) throw new Error("Missing patch paths");
    for (const [, path] of files) {
      const file = resolve(input.cwd || root, path.trim());
      call("pre-edit", { ...input, tool_name: "Edit", tool_input: { file_path: file } });
    }
  } else throw new Error("Unknown Codex tool");
  return "{}";
}
