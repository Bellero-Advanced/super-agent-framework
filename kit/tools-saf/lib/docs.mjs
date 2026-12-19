import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, posix, sep } from "node:path";
import { EFFORTS, EXTENSION_DIR, ROLE_LIBRARY, SAF_DIR, roleTable } from "./config.mjs";
import { globToRegExp } from "./glob.mjs";
import { codeSpans, extractLinks, frontmatter, localTarget, proseLines, shellCommands } from "./markdown.mjs";
import { validate } from "./schema.mjs";
import { parseYaml } from "./yaml.mjs";

/**
 * docs:check — the agent-facing documents stay true.
 *
 *   1. required files exist (CLAUDE.md · docs/INDEX.md · docs/DECISIONS.md · docs/plan/README.md · saf.config.json)
 *   2. markdown links resolve in SAF-owned docs (CLAUDE.md files · .claude/{agents,commands,rules} · docs/ except docs/archive/)
 *   3. agent-loaded files (CLAUDE.md · rules · agents · commands · INDEX): line caps · package scripts used in ```bash blocks
 *      exist · repo paths in backticks exist · no bare `@name` (Claude Code reads it as a file import)
 *   4. .claude/rules/*.md have a readable `paths:` list (matching no file yet = warning)
 *   5. agents: one per enabled role · name = file name · full model id equal to saf.config.json · valid effort ·
 *      read-only roles list only read tools
 *      variant files `<role>-<effort>.md` (docs/specs/effort-by-size.md rule 9): effort = the suffix · name = file name ·
 *      a variant of a library role that is not enabled is an error
 *   6. tracked Claude Code settings: valid JSON · no `env` block · no ANTHROPIC_ values
 *   7. CLAUDE.md shows `claude --model <id>` for every model the agents use
 *   8. mandatory text (docs/specs/extension-points.md rules 14-15): the files and texts of tools/saf-local/docs-rules.json, and the completion-contract sentence in the agent files of AGENT_REQUIRED_TEXT
 */

export const ARCHIVE_DIR = "docs/archive/";
export const REQUIRED_FILES = ["CLAUDE.md", "docs/INDEX.md", "docs/DECISIONS.md", "docs/plan/README.md", "saf.config.json"];
export const LINE_LIMITS = [
  [/^docs\/INDEX\.md$/, 150],
  [/(^|\/)CLAUDE\.md$/, 200],
];
const AGENT_DIRS = [".claude/rules/", ".claude/agents/", ".claude/commands/"];
const VARIANT_FILE = new RegExp(`^\\.claude/agents/(.+)-(${EFFORTS.join("|")})\\.md$`);
const READ_TOOLS = new Set(["Read", "Grep", "Glob"]);
export const FULL_MODEL_ID = /^claude-[a-z]+(?:-\d+)+$/;
const SETTINGS_FILE = /(^|\/)\.claude\/settings(\.[\w-]+)?\.json$/;
const PM_BUILTINS = new Set(["install", "i", "ci", "add", "remove", "rm", "uninstall", "exec", "dlx", "create", "init", "update", "up", "upgrade", "outdated", "why", "list", "ls", "store", "publish", "pack", "link", "unlink", "rebuild", "audit", "config", "env", "help", "import", "prune", "patch", "setup", "x", "npx", "info", "view", "version", "-v", "--version", "set", "workspace", "workspaces"]);

/** Data, not logic: the roles whose agent files (and their effort variants) must keep a sentence — the completion contract of docs/specs/agent-instructions.md rule 10 (extension-points rule 15). */
export const AGENT_REQUIRED_TEXT = [{ roles: ["implementer", "qa-runner", "release-operator"], text: "A report that says a command is still running is not a report." }];
/** Data, not logic: the project's mandatory-text file inside EXTENSION_DIR, its schema and its limits. */
export const DOCS_RULES_FILE = `${EXTENSION_DIR}/docs-rules.json`;
export const DOCS_RULES_SCHEMA = join(SAF_DIR, "schema", "docs-rules.schema.json");
export const DOCS_RULE_LIMITS = { file: 65536, rules: 200, texts: 50, text: 1000 };

