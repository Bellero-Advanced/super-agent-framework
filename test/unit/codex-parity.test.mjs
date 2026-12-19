import { after, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { cleanup, gitRepo, lib, REPO, write } from "../helpers.mjs";
const { installCodex, runHook } = await lib("codex.mjs");
after(cleanup);

const DUTY = "Duty marker: weigh every option twice.";
const genericSkill = (name) => `Use the shared SAF ${name} skill when requested.`;
const genericRole = (name) => `SAF ${name} role from .claude/agents/${name}.md`;
// The forms the kit generated before this card, for a source without model or effort.
const oldWrapper = (name) => `---\nname: saf-${name}\ndescription: ${genericSkill(name)}\n---\n\nRead .claude/skills/${name}/SKILL.md first. Follow its instructions with the same role and approval limits. Resolve its references relative to .claude/skills/${name}/.\n`;
const oldRole = (name) => Object.entries({
  name, description: genericRole(name),
  developer_instructions: `Read AGENTS.md, .claude/agents/${name}.md and matching .claude/rules before working. Follow the role's duties and tool restrictions. Keep the SAF approval, verification and independent review gates. Reviewers must be fresh and read-only.`,
}).map(([key, value]) => `${key} = ${JSON.stringify(value)}\n`).join("");

const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const skill = (root, name, head) => write(root, `.claude/skills/${name}/SKILL.md`, `${head === null ? "" : `---\nname: ${name}\n${head}---\n\n`}# ${name}\n\n${DUTY}\n`);
const role = (root, name, head) => write(root, `.claude/agents/${name}.md`, `---\nname: ${name}\n${head}---\n\n${DUTY}\n`);
// One entry per message the sync reports.
const sync = (root) => {
  const said = [];
  installCodex(root, (...parts) => said.push(parts.join(" ").replaceAll("\\", "/")));
  return said;
};
// JSON double-quoted values read back through JSON; single-quoted and unquoted values are the fallback.
const scalar = (raw) => {
  const value = raw.trim();
  try { if (value[0] === '"') return JSON.parse(value); } catch { /* not a JSON string */ }
  return /^'.*'$/.test(value) ? value.slice(1, -1).replaceAll("''", "'") : value;
};
const parsed = (root, rel) => {
  assert.ok(existsSync(join(root, rel)), `${rel} is generated`);
  const text = read(root, rel);
  const [, head, ...rest] = rel.endsWith(".md") ? text.split(/^---\s*$/m) : ["", text];
  const pairs = [...(head ?? "").matchAll(/^([\w-]+)[ \t]*[:=][ \t]*(.*)$/gm)].map(([, key, value]) => [key, scalar(value)]);
  return { ...Object.fromEntries(pairs), keys: pairs.map(([key]) => key), text, body: rest.join("---") };
};
const wrapper = (root, name) => parsed(root, `.agents/skills/saf-${name}/SKILL.md`);
const roleFile = (root, name) => parsed(root, `.codex/agents/${name}.toml`);
const tree = (root, dir = "", out = {}) => {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.name === ".git") continue;
    if (entry.isDirectory()) tree(root, rel, out);
    else out[rel] = entry.isSymbolicLink() ? `link:${readlinkSync(join(root, rel))}` : read(root, rel);
  }
  return out;
};

// SAF allows with status 0 and reports guard warnings only on stderr.
const warned = (lines) => ({ status: 0, stderr: lines.join("\n") + "\n", stdout: "" });
const silent = { status: 0, stdout: "", stderr: "" };
const shown = (output) => {
  const data = JSON.parse(output);
  assert.deepEqual(Object.keys(data), ["systemMessage"], "only a systemMessage: no decision, no changed input");
  return data.systemMessage.trimEnd().split("\n");
};

test("NATIVE-AC-04 an allowed Bash call shows the guard warnings as a systemMessage and a silent guard returns the empty result", () => {
  const root = gitRepo();
  const input = { hook_event_name: "PreToolUse", tool_name: "Bash", cwd: root, tool_input: { command: "git status" } };
  const sent = structuredClone(input);
  const lines = ["SAF warning: first line", "SAF warning: second line"];
  const calls = [];
  const guard = (result) => (name, body) => { calls.push([name, structuredClone(body.tool_input)]); return result; };
  assert.deepEqual(shown(runHook(root, input, guard(warned(lines)))), lines);
  assert.deepEqual(JSON.parse(runHook(root, input, guard(silent))), {});
  assert.deepEqual(calls, [["pre-bash", sent.tool_input], ["pre-bash", sent.tool_input]]);
  assert.deepEqual(input, sent);
  assert.deepEqual(JSON.parse(runHook(root, input, () => ({ ...silent, stdout: "diagnostic" }))), {});
});

