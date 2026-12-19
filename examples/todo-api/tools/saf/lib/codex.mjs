import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";

const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
const names = (dir) => stat(dir)?.isDirectory() ? readdirSync(dir).sort() : [];
const models = { opus: "gpt-6.3-astra", sonnet: "gpt-6.2-sol" };
const sync = "node tools/saf/bin/codex.mjs sync";
const events = ["SessionStart", "Stop", "PreToolUse"];
const hooks = Object.fromEntries(events.map((event) => [event, [{
  ...(event === "PreToolUse" ? { matcher: "Bash|apply_patch" } : {}),
  hooks: [{ type: "command", command: 'node "$(git rev-parse --show-toplevel)/tools/saf/bin/codex.mjs" hook', timeout: 60 }],
}]]));

// Walk rel below root through real directories only. A link or file in the way is returned, never followed.
function locate(root, rel, create = false) {
  const parts = rel.split("/");
  const name = parts.pop();
  let dir = root;
  for (const part of parts) {
    dir = join(dir, part);
    const info = stat(dir);
    if (info && !info.isDirectory()) return { unsafe: dir };
    if (!info) {
      if (!create) return {};
      mkdirSync(dir);
    }
  }
  return { path: join(dir, name) };
}

function realFile(root, rel) {
  const { path } = locate(root, rel);
  return Boolean(path && stat(path)?.isFile());
}

// Additive provider files may contain local policy. An existing file is compared by bytes and never rewritten here.
export function addProviderFile(root, rel, body, onConflict) {
  const { unsafe, path } = locate(root, rel, true);
  if (unsafe) throw new Error(`Unsafe directory: ${unsafe}`);
  const info = stat(path);
  if (!info) writeFileSync(path, body, { flag: "wx" });
  else if (!info.isFile() || !readFileSync(path).equals(Buffer.from(body))) onConflict(rel, info);
}

// Bring a file forward only when its bytes are exactly what an earlier kit generated from the current source.
// The new bytes go to a temporary file beside it and take its name in one step. Links of any kind are left alone.
function refresh(root, rel, body, earlier) {
  const { path } = locate(root, rel);
  const info = path && stat(path);
  if (!info?.isFile() || info.nlink > 1) return;
  const bytes = readFileSync(path);
  if (bytes.equals(Buffer.from(body)) || !earlier.some((form) => bytes.equals(Buffer.from(form)))) return;
  const temp = `${path}.${randomUUID()}.tmp`;
  const mode = info.mode & 0o777;
  try {
    writeFileSync(temp, body, { flag: "wx", mode });
    chmodSync(temp, mode);
    renameSync(temp, path);
  } catch (error) {
    if (error.code !== "EEXIST") rmSync(temp, { force: true });
    throw error;
  }
}

// Earlier kits read the text between the first two --- lines. Model and effort keep that parse so earlier forms stay reproducible.
const header = (text) => text.split(/^---\s*$/m)[1] ?? "";

// Description and tools only count in closed frontmatter that opens the file.
function front(text) {
  const parts = text.split(/^---\s*$/m);
  return parts.length > 2 && parts[0] === "" ? parts[1] : "";
}

// Raw value of a top-level key written on one line. Missing, empty or continued on indented lines yields "".
function field(block, key) {
  const lines = block.split(/\r?\n/);
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  const next = lines.slice(at + 1).find((line) => line.trim()) ?? "";
  return at < 0 || /^[ \t]/.test(next) ? "" : lines[at].slice(key.length + 1).trim();
}