const isVendor = (f) => f.includes("node_modules/") || f.startsWith("tools/saf/") || f.startsWith(".claude/skills/") || f.startsWith(".claude/agent-memory/");

export function isAgentLoaded(f) {
  if (isVendor(f) || !f.endsWith(".md")) return false;
  return /(^|\/)CLAUDE\.md$/.test(f) || AGENT_DIRS.some((d) => f.startsWith(d)) || f === "docs/INDEX.md";
}

const inLinkScope = (f) => f.endsWith(".md") && !isVendor(f) && (/(^|\/)CLAUDE\.md$/.test(f) || AGENT_DIRS.some((d) => f.startsWith(d)) || (f.startsWith("docs/") && !f.startsWith(ARCHIVE_DIR)));

function buildIndex(files) {
  const set = new Set(files);
  const dirs = new Set([""]);
  for (const f of files) {
    const parts = f.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  return { files: set, dirs };
}

/** Script name a command line calls through the package manager, or null. */
export function scriptOf(line) {
  const words = line.trim().replace(/^[!(]+\s*/, "").split(/\s+/).filter((w) => !/^[A-Z_][A-Z0-9_]*=/.test(w));
  const [pm, ...rest] = words;
  if (!["pnpm", "npm", "yarn", "bun"].includes(pm ?? "")) return null;
  if (rest.some((w) => /^(-C|--dir|--prefix|--filter|-F|-w|--workspace|-r|--recursive)$/.test(w) || /^--(filter|dir|prefix|workspace)=/.test(w))) return null;
  const args = rest.filter((w) => !w.startsWith("-"));
  let name = args[0];
  if (name === "run" || name === "run-script") name = args[1];
  else if (pm === "npm" && !["test", "start", "stop", "restart", "t"].includes(name ?? "")) return null;
  else if (pm === "bun" && name !== "test") return null;
  if (!name || PM_BUILTINS.has(name)) return null;
  if (name === "t") name = "test";
  return name;
}

/**
 * @param {{files:string[], outside?:(rel:string)=>boolean, read:(rel:string)=>string, exists:(rel:string)=>boolean, scripts:Record<string,string>|null, config:object}} input
 */
export function runDocsCheck(input) {
  const issues = [];
  const warnings = [];
  const ix = buildIndex(input.files);
  const has = (rel) => ix.files.has(rel) || ix.dirs.has(rel) || input.exists(rel);
  for (const f of REQUIRED_FILES) if (!ix.files.has(f)) issues.push({ file: f, message: "missing (required by SAF)" });

  let links = 0;
  for (const file of input.files.filter(inLinkScope)) {
    for (const link of extractLinks(input.read(file))) {
      const target = localTarget(link.target);
      if (target === null) continue;
      links++;
      const resolved = posix.normalize(target.startsWith("/") ? target.slice(1) : posix.join(posix.dirname(file), target)).replace(/\/$/, "");
      if (resolved === ".." || resolved.startsWith("../")) issues.push({ file, line: link.line, message: `link leaves the repo: ${link.target}` });
      else if (!has(resolved === "." ? "" : resolved)) issues.push({ file, line: link.line, message: `broken link: ${link.target}` });
    }
  }

  let commands = 0;
  const allowMissing = [".claude/settings.local.json", ".saf/memory", ".saf-lane.json", input.config.workflow.worktreeDir, "docs/plan/evidence", "docs/archive"];
  const topLevel = new Set(input.files.map((f) => f.split("/")[0]));
  for (const file of input.files.filter(isAgentLoaded)) {
    const src = input.read(file);
    const lines = src.split(/\r?\n/).length;
    for (const [re, max] of LINE_LIMITS) if (re.test(file) && lines > max) issues.push({ file, message: `${lines} lines — limit ${max} (move detail to its topic home)` });
    const used = [...shellCommands(src).map((c) => ({ line: c.line, text: c.text }))];
    for (const { n, text } of src.split(/\r?\n/).map((t, i) => ({ n: i + 1, text: t }))) {
      for (const s of codeSpans(text)) used.push({ line: n, text: s.content });
    }
    for (const c of used) {
      for (const piece of c.text.split(/&&|\|\||;|\|/)) {
        const name = scriptOf(piece);
        if (!name) continue;
        commands++;
        if (input.scripts && !(name in input.scripts)) issues.push({ file, line: c.line, message: `script "${name}" does not exist in package.json` });
      }
    }
    src.split(/\r?\n/).forEach((text, i) => {
      for (const s of codeSpans(text)) {
        const p = s.content.trim();
        if (!/^\.?[\w-]+(?:\/[\w.@-]+)+\/?$/.test(p) || /[*{}<>]/.test(p)) continue;
        if (!topLevel.has(p.split("/")[0])) continue;
        const clean = p.replace(/\/$/, "");
        if (!has(clean) && !allowMissing.some((a) => clean === a || clean.startsWith(`${a}/`))) issues.push({ file, line: i + 1, message: `path in backticks does not exist: ${p}` });
      }
    });
    for (const { n, text } of proseLines(src)) {
      const imp = text.trim().match(/^@([\w./-]+\.md)$/); // a line that is only `@<path>.md` of an existing file is a deliberate import (docs/specs/adopt-rules.md rule 2)
      const target = imp ? posix.normalize(imp[1]) : null; // only a tracked file inside the project root: no absolute path, nothing that climbs out
      if (target && !target.startsWith("/") && target !== ".." && !target.startsWith("../") && ix.files.has(target)) continue;
      if (imp) {
        issues.push({ file, line: n, message: `bare "@${imp[1]}" outside backticks — Claude Code would import it as a file` });
        continue;
      }
      const m = text.match(/(^|[\s(])@[A-Za-z][\w./-]*/);
      if (m && !/[\w.-]@/.test(text.slice(Math.max(0, (m.index ?? 0) - 1), (m.index ?? 0) + 2))) issues.push({ file, line: n, message: `bare "${m[0].trim()}" outside backticks — Claude Code would import it as a file` });
    }
  }

  for (const file of input.files.filter((f) => f.startsWith(".claude/rules/") && f.endsWith(".md"))) {
    const fm = frontmatter(input.read(file));
    let paths = [];
    try {
      const data = fm ? parseYaml(fm.yaml) : {};
      paths = Array.isArray(data.paths) ? data.paths : typeof data.paths === "string" ? [data.paths] : [];
    } catch (e) {
      issues.push({ file, message: `frontmatter is not readable YAML (${e.message})` });
      continue;
    }
    if (!paths.length) {
      issues.push({ file, message: "needs a `paths:` list in frontmatter (path-scoped rule)" });
      continue;
    }
    const res = paths.map((p) => globToRegExp(p));
    if (!input.files.some((f) => res.some((re) => re.test(f)))) warnings.push({ file, message: `paths match no file yet (${paths.join(", ")})` });
  }

  const roles = roleTable(input.config);
  let agents = 0;
  const models = new Set();
  for (const r of roles) {
    const file = `.claude/agents/${r.name}.md`;
    if (!ix.files.has(file)) {
      issues.push({ file, message: `missing agent for enabled role "${r.name}"` });
      continue;
    }
    agents++;
    const fm = frontmatter(input.read(file));
    let data = {};
    try {
      data = fm ? parseYaml(fm.yaml) : {};
    } catch (e) {
      issues.push({ file, message: `frontmatter is not readable YAML (${e.message})` });
      continue;
    }
    if (data.name !== r.name) issues.push({ file, message: `name: must be "${r.name}" (the file name)` });
    if (typeof data.description !== "string" || !data.description.trim()) issues.push({ file, message: "description: is required (Claude routes work by it)" });
    if (typeof data.model !== "string" || !FULL_MODEL_ID.test(data.model)) issues.push({ file, message: `model: must be a full model id like ${r.model} (short names hide which model runs)` });
    else if (data.model !== r.model) issues.push({ file, message: `model: ${data.model} differs from saf.config.json (${r.model}) — re-run setup or set models.overrides` });
    else models.add(data.model);
    if (!EFFORTS.includes(data.effort)) issues.push({ file, message: `effort: must be one of ${EFFORTS.join("/")}` });
    if (r.readOnly) {
      const tools = typeof data.tools === "string" ? data.tools.split(",").map((t) => t.trim()).filter(Boolean) : [];
      if (!tools.length || tools.some((t) => !READ_TOOLS.has(t))) issues.push({ file, message: `read-only role must list only ${[...READ_TOOLS].join(", ")} in tools:` });
    }
  }

  const enabledNames = new Set(roles.map((r) => r.name));
  for (const file of input.files) {
    const m = file.match(VARIANT_FILE);
    if (!m || enabledNames.has(`${m[1]}-${m[2]}`)) continue;
    const [, role, effort] = m;
    if (!enabledNames.has(role)) {
      if (Object.hasOwn(ROLE_LIBRARY, role)) issues.push({ file, message: `variant agent of "${role}", which is not an enabled role — remove the file or enable the role` });
      continue;
    }
    let data = {};
    try {
      const fm = frontmatter(input.read(file));
      data = fm ? parseYaml(fm.yaml) : {};
    } catch (e) {
      issues.push({ file, message: `frontmatter is not readable YAML (${e.message})` });
      continue;
    }
    if (data.name !== `${role}-${effort}`) issues.push({ file, message: `name: must be "${role}-${effort}" (the file name)` });
    if (data.effort !== effort) issues.push({ file, message: `effort: must be "${effort}" (the file name ends with it)` });
  }

  for (const file of input.files.filter((f) => SETTINGS_FILE.test(f))) {
    const src = input.read(file);
    let json;
    try {
      json = JSON.parse(src);
    } catch {
      issues.push({ file, message: "not valid JSON" });
      continue;
    }
    if (json && typeof json === "object" && "env" in json) {
      const line = src.split(/\r?\n/).findIndex((l) => /"env"\s*:/.test(l)) + 1;
      issues.push({ file, line: line || undefined, message: "tracked settings must not have an env block — move it to .claude/settings.local.json (not tracked)" });
    }
    src.split(/\r?\n/).forEach((l, i) => {
      if (/ANTHROPIC_[A-Z_]+"\s*:/.test(l)) issues.push({ file, line: i + 1, message: "ANTHROPIC_ value in a tracked settings file (value not shown)" });
    });
  }

  if (ix.files.has("CLAUDE.md")) {
    const root = input.read("CLAUDE.md");
    for (const m of models) if (!root.includes(`claude --model ${m}`)) issues.push({ file: "CLAUDE.md", message: `no \`claude --model ${m}\` line (how to open a session per role)` });
  }
  issues.push(...mandatoryText(input, ix));
  return { issues, warnings, stats: { markdown: input.files.filter((f) => f.endsWith(".md") && !isVendor(f)).length, links, commands, agents } };
}

/** Rules 14-16: one issue per missing or forbidden text, naming the file; an unreadable docs-rules.json is one issue and its rules are skipped (rule 2). */
function mandatoryText(input, ix) {
  const issues = [];
  const missing = (file, text) => issues.push({ file, message: `missing the required text "${text}"` });
  const norm = (t) => t.replace(/\r\n/g, "\n");
  const effortSuffix = new RegExp(`-(${EFFORTS.join("|")})$`);
  for (const { roles: names, text } of AGENT_REQUIRED_TEXT) {
    for (const file of input.files.filter((f) => f.startsWith(".claude/agents/") && f.endsWith(".md"))) {
      const role = file.slice(".claude/agents/".length, -".md".length).replace(effortSuffix, "");
      if (names.includes(role) && !norm(input.read(file)).includes(text)) issues.push({ file, message: `missing the completion-contract sentence "${text}" (docs/specs/agent-instructions.md rule 10)` });
    }
  }
  if (!ix.files.has(DOCS_RULES_FILE) && !input.exists(DOCS_RULES_FILE)) return issues;
  const bad = (why) => issues.push({ file: DOCS_RULES_FILE, message: `${why} — the project's mandatory text was not checked` });
  if (input.outside?.(DOCS_RULES_FILE)) {
    bad("it is a link to somewhere outside the project");
    return issues;
  }
  let data;
  try {
    const raw = input.read(DOCS_RULES_FILE);
    if (typeof raw !== "string") return issues; // nothing to read: the file is not there
    if (Buffer.byteLength(raw) > DOCS_RULE_LIMITS.file) {
      bad(`larger than ${DOCS_RULE_LIMITS.file} bytes`);
      return issues;
    }
    data = JSON.parse(raw);
  } catch (e) {
    if (e?.code !== "ENOENT") bad(e instanceof SyntaxError ? `not valid JSON (${e.message.split("\n")[0]})` : `cannot be read (${e?.code ?? "unknown error"})`);
    return issues;
  }
  let errors;
  try {
    errors = validate(JSON.parse(readFileSync(DOCS_RULES_SCHEMA, "utf8")), data);
  } catch {
    bad("the schema of this file could not be read");
    return issues;
  }
  const LISTS = ["mustContain", "mustNotContain"];
  const none = errors.length || !Array.isArray(data) ? -1 : data.findIndex((r) => !LISTS.some((k) => k in r));
  const tooMany = (n, k, r) => [r[k].length > DOCS_RULE_LIMITS.texts ? `$[${n}].${k}: more than ${DOCS_RULE_LIMITS.texts} texts` : null, ...r[k].map((t, i) => (t.length > DOCS_RULE_LIMITS.text ? `$[${n}].${k}[${i}]: longer than ${DOCS_RULE_LIMITS.text} characters` : null))];
  const limit = errors[0] ?? (none >= 0 ? `$[${none}]: needs mustContain or mustNotContain` : data.length > DOCS_RULE_LIMITS.rules ? `$: more than ${DOCS_RULE_LIMITS.rules} rules` : data.flatMap((r, n) => LISTS.filter((k) => r[k]).flatMap((k) => tooMany(n, k, r))).find(Boolean));
  if (limit) {
    bad(limit);
    return issues;
  }
  for (const rule of data) {
    const what = rule.mustContain && rule.mustNotContain ? "its required and forbidden text were" : rule.mustContain ? "its required text was" : "its forbidden text was";
    const file = posix.normalize(rule.file.replace(/\\/g, "/"));
    if (file.startsWith("/") || file === ".." || file.startsWith("../") || !(ix.files.has(file) || input.exists(file))) {
      issues.push({ file: rule.file, message: `named in ${DOCS_RULES_FILE} but not a file of this project — ${what} not checked` });
      continue;
    }
    if (input.outside?.(file)) {
      issues.push({ file, message: `is a link to somewhere outside the project — ${what} not checked` });
      continue;
    }
    let src;
    try {
      src = norm(input.read(file));
    } catch {
      issues.push({ file, message: `cannot be read — ${what} not checked` });
      continue;
    }
    for (const text of rule.mustContain ?? []) if (!src.includes(norm(text))) missing(file, text);
    for (const text of rule.mustNotContain ?? []) if (src.includes(norm(text))) issues.push({ file, message: `contains the text that must not be there "${text}"` });
  }
  return issues;
}

/** Is this project file (or a folder on its way) a link that leads out of the project? A path that cannot be resolved is not (it is read, or reported, as missing). */
function linksOutside(root, rel) {
  try {
    const realRoot = realpathSync(root);
    const real = realpathSync(join(root, rel));
    return real !== realRoot && !real.startsWith(realRoot + sep);
  } catch {
    return false;
  }
}

export function docsInputFor(root, files, config) {
  let scripts = null;
  if (existsSync(join(root, "package.json"))) {
    try {
      scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};
    } catch {
      scripts = {};
    }
  }
  return { files, read: (rel) => readFileSync(join(root, rel), "utf8"), exists: (rel) => existsSync(join(root, rel)), outside: (rel) => linksOutside(root, rel), scripts, config };
}