test("NATIVE-AC-05 a patch shows each distinct warning once in path order and a refusal carries no warning text", () => {
  const root = gitRepo();
  const patch = (...files) => ({ hook_event_name: "PreToolUse", tool_name: "apply_patch", cwd: root,
    tool_input: { command: `*** Begin Patch\n${files.map((file) => `*** Update File: ${file}\n@@\n+x\n`).join("")}*** End Patch` } });
  const guard = (results) => (name, body) => {
    assert.equal(name, "pre-edit");
    return results[basename(body.tool_input.file_path)];
  };
  const [same, onlyA, onlyB] = ["SAF warning: shared line", "SAF warning: only a", "SAF warning: only b"];
  const both = guard({ "a.txt": warned([same, onlyA]), "b.txt": warned([same, onlyB]) });
  assert.deepEqual(shown(runHook(root, patch("a.txt", "b.txt"), both)), [same, onlyA, onlyB]);
  const refused = guard({ "a.txt": warned([same]), "b.txt": { status: 2, stdout: "", stderr: "refused b.txt\n" } });
  assert.throws(() => runHook(root, patch("a.txt", "b.txt"), refused), { message: "refused b.txt" });
});

test("NATIVE-AC-06 a wrapper description reads back as the simple source description, otherwise it stays generic", () => {
  const root = gitRepo();
  const text = "Use when: the owner's card needs a second look";
  skill(root, "alpha", `description: ${JSON.stringify(text)}\n`);
  skill(root, "block", "description: >\n  Folded over\n  two lines\n");
  skill(root, "bare", null);
  skill(root, "manual", "description: Only on request\ndisable-model-invocation: true\n");
  skill(root, "continued", "description: Only part\n  of a sentence\n");
  skill(root, "empty", "description:   \n");
  skill(root, "missing", "other: yes\n");
  skill(root, "explicit", "description: Run manually\ndisable-model-invocation: 'true' # explicit\n");
  sync(root);
  assert.match(read(root, ".agents/skills/saf-explicit/agents/openai.yaml"), /allow_implicit_invocation: false/);
  assert.match(read(root, ".agents/skills/saf-manual/agents/openai.yaml"), /allow_implicit_invocation: false/);
  for (const [name, description] of Object.entries({ alpha: text, block: genericSkill("block"), bare: genericSkill("bare"), empty: genericSkill("empty"), missing: genericSkill("missing"), continued: genericSkill("continued") })) {
    const made = wrapper(root, name);
    assert.equal(made.name, `saf-${name}`);
    assert.equal(made.description, description);
    assert.ok(made.body.includes(`.claude/skills/${name}/SKILL.md`), `${name} body points at its source`);
    assert.ok(!made.text.includes(DUTY), `${name} copies no duties`);
  }
});