// Decode a single-line value: JSON double quotes, YAML single quotes or plain text. Anything else yields "".
function scalar(value) {
  let text = value;
  if (value[0] === '"') {
    try { text = JSON.parse(value); } catch { return ""; }
  } else if (value[0] === "'") {
    if (!/^'(?:[^']|'')*'$/.test(value)) return "";
    text = value.slice(1, -1).replaceAll("''", "'");
  } else if (/^[|>\[\]{}&*!#%@`,]|^[-?:](?:\s|$)|\s#/.test(value)) return "";
  return text.trim() && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(text) ? text : "";
}

// A simple tools list that names no writing tool marks a read-only role.
function readOnly(tools) {
  const items = tools.replace(/^\[(.*)\]$/, "$1").split(",")
    .map((item) => item.trim().replace(/^(["'])(.*)\1$/, "$2"));
  return items.every((item) => /^[A-Za-z][\w-]*(?:\([^()]*\))?$/.test(item))
    && !items.some((item) => /Write|Edit/.test(item));
}

// The current role file first, then the form earlier kits generated from the same source.
function roleForms(file, text) {
  const name = file.slice(0, -3);
  const source = `.claude/agents/${file}`;
  const released = header(text);
  const family = /^model:[ \t]*["']?(?:claude-)?(opus|sonnet)\b/m.exec(released)?.[1];
  const effort = /^effort:[ \t]*["']?(low|medium|high|xhigh)\b/m.exec(released)?.[1];
  const own = front(text);
  const generic = `SAF ${name} role from ${source}`;
  const general = `Read AGENTS.md, ${source} and matching .claude/rules before working. Follow the role's duties and tool restrictions. Keep the SAF approval, verification and independent review gates. Reviewers must be fresh and read-only.`;
  const limit = `\n\nThis role is read-only. Do not create, change, move or delete files. Do not use apply_patch. Do not run shell commands that write. Read, Grep and Glob in ${source} mean reading and searching files with Codex's own read-only means. This instruction adds no sandbox or permissions.`;
  const tools = field(own, "tools");
  const evidenceOnly = /^qa-runner(?:-|$)/.test(name) && /\bBash\b/.test(tools);
  const qa = `\n\nRun only the assigned checks and evidence collection allowed by ${source}. Do not edit source files or use apply_patch. Read, Grep and Glob mean read-only file inspection and search in Codex.`;
  const instructions = readOnly(tools) ? (evidenceOnly ? qa : limit) : "";
  const toml = (description, developer_instructions) => Object.entries({
    name, description,
    ...(family && { model: models[family] }),
    ...(effort && { model_reasoning_effort: effort }),
    developer_instructions,
  }).map(([k, v]) => `${k} = ${JSON.stringify(v)}\n`).join("");
  return [
    toml(scalar(field(own, "description")) || generic, general + instructions),
    toml(generic, general),
  ];
}

// The native planning skill only points at the designer role and the card format. It copies no duties.
function planSkill(root) {
  const command = ".claude/commands/saf-plan.md";
  return `---
name: saf-plan
description: Use when a milestone needs cards, a spec is missing or contradicts itself, or a design decision is needed before code.
---

Read .claude/agents/designer.md first and plan in that role with its duties, tool restrictions and approval limits. ${realFile(root, command) ? `Follow ${command} for the planning steps. ` : ""}Write cards in the format described in docs/plan/README.md.
`;
}

export function installCodex(root, log = () => {}) {
  const reported = new Set();
  const conflict = (rel) => {
    if (reported.has(rel)) return;
    reported.add(rel);
    log(`Conflict: preserved custom ${rel}. To take the generated form, back up and remove only the conflicting entry, then run ${sync} again.`);
  };
  // A link or file where a directory belongs is a conflict as well. Nothing is written through it.
  const add = (rel, body, earlier = []) => {
    const { unsafe } = locate(root, rel);
    if (unsafe) conflict(relative(root, unsafe).split(sep).join("/"));
    else {
      try {
        if (earlier.length) refresh(root, rel, body, earlier);
        addProviderFile(root, rel, body, conflict);
      } catch (error) {
        if (!["EACCES", "EPERM"].includes(error.code) || !stat(join(root, rel))) throw error;
        conflict(rel);
      }
    }
  };
  add(".codex/hooks.json", JSON.stringify({ hooks }, null, 2) + "\n");
  const shared = join(root, ".claude");
  if (!stat(shared)?.isDirectory()) return;
  const agents = join(shared, "agents");
  for (const file of names(agents)) {
    if (!/^[a-z0-9][a-z0-9_-]*\.md$/.test(file) || !stat(join(agents, file))?.isFile()) continue;
    const rel = `.codex/agents/${file.slice(0, -3)}.toml`;
    const [body, ...earlier] = roleForms(file, readFileSync(join(agents, file), "utf8"));
    add(rel, body, earlier);
  }
  addSharedSkills(root, add);
  // A shared plan skill owns the saf-plan name through its wrapper.
  if (realFile(root, ".claude/agents/designer.md") && !realFile(root, ".claude/skills/plan/SKILL.md")) {
    add(".agents/skills/saf-plan/SKILL.md", planSkill(root));
  }
  log(`Review Codex hooks with /hooks. After setup or skill changes run ${sync}.`);
}

// Both providers use one reference per installed skill. Only follow real source directories and files.
export function addSharedSkills(root, add) {
  const shared = join(root, ".claude");
  if (!stat(shared)?.isDirectory()) return;
  const skills = join(shared, "skills");
  for (const name of names(skills)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !stat(join(skills, name))?.isDirectory() || !stat(join(skills, name, "SKILL.md"))?.isFile()) continue;
    const source = `.claude/skills/${name}`;
    const generic = `Use the shared SAF ${name} skill when requested.`;
    const block = front(readFileSync(join(skills, name, "SKILL.md"), "utf8"));
    const own = scalar(field(block, "description"));
    // Preserve explicit-only invocation when making triggers more discoverable.
    if (/^(?:true|'true'|"true")(?:\s+#.*)?$/i.test(field(block, "disable-model-invocation"))) {
      add(`.agents/skills/saf-${name}/agents/openai.yaml`, "policy:\n  allow_implicit_invocation: false\n");
    }
    const wrapper = (description) => `---
name: saf-${name}
description: ${description}
---

Read ${source}/SKILL.md first. Follow its instructions with the same role and approval limits. Resolve its references relative to ${source}/.
`;
    const rel = `.agents/skills/saf-${name}/SKILL.md`;
    // A JSON string is a YAML double-quoted value, so the source text reads back unchanged.
    const body = wrapper(own ? JSON.stringify(own) : generic);
    add(rel, body, [wrapper(generic)]);
  }
}

export function runHook(root, input, invoke = (name, data) => spawnSync(process.execPath,
  [join(root, "tools/saf/bin/saf.mjs"), "hook", name],
  { cwd: root, input: JSON.stringify(data), encoding: "utf8", timeout: 25000 })) {
  const event = input.hook_event_name;
  const run = (name, data = input) => {
    const result = invoke(name, data);
    if (result.status !== 0) throw new Error(result.stderr?.trim() || `SAF ${name} failed`);
    return result;
  };
  const call = (name) => run(name).stdout.trim();
  if (event === "SessionStart") {
    // Codex reads stdout that starts with "[" or "{" as JSON. The session head starts with "[", so it travels as context.
    const text = call("session-start");
    return JSON.stringify(text ? { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } } : {});
  }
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
  // An allowed guard call may still warn on stderr. The lines reach the user unchanged. A refusal throws before any are returned.
  const lines = [];
  const check = (name, data) => {
    const warned = run(name, data).stderr;
    if (typeof warned === "string") {
      for (const line of warned.split(/\r?\n/)) if (line.trim()) lines.push(line);
    }
  };
  if (input.tool_name === "Bash") check("pre-bash");
  else if (input.tool_name === "apply_patch") {
    const patch = input.tool_input?.command;
    const files = typeof patch === "string" ? [...patch.matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to): (.+)$/gm)] : [];
    if (!files.length) throw new Error("Missing patch paths");
    for (const [, path] of files) {
      const file = resolve(input.cwd || root, path.trim());
      check("pre-edit", { ...input, tool_name: "Edit", tool_input: { file_path: file } });
    }
  } else throw new Error("Unknown Codex tool");
  // Paths of one patch often repeat a warning. Each distinct line is shown once in path order.
  const shown = input.tool_name === "Bash" ? lines : [...new Set(lines)];
  return shown.length ? JSON.stringify({ systemMessage: shown.join("\n") }) : "{}";
}