test("NATIVE-AC-07 role files carry the source description and only read-only roles get the read-only paragraph", () => {
  const root = gitRepo();
  role(root, "checker", "description: Checks a diff against its spec\ntools: Read, Grep, Glob, Bash\nmodel: opus\n");
  role(root, "builder", "description: Builds one card\ntools: Read, Write, Edit, Bash\n");
  role(root, "bare", "model: sonnet\n");
  sync(root);
  const [checker, builder, bare] = ["checker", "builder", "bare"].map((name) => roleFile(root, name));
  assert.equal(checker.description, "Checks a diff against its spec");
  for (const part of [/apply_patch/, /Read\W+Grep\W+(and\W+)?Glob/, /creat/i, /mov/i, /delet/i, /shell/i]) assert.match(checker.text, part);
  assert.equal(builder.description, "Builds one card");
  assert.equal(bare.description, genericRole("bare"));
  for (const made of [builder, bare]) assert.doesNotMatch(made.text, /apply_patch|Grep/);
  for (const made of [checker, builder, bare]) {
    assert.ok(made.text.includes(`.claude/agents/${made.name}.md`), `${made.name} points at its source`);
    assert.ok(!made.text.includes(DUTY), `${made.name} copies no duties`);
    assert.doesNotMatch(made.text, /^\s*\[/m);
    for (const key of made.keys) assert.doesNotMatch(key, /tool|sandbox|approval/i);
  }
});

test("NATIVE-AC-08 the native planning skill exists only with the designer role and yields its name to a shared plan skill", () => {
  const designer = (root) => role(root, "designer", "description: Designs specs and cards\ntools: Read, Write, Edit\n");
  const native = gitRepo();
  designer(native);
  sync(native);
  const made = wrapper(native, "plan");
  assert.equal(made.name, "saf-plan");
  for (const trigger of [/milestone/i, /spec/i, /decision/i]) assert.match(made.description, trigger);
  assert.match(made.body, /\.claude\/agents\/designer\.md/);
  assert.match(made.body, /card/i);
  assert.ok(!made.text.includes(DUTY), "copies no duties");
  const shared = gitRepo();
  designer(shared);
  skill(shared, "plan", "description: Plan the next milestone\n");
  sync(shared);
  const wrapped = wrapper(shared, "plan");
  assert.equal(wrapped.description, "Plan the next milestone");
  assert.match(wrapped.body, /\.claude\/skills\/plan\/SKILL\.md/);
  assert.doesNotMatch(wrapped.text, /agents\/designer\.md/);
  assert.deepEqual(readdirSync(join(shared, ".agents/skills")), ["saf-plan"]);
  const none = gitRepo();
  role(none, "builder", "description: Builds one card\ntools: Read, Write, Edit\n");
  sync(none);
  assert.ok(!existsSync(join(none, ".agents/skills/saf-plan")), "no planning skill without the designer role");
});

test("NATIVE-AC-09 sync brings old generated files forward, keeps customized files and links, and a second run writes nothing", (t) => {
  const sources = (root) => {
    for (const name of ["alpha", "beta", "gamma"]) skill(root, name, `description: Use ${name} when the ${name} trigger appears\n`);
    role(root, "checker", "description: Checks a diff\ntools: Read, Grep, Glob\n");
    role(root, "builder", "description: Builds a card\ntools: Read, Write, Edit\n");
    return root;
  };
  const clean = sources(gitRepo());
  sync(clean);
  const fresh = tree(clean);
  const root = sources(gitRepo());
  const [alpha, beta, gamma] = ["alpha", "beta", "gamma"].map((name) => `.agents/skills/saf-${name}/SKILL.md`);
  const [checker, builder, hooksFile] = [".codex/agents/checker.toml", ".codex/agents/builder.toml", ".codex/hooks.json"];
  write(root, alpha, oldWrapper("alpha"));
  write(root, checker, oldRole("checker"));
  write(root, beta, oldWrapper("beta").replace("when requested", "when I ask"));
  write(root, builder, `${oldRole("builder")}# local note\n`);
  write(root, hooksFile, '{ "hooks": {} }\n');
  write(root, "custom/gamma.md", oldWrapper("gamma"));
  const conflicts = [beta, builder, hooksFile];
  mkdirSync(join(root, dirname(gamma)), { recursive: true });
  try {
    symlinkSync(join(root, "custom/gamma.md"), join(root, gamma), "file");
    conflicts.push(gamma);
  } catch { t.diagnostic("symlinks unsupported here: the link case is skipped"); }
  const before = tree(root);
  const first = sync(root);
  const mid = tree(root);
  const second = sync(root);
  for (const rel of [alpha, checker]) {
    assert.notEqual(fresh[rel], before[rel], `${rel} fixture is an older form`);
    assert.equal(mid[rel], fresh[rel], `${rel} holds the current form`);
  }
  for (const [rel, bytes] of Object.entries(before)) if (rel !== alpha && rel !== checker) assert.equal(mid[rel], bytes, `${rel} is untouched`);
  for (const said of [first, second]) {
    for (const rel of conflicts) assert.equal(said.filter((entry) => entry.includes(rel)).length, 1, `${rel} reported once per run`);
    assert.match(said.join("\n"), /remov|delet/i);
    assert.match(said.join("\n"), /sync/i);
  }
  assert.deepEqual(tree(root), mid, "second run writes nothing");
});

test("NATIVE-AC-10 this repository carries the generator output for its own sources and the README states the reviewer limit", () => {
  const root = gitRepo();
  for (const dir of [".claude/skills", ".claude/agents", ".claude/commands"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  sync(root);
  const made = Object.entries(tree(root)).filter(([rel]) => /^\.(agents\/skills|codex\/agents)\//.test(rel));
  assert.ok(made.some(([rel]) => rel === ".agents/skills/saf-plan/SKILL.md"), "the planning skill is generated");
  assert.ok(made.some(([rel]) => rel.startsWith(".codex/agents/")), "role files are generated");
  for (const [rel, text] of made) assert.equal(existsSync(join(REPO, rel)) ? read(REPO, rel) : null, text, `${rel} matches the generator`);
  assert.match(read(REPO, "README.md"), /instruction[^.\n]*\bnot\b[^.\n]*sandbox|\bnot\b[^.\n]*sandbox[^.\n]*instruction/i);
});

test("NATIVE-AC-09 a parent link is reported once without directing removal through it", (t) => {
  const root = gitRepo();
  skill(root, "demo", "description: Example\ndisable-model-invocation: true\n");
  const link = ".agents/skills/saf-demo";
  write(root, "owned/SKILL.md", oldWrapper("demo"));
  mkdirSync(join(root, ".agents/skills"), { recursive: true });
  try { symlinkSync(join(root, "owned"), join(root, link), "dir"); }
  catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) return t.skip(e.code); throw e; }
  const logs = sync(root).filter((msg) => msg.includes(link));
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes(link + "/"));
  assert.equal(read(root, "owned/SKILL.md"), oldWrapper("demo"));
  assert.deepEqual(readdirSync(join(root, "owned")), ["SKILL.md"]);
});

test("NATIVE-AC-07 QA runner keeps assigned evidence duties without source edits", () => {
  const root = gitRepo();
  role(root, "qa-runner", "tools: Read, Grep, Glob, Bash\n");
  sync(root);
  const qa = roleFile(root, "qa-runner").developer_instructions;
  assert.match(qa, /assigned checks and evidence/);
  assert.match(qa, /apply_patch/);
  assert.doesNotMatch(qa, /Do not run shell commands that write/);
});
