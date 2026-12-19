import { createHash, randomBytes } from "node:crypto";
import { openSync, closeSync, fsyncSync, fchmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, posix, relative, resolve } from "node:path";
import { CONFIG_FILE, ConfigError, CORE_SKILLS, codeCap, ENGINE_DIR, ENGINE_SCRIPTS, EXTENSION_DIR, HARD_STOP_FACTOR, LOCAL_CONFIG_FILE, MODEL_PRESETS, NEW_SETUP_PAIRING, PAIRING_MODES, ROLE_LIBRARY, SAF_DIR, SKILL_PACKS, UI_PATHS, hasUiRule, isExtensionPath, pairingAgents, resolveConfig, roleTable, scriptCommand, validateConfig, variantNames } from "./config.mjs";
import { APPROVAL_KINDS } from "./approvals.mjs";
import { BACKLOG_FILE } from "./backlog.mjs";
import { detectProject } from "./detect.mjs";
import { unifiedDiff } from "./diff.mjs";
import { scriptOf } from "./docs.mjs";
import { variantAgents } from "./effort.mjs";
import { FRICTION_FILE, SELF_FIX_KINDS, SELF_FIX_LIMITS } from "./friction.mjs";
import { LOG_FILES } from "./auditlog.mjs";
import { IDEAS_FILE } from "./ideas.mjs";
import { ORDERS_FILE } from "./orders.mjs";
import { PACK_ADD_FOLDER, PACKS_DIR, PACKS_SHIPPED, folderFiles, packDifference, packListLines, packShowLines, readPack, realOf, safe, shippedName, withinOrSame } from "./packs.mjs";
import { loadPlan } from "./plan.mjs";
import { generatedFiles } from "./task.mjs";
import { render } from "./template.mjs";
import { languageName, textFor } from "./text.mjs";

/**
 * Generator — turns setup answers into the full project system:
 * CLAUDE.md · docs/INDEX.md · docs/DECISIONS.md · docs/plan/ (README, M0 gate, first card, optional M1 draft) ·
 * .claude/agents · .claude/commands (/saf · /saf-plan) · .claude/rules · skills (core + chosen packs) · settings.json hooks · package scripts.
 *
 * Safety: a file that exists and was not written by SAF (or was edited since) is moved to docs/archive/ before
 * it is replaced. `.saf/manifest.json` records what SAF wrote. settings.json · .gitignore · package.json are merged, not replaced.
 */

export const TEMPLATES = join(SAF_DIR, "templates");
export const MANIFEST = ".saf/manifest.json";
export const ARCHIVE = "docs/archive/pre-saf";
const EVIDENCE_ARCHIVE = `${ARCHIVE}/evidence`; // adopt-rules.md rule 11
const ENGINE_BIN = `${ENGINE_DIR}/bin/saf.mjs`; // a script that runs this is SAF's own
export const SAF_VERSION = () => readFileSync(join(SAF_DIR, "VERSION"), "utf8").trim();

const sha = (s) => createHash("sha1").update(s).digest("hex");
/** Text as SAF wrote it: a checkout that converted line endings to CRLF is still "unchanged". */
const readText = (abs) => readFileSync(abs, "utf8").replace(/\r\n/g, "\n");
/** Templates are stored with LF; a checkout with CRLF line endings must render the same bytes. */
const readTemplate = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
export const COMMANDS = ["saf", "saf-plan"];
/** Files the team keeps writing in after setup: a re-run keeps them when edited (a trailing "/" = everything under that folder). */
export const LIVING_FILES = ["docs/DECISIONS.md", "docs/INDEX.md", "docs/project-rules.md", "docs/plan/milestones/", "docs/plan/tasks/"];
const isLiving = (rel) => !posix.basename(rel).startsWith("_") && LIVING_FILES.some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));

/** Agent-facing folders SAF owns files in — a file SAF wrote there that is no longer planned is removed when unedited. */
const OWNED_DIRS = [".claude/commands/", ".claude/skills/", ".claude/agents/", ".claude/rules/"];
/** Skills shipped in this project: core + chosen packs (one skill per pack). */
export const skillsFor = (config) => [...CORE_SKILLS, ...config.skills.packs];
const TYPE_LABEL = { "web-app": "web app / SaaS", mobile: "mobile app", game: "game", api: "API / backend", erp: "ERP / business system", "data-ai": "data / AI", "library-cli": "library / CLI", other: "other" };

function readJson(p, fallback) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const MANIFEST_UNREADABLE = `${MANIFEST} is not readable`;

/** Extension-points rule 1: nothing in the project's own folder is ever written, moved or removed by setup, upgrade or the refresh — a path there stops the run. */
function keepOut(rel) {
  if (isExtensionPath(rel)) throw new Error(`${rel} is in ${EXTENSION_DIR}/, the project's own folder — SAF never writes, moves or removes anything there`);
}

/** The manifest: missing → `{ files: {} }` (a first run); present but broken (not JSON, not an object, `files` not an object) → null. A path in the extension folder is not read from it: the manifest never lists that folder, so the next write drops such an entry. */
function readManifest(root) {
  const file = join(root, MANIFEST);
  if (!existsSync(file)) return { files: {} };
  let m = null;
  try {
    m = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  if (!isObject(m) || !isObject(m.files)) return null;
  m.files = Object.fromEntries(Object.entries(m.files).filter(([rel]) => !isExtensionPath(rel)));
  return m;
}

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** Which rule templates apply, with their `paths:` globs. */
function ruleSet(config, detected) {
  const t = config.project.type;
  const lang = detected.languages;
  const testGlobs = ["**/*.test.*", "**/*.spec.*", "**/test_*.py", "**/*_test.py", "**/*_test.go", "tests/**", "test/**", "e2e/**"];
  const rules = [
    { name: "tests", paths: testGlobs },
    { name: "plan-files", paths: ["docs/plan/**", "docs/specs/**"] },
    { name: "secrets-config", paths: [".claude/settings*.json", "**/*.env*", "**/config/**", ".github/workflows/**", "**/wrangler.*", "**/docker-compose*.yml"] },
  ];
  if (hasUiRule(config)) rules.push({ name: "ui", paths: [...UI_PATHS] });
  if (["web-app", "api", "game", "erp", "mobile"].includes(t)) rules.push({ name: "server-authority", paths: ["server/**", "api/**", "src/server/**", "src/api/**", "src/routes/**", "functions/**", "workers/**", "backend/**"] });
  if (config.stack.database && config.stack.database !== "none") rules.push({ name: "database", paths: ["**/migrations/**", "supabase/**", "prisma/**", "drizzle/**", "db/**", "src/db/**", "server/db/**"] });
  if (lang.includes("Python") && !rules.some((r) => r.name === "tests")) rules.push({ name: "tests", paths: testGlobs });
  return rules;
}

function sessionRows(roles, docLang) {
  const by = new Map();
  for (const r of roles) {
    const row = by.get(r.model) ?? { model: r.model, roles: [], tiers: new Set() };
    row.roles.push(r.name);
    row.tiers.add(r.tier);
    by.set(r.model, row);
  }
  const labels = textFor(docLang).sessionWork;
  const work = (tiers) => {
    const planner = tiers.has("planner");
    const builder = tiers.has("builder");
    return planner && builder ? labels.both : planner ? labels.planner : labels.builder;
  };
  return [...by.values()].map((r) => ({ model: r.model, roles: r.roles.map((n) => `\`${n}\``).join(" · "), work: work(r.tiers) }));
}

/** Align trailing `# comments` inside ```bash blocks so command lists read as a table. */
export function alignShellComments(md) {
  return md.replace(/(```(?:bash|sh)\n)([\s\S]*?)(```)/g, (_, open, body, close) => {
    const lines = body.split("\n");
    const split = lines.map((l) => l.match(/^(\S.*?)\s{2,}(# .*)$/));
    const width = Math.max(0, ...split.filter(Boolean).map((m) => m[1].length));
    return open + lines.map((l, i) => (split[i] ? `${split[i][1].padEnd(width + 2)}${split[i][2]}` : l)).join("\n") + close;
  });
}

/** The word that joins two alternatives in generated text, per document language. */
const OR_WORD = { en: "or", th: "หรือ" };

export function templateData(config, detected, opts = {}) {
  const pm = config.stack.packageManager;
  const c = (s, a) => scriptCommand(pm, s, a);
  const roles = roleTable(config);
  const scripts = opts.scripts ?? null;
  const ready = (cmd) => {
    if (!cmd) return false;
    const name = scriptOf(cmd);
    return !name || !scripts || name in scripts || Object.keys(ENGINE_SCRIPTS).includes(name);
  };
  const projectCommands = ["typecheck", "lint", "test", "e2e", "build"]
    .map((key) => ({ key, cmd: config.stack.commands[key] }))
    .filter((x) => x.cmd)
    .map((x) => ({ ...x, ready: ready(x.cmd) }));
  const projectChecks = projectCommands.filter((x) => x.ready && x.key !== "e2e").map((x) => x.cmd);
  const dl = config.people.docLanguage;
  const goal = config.firstMilestone.goal.trim();
  // first sentence: a line break, "。", or a dot followed by a space or the end ("v0.1.0" stays whole)
  const firstLine = goal.split(/\n|。|\.(?=\s|$)/)[0].trim();
  // long goals are cut at a word boundary, never mid-word
  const m1Title = (firstLine.length > 80 ? `${firstLine.slice(0, 80).replace(/\s+\S*$/, "")}…` : firstLine) || "First milestone";
  const today = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const presetName = { max: "Max", balanced: "Balanced", economy: "Economy", custom: "Custom" }[config.models.preset];
  // rule 8: "auto" shows as words, never as the numbers of the machine that generated the file
  const workflow = config.workflow.lanes.code === "auto" ? { ...config.workflow, lanes: { ...config.workflow.lanes, code: textFor(dl).lanesAuto } } : config.workflow;
  return {
    ...config,
    workflow,
    saf: { version: opts.version ?? "" },
    owner: config.people.ownerTitle,
    today,
    typeLabel: TYPE_LABEL[config.project.type],
    docLanguageName: languageName(dl, dl),
    chatLanguageName: languageName(config.people.chatLanguage, dl),
    reportLanguageName: languageName(config.roles.reportLanguage, dl),
    uiLanguagesText: config.people.uiLanguages.join(", "),
    presetName,
    effortBySize: config.models.effort === "by-size",
    pairingOn: config.models.pairing === "on",
    designerVariant: variantAgents(config).find((v) => v.role === "designer")?.name ?? "",
    presetIsStandard: !!MODEL_PRESETS[config.models.preset],
    roles,
    coreRoles: roles.filter((r) => ["designer", "spec-reviewer", "implementer", "qa-runner"].includes(r.name)),
    extraRoles: roles.filter((r) => !["designer", "spec-reviewer", "implementer", "qa-runner"].includes(r.name)),
    roleNames: roles.map((r) => r.name).join(", "),
    skillNamesText: skillsFor(config).map((n) => `\`${n}\``).join(" · "),
    hasRole: Object.fromEntries(roles.map((r) => [r.name.replace(/-/g, "_"), true])),
    sessionRows: sessionRows(roles, dl),
    projectCommands,
    readyCommands: projectCommands.filter((x) => x.ready),
    pendingCommands: projectCommands.filter((x) => !x.ready),
    projectChecks,
    projectChecksYaml: JSON.stringify(projectChecks),
    mergeChecksText: config.workflow.mergeChecks.map((x) => `\`${x}\``).join(" · "),
    envFilesText: config.policies.secrets.envFiles.map((x) => `\`${x}\``).join(" · "),
    dontTouchYaml: JSON.stringify([...new Set([...config.policies.forbiddenPaths, ...config.policies.ownerOnlyPaths])]),
    reviewEvery: config.workflow.review !== "m-cards",
    reviewSecurity: config.workflow.review === "every-card+security",
    releaseAuto: config.policies.release.auto === "on",
    selfFixOn: config.workflow.selfFix === "on",
    selfFixCap: SELF_FIX_LIMITS.perMilestone,
    selfFixKinds: SELF_FIX_KINDS.map((k) => `\`${k}\``).join(` ${OR_WORD[dl] ?? OR_WORD.en} `),
    lanesOn: config.workflow.worktrees && codeCap(config) > 0,
    sideOn: config.workflow.sideLanes.enabled,
    measureOn: config.workflow.measure.enabled,
    deployOwner: config.policies.deploy.mode === "owner-order",
    deployNone: config.policies.deploy.mode === "none",
    pushOwner: config.policies.push === "owner-order",
    m1: goal ? { goal, titleYaml: JSON.stringify(m1Title) } : null,
    sizeM: config.workflow.sizes.M,
    sizeL: config.workflow.sizes.L,
    testM: config.workflow.testCaps.M,
    testL: config.workflow.testCaps.L,
    hardStop: HARD_STOP_FACTOR,
    pmNpm: pm === "npm",
    pmNone: pm === "none",
    detected,
    cmd: {
      taskStart: c("task:start", "<id>"),
      taskStartLane: c("task:start", "<id> --worktree"),
      taskVerify: c("task:verify", "<id>"),
      taskVerifyM: c("task:verify", "<M>"),
      taskAbandon: c("task:abandon", "<id>"),
      taskMerge: c("task:merge", "<id>"),
      taskReview: c("task:review", "<id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]"),
      taskApprove: c("task:approve", '<target> --said "<owner words>" --files <path>[,<path>…] | --slice <gate> | --budget <continue|cut|split> | --stop <more|accept|defer|cut>'),
      taskNew: c("task:new", '<M> --title "<text>" [--size M|L] [--role <role>] [--added <reason>]'),
      taskState: c("task:state"),
      taskStateCheck: c("task:state", "--check"),
      taskNext: c("task:next", "--parallel"),
      taskProbe: c("task:probe"),
      taskEnv: c("task:env"),
      taskReport: c("task:report", "<M>"),
      taskRetro: c("task:retro", "<M>"),
      taskWatch: c("task:watch", "<M>"),
      taskApproveOutcome: c("task:approve", `<M> --outcome ${APPROVAL_KINDS.outcome.picks.join("|")} --said "<owner words>"`),
      taskCulprit: c("task:culprit", "<M>"),
      taskRelease: c("task:release", "<M>"),
      taskReleasePrepare: c("task:release", "<M> --prepare"),
      taskReleaseTag: c("task:release", "<M> --tag"),
      taskOrder: c("task:order"),
      taskIdea: c("task:idea"),
      taskIdeaAdd: c("task:idea", `add --title "<text>" --problem "<text>" --who "<text>" --signal "<text>" [--source <text>]`),
      taskLog: c("task:log"),
      taskLogCheck: c("task:log", "--check <M>"),
      taskLogLive: c("task:log", `live <card> --order <O-id>[,…] --dry-run "<text>" --result "<text>" --rollback "<text>"`),
      taskLogDecision: c("task:log", `decision <card> --what "<text>" --why "<text>" [--undo "<text>"]`),
      taskLint: c("task:lint", "<id>"),
      taskPrerun: c("task:prerun", "<id>"),
      taskPage: c("task:page", "<file>"),
      taskMocks: c("task:mocks", "<card> --shots"),
      taskDiff: c("task:diff", "<id>"),
      taskSyncPlan: c("task:sync-plan", "<id>"),
      taskDoctor: c("task:doctor"),
      taskPause: c("task:pause", "[--dry-run]"),
      taskResume: c("task:resume"),
      taskPrivacy: c("task:privacy"),
      taskFriction: c("task:friction"),
      taskFrictionAdd: c("task:friction", "add --kind <kind> --area <area> --evidence <text> <summary>"),
      taskFrictionClose: c("task:friction", "close <F-id> carded|fixed|dropped <card id or reason>"),
      taskFrictionDraft: c("task:friction", "draft"),
      taskFrictionCarded: c("task:friction", "close <F-id> carded <card id>"),
      taskBacklog: c("task:backlog"),
      taskBacklogAdd: c("task:backlog", "add --card <id> --file <path> [--lintable] <note>"),
      taskBacklogClose: c("task:backlog", "close <B-id> folded <card id> | dropped <reason>"),
      docsCheck: c("docs:check"),
      specMatrix: c("spec:matrix"),
      specMatrixCheck: c("spec:matrix", "--check"),
      checkSecrets: c("check-secrets"),
      measure: c("measure", "<command>"),
      measureStatus: c("measure", "--status"),
      startM0: c("task:start", "T-M0-01"),
      verifyM0card: c("task:verify", "T-M0-01"),
      verifyM0: c("task:verify", "M0"),
    },
  };
}

/** A document is read from templates/<lang>/, or from templates/en/ when that folder lacks it (`fallback` then names the missing path). */
function docTemplate(lang, p) {
  const own = join(TEMPLATES, lang, p);
  if (existsSync(own)) return { src: own };
  return { src: join(TEMPLATES, "en", p), fallback: `templates/${lang}/${p}` };
}

/** The warning of a document that fell back to English (setup report and dry run). */
const fallbackWarning = (f, lang) => `${f.fallback} is missing — the English template is used for document language "${lang}"`;

function plannedFiles(config, data, detected, root, packs) {
  const lang = config.people.docLanguage;
  const L = (p) => docTemplate(lang, p);
  const files = [
    [L("CLAUDE.template.md"), "CLAUDE.md"],
    [L("docs/INDEX.md"), "docs/INDEX.md"],
    [L("docs/DECISIONS.md"), "docs/DECISIONS.md"],
    [L("docs/plan/README.md"), "docs/plan/README.md"],
    [L("docs/plan/milestones/M0.md"), "docs/plan/milestones/M0.md"],
    [L("docs/plan/tasks/T-M0-01.md"), "docs/plan/tasks/M0/T-M0-01.md"],
    [L("docs/plan/tasks/_template.md"), "docs/plan/tasks/_template.md"],
    [L("docs/plan/briefs/_template.md"), "docs/plan/briefs/_template.md"],
    [L("docs/specs/_template.md"), "docs/specs/_template.md"],
  ];
  if (data.m1) files.push([L("docs/plan/milestones/M1.md"), "docs/plan/milestones/M1.md"]);
  for (const name of COMMANDS) files.push([L(`commands/${name}.md`), `.claude/commands/${name}.md`]);
  const out = files.map(([tpl, dest]) => ({ dest, content: alignShellComments(render(readTemplate(tpl.src), data)), ...(tpl.fallback && { fallback: tpl.fallback }) }));
  for (const role of data.roles) {
    const src = role.custom ? join(TEMPLATES, "agents", "_custom.md") : join(TEMPLATES, "agents", `${role.name}.md`);
    out.push({ dest: `.claude/agents/${role.name}.md`, content: render(readTemplate(src), { ...data, role: { ...role, summaryYaml: JSON.stringify(role.summary || role.name) } }) });
  }
  out.push(...variantFiles(config, data), ...strongFiles(config, data));
  for (const rule of ruleSet(config, detected)) {
    out.push({ dest: `.claude/rules/${rule.name}.md`, content: render(readTemplate(join(TEMPLATES, "rules", `${rule.name}.md`)), { ...data, rulePathsYaml: rule.paths.map((p) => `  - ${JSON.stringify(p)}`).join("\n") }) });
  }
  out.push(...skillFiles(config, data));
  if (packs) out.push(...packFiles(root, config, data, packs));
  return out;
}

/** The prefix a variant agent's description starts with (docs/specs/effort-by-size.md rule 7). */
const variantNote = (role, effort) => `Same as ${role} at ${effort} effort — use it only when task:start names it.`;

/** Variant agent files of by-size mode: the base role template rendered with the variant effort, then `name:` and `description:` rewritten. */
function variantFiles(config, data) {
  const out = [];
  for (const v of variantAgents(config)) {
    const role = data.roles.find((r) => r.name === v.role);
    if (!role) continue;
    const base = render(readTemplate(join(TEMPLATES, "agents", `${role.name}.md`)), { ...data, role: { ...role, effort: v.effort, summaryYaml: JSON.stringify(role.summary || role.name) } });
    const content = base
      .replace(/^name:.*$/m, `name: ${v.name}`)
      .replace(/^description:[ \t]*(.*)$/m, (_, d) => `description: ${JSON.stringify(`${variantNote(v.role, v.effort)} ${d.startsWith('"') ? JSON.parse(d) : d}`)}`);
    out.push({ dest: `.claude/agents/${v.name}.md`, content });
  }
  return out;
}

/** The prefix a strong agent's description starts with (docs/specs/model-pairing.md rule 2). */
const strongNote = (role, effort) => `Stronger ${role} — the planner model at ${effort} effort; use it only when task:start or task:review names it (a risk: high card, or the fix after failed review rounds).`;

/** Strong agent files of `models.pairing: on`: the base role template rendered with the planner model and the pairing effort, then `name:` and `description:` rewritten. */
function strongFiles(config, data) {
  const out = [];
  for (const s of pairingAgents(config)) {
    const role = data.roles.find((r) => r.name === s.role);
    if (!role) continue;
    const src = role.custom ? join(TEMPLATES, "agents", "_custom.md") : join(TEMPLATES, "agents", `${role.name}.md`);
    const base = render(readTemplate(src), { ...data, role: { ...role, model: s.model, effort: s.effort, summaryYaml: JSON.stringify(role.summary || role.name) } });
    const content = base
      .replace(/^name:.*$/m, `name: ${s.name}`)
      .replace(/^description:[ \t]*(.*)$/m, (_, d) => `description: ${JSON.stringify(`${strongNote(s.role, s.effort)} ${d.startsWith('"') ? JSON.parse(d) : d}`)}`);
    out.push({ dest: `.claude/agents/${s.name}.md`, content });
  }
  return out;
}

/** Every variant agent file name the table can produce for the library roles, whatever the project (`variantNames` without overrides). */
const VARIANT_DESTS = new Set(variantNames(Object.keys(ROLE_LIBRARY)).map((v) => `.claude/agents/${v.name}.md`));

/** Whether `rel` is a variant agent file SAF owns: a name of the table, and not the base file of an enabled role (a custom role may be named `implementer-high`). */
const isVariantDest = (rel, config) => (VARIANT_DESTS.has(rel) && !roleTable(config).some((r) => rel === `.claude/agents/${r.name}.md`)) || pairingAgents(config).some((s) => rel === `.claude/agents/${s.name}.md`);

/** Skill files rendered with the project's data (commands, languages) — core skills + chosen packs. */
function skillFiles(config, data) {
  const out = [];
  for (const skill of skillsFor(config)) {
    const dir = join(TEMPLATES, "skills", skill);
    for (const f of walk(dir)) {
      const rel = relative(dir, f).split("\\").join("/");
      const raw = readTemplate(f);
      out.push({ dest: `.claude/skills/${skill}/${rel}`, content: rel.endsWith(".md") ? render(raw, data) : raw, kit: true });
    }
  }
  return out;
}

/** Pack install messages (data, so the setup report, the dry run and the upgrade say the same words). */
const PACK_TEXT = {
  skipped: (who, why) => `skill pack ${who} was not installed or updated: ${why} — files already installed stay as they are`,
  mismatch: (who, now, files) => `skill pack ${who}: its content hash is now ${now}, not the one in ${CONFIG_FILE} — not installed or updated until you read it again (saf pack show) and change the hash${files.length ? `; files that would change: ${files.join(", ")}` : ""}`,
  outside: (dest) => `${dest} would leave .claude/skills/<skill>/`,
  linked: (who, dest) => `skill pack ${who}: ${dest} is a symbolic link — SAF never writes through a link, so that file was not installed or updated`,
  rebuilt: (who, skills) => `skill pack ${who}: its record in ${MANIFEST} could not be read — the record was rebuilt from the installed skill folders no other pack owns (${skills.join(", ")}); they stay until the pack installs again or its entry is removed`,
  pending: (who, skills) => `skill pack ${who}: the record was rebuilt provisionally. Ownership is still uncertain for ${skills.join(", ")}. Keeping these folders until the remaining packs install or are removed.`,
  notRendered: `a file cannot be rendered with the project's settings`,
  missing: "the folder does not exist",
};

/** Whether `abs` (a folder that may not exist yet) resolves, through any link, to a place inside `base`'s real path. */
const staysInside = (abs, base) => withinOrSame(realOf(abs), base);

/** The `.claude/skills/<skill>/<rest>` destinations of a pack's files, or the first one that would leave the skill folder. */
function packDests(root, pack) {
  const out = [];
  const realRoot = realOf(root);
  for (const f of pack.files) {
    const [, skill, ...rest] = f.path.split("/");
    const dest = `.claude/skills/${skill}/${rest.join("/")}`;
    const base = join(realRoot, ".claude", "skills", skill);
    if (!staysInside(dirname(join(root, ...dest.split("/"))), base)) return { outside: dest };
    out.push({ path: f.path, dest });
  }
  return { dests: out };
}

/** The skills of a manifest pack record — `[]` for a record whose `skills` is not a list of text (a hand-edited manifest, B-136). */
const skillsOf = (record) => (isObject(record) && Array.isArray(record.skills) ? record.skills.filter((x) => typeof x === "string") : []);

/** Rule 14: the names in `.claude/skills/` that SAF did not write — no manifest entry under that folder. A link that leads somewhere is left out (rule 17 refuses it with its own reason); a dangling link counts, so the dry run and the apply agree. */
function handWrittenSkills(root, files) {
  let names;
  try {
    names = readdirSync(join(root, ".claude", "skills"));
  } catch {
    return [];
  }
  return names.filter((n) => !Object.keys(files ?? {}).some((rel) => rel.startsWith(`.claude/skills/${n}/`)) && !isLiveLink(join(root, ".claude", "skills", n)));
}

/** The record of a pack that was installed before: the manifest entry whose path resolves to `abs` or whose key is the pack's name (B-116). */
const priorRecord = (root, before, abs, name) =>
  Object.entries(before).find(([, r]) => isObject(r) && typeof r.path === "string" && resolve(root, r.path) === abs)
  ?? (name !== undefined && Object.hasOwn(before, name) ? [name, before[name]] : undefined);

// A provisional list is a recovery hint, never proof of ownership (rules 10–11).
const ownsSkills = (r) => Array.isArray(r?.skills) && !Array.isArray(r.pending);

const confirmedSkills = (r) => skillsOf(r).filter((x) => !Array.isArray(r.pending) || !r.pending.includes(x));

const isLink = (abs) => {
  try {
    return lstatSync(abs).isSymbolicLink();
  } catch {
    return false;
  }
};
/** A symbolic link whose target exists (`realpath` works). */
const isLiveLink = (abs) => {
  if (!isLink(abs)) return false;
  try {
    realpathSync(abs);
    return true;
  } catch {
    return false;
  }
};

/**
 * Rule 9–10, 14–17 of docs/specs/skill-packs.md: the files of every `skills.external` entry whose pack is read again now
 * (never trusting an earlier `pack show`), is valid and hashes to the entry. Anything else installs nothing and adds a
 * warning; what was installed for that entry before is carried (`packs.carried`) so it is never retired for this reason.
 * `packs` = `{ before, record, carried, warnings }`: the manifest's record in, the record to write, files to keep, messages out.
 */
function packFiles(root, config, data, packs) {
  const out = [];
  const takenPacks = new Set();
  const takenSkills = new Set();
  const handWritten = handWrittenSkills(root, packs.files);
  const entries = config.skills.external;
  const shipped = new Set([...CORE_SKILLS, ...SKILL_PACKS, "saf-setup"]);
  const folders = new Set(Object.keys(packs.files).filter((rel) => rel.startsWith(".claude/skills/")).map((rel) => rel.split("/")[2]));
  const configured = new Set(entries.map((entry) => resolve(root, entry.path)));
  // Both reinstall decisions and diagnostics must see the same pre-run
  // history, even after earlier installs have changed the next manifest.
  const history = new Map([...packs.owners].map(([name, path]) => [name, resolve(root, path)]));
  for (const record of Object.values(packs.before)) {
    if (typeof record?.path !== "string" || !record.path) continue;
    for (const name of confirmedSkills(record)) history.set(name, resolve(root, record.path));
  }
  const deferred = []; // entries whose record is unreadable: handled after the loop (rule 11 "owns")
  const installs = [];
  const carries = [];
  const mismatches = [];
  const unavailable = [];
  const candidates = [];
  const keepSkill = (skill) => {
    let any = false;
    for (const rel of Object.keys(packs.files)) {
      if (!rel.startsWith(`.claude/skills/${skill}/`)) continue;
      any = true;
      if (!out.some((f) => f.dest === rel)) packs.carried.add(rel);
    }
    return any;
  };
  /** A record under `key` for `skills` — under a key no pack can have (`~`) when `key` is already used this run, so kept files always keep a record. */
  const addRecord = (key, base, skills) => {
    if (!skills.length && !base.pending?.length) return;
    let at = key;
    for (let n = 2; packs.record[at]; n++) at = `${key}~${n}`;
    packs.record[at] = { ...base, skills };
    return packs.record[at];
  };
  // Rebuild only after installs and valid records have claimed their folders. A null
  // record has no path. Even a successful install under the old name could
  // be a different pack, so a name match cannot consume that recovery hint.
  const rebuildRecords = (waiting) => {
    const orphans = Object.entries(packs.before).filter(([, r]) => !ownsSkills(r) && typeof r?.path !== "string");
    const active = new Set();
    const queue = waiting.filter((w) => {
      if (!w.partial && Object.values(packs.record).some((r) => typeof r.path === "string" && resolve(root, r.path) === w.abs)) return false;
      w.historyOnly = !w.prior && !packs.unknownRecord && !orphans.length;
      if (active.has(w.abs) || (w.historyOnly && ![...history.values()].includes(w.abs))) return false;
      active.add(w.abs);
      return true;
    });
    if (!queue.length) return;
    const unmatched = queue.filter((w) => !w.prior);
    if (orphans.length === 1 && unmatched.length === 1) unmatched[0].prior = orphans[0];

    const given = new Set([...Object.values(packs.record), ...Object.values(packs.before)].flatMap(confirmedSkills));
    const wanted = (x) => queue.some((w) => (!w.historyOnly || history.get(x) === w.abs)
      && (!w.installing || w.pack.skills.some((sk) => sk.name === x)));
    const available = [...folders].filter((x) => !shipped.has(x) && !given.has(x) && wanted(x) && keepSkill(x)).sort();
    if (!available.length) return;
    // No failed entry can settle ownership. Keep every plausible path in the
    // manifest, even one with an empty list. Re-evaluate after each install or
    // removal until a single candidate remains. Never break ties by config order.
    const pending = queue.length > 1;
    const failed = queue.filter((w) => !w.installing);
    const allReadable = queue.every((w) => w.pack.name !== undefined);
    for (const w of queue) w.mine = [];
    for (const x of available) {
      const listed = queue.filter((w) => w.pack.skills.some((sk) => sk.name === x));
      if (!pending) queue[0].mine.push(x);
      else if (failed.length === 1 && !allReadable) failed[0].mine.push(x);
      else if (listed.length === 1 && allReadable) listed[0].mine.push(x);
    }
    for (const w of queue) {
      const readable = w.pack.name !== undefined;
      const old = isObject(w.prior?.[1]) ? w.prior[1] : {};
      // a key no later pack can be named: a name pattern has no ":"
      const key = w.prior?.[0] ?? w.pack.name ?? `unreadable:${w.entry.path}`;
      const base = { path: w.entry.path };
      if (pending) base.pending = available;
      else base.rebuilt = true;
      if (typeof old.version === "string") base.version = old.version;
      if (typeof old.sha256 === "string") base.sha256 = old.sha256;
      if (w.partial) {
        Object.assign(w.partial, pending ? { pending: available } : { rebuilt: true });
        w.partial.skills.push(...w.mine);
      } else addRecord(key, base, w.mine);
      const who = readable ? `"${safe(w.pack.name)}" (${w.given})` : `"${w.given}"`;
      const message = pending ? PACK_TEXT.pending : PACK_TEXT.rebuilt;
      packs.warnings.push(message(who, available.map((k) => safe(k, 200))));
    }
  };
  for (const entry of entries) {
    const abs = resolve(root, entry.path);
    let prior; // known once the pack is read (its name can match the record too)
    let pack;
    const carry = () => carries.push(() => {
      if (prior && ownsSkills(prior[1])) {
        const claimed = Object.values(packs.record);
        // an entry of the same folder already installed this run: its files and record are the truth, never an older twin's
        if (claimed.some((r) => isObject(r) && typeof r.path === "string" && resolve(root, r.path) === abs)) return;
        const taken = new Set(claimed.flatMap(skillsOf));
        const own = skillsOf(prior[1]).filter((x) => !taken.has(x));
        const kept = own.filter(keepSkill);
        addRecord(prior[0], prior[1], kept);
        if (prior[1].rebuilt && kept.length) packs.warnings.push(PACK_TEXT.rebuilt(`"${given}"`, kept.map((k) => safe(k, 200))));
      } else {
        const kept = confirmedSkills(prior?.[1]).filter(keepSkill);
        const partial = kept.length ? addRecord(prior[0], prior[1], kept) : undefined;
        if (partial) delete partial.pending;
        deferred.push({ abs, entry, prior, pack, given, partial });
      }
    });
    const skip = (who, why) => {
      unavailable.push(prior?.[1]);
      packs.warnings.push(PACK_TEXT.skipped(who, why));
      carry();
    };
    const given = safe(entry.path, 200);
    pack = readPack(abs, { takenPacks: [...takenPacks], takenSkills: [...takenSkills], handWritten, project: root });
    prior = priorRecord(root, packs.before, abs, pack.name);
    // A name may be reused while its old path is still configured under a new name.
    const priorPath = typeof prior?.[1]?.path === "string" ? resolve(root, prior[1].path) : undefined;
    if (priorPath && priorPath !== abs && configured.has(priorPath)) prior = undefined;
    // whatever this entry names, or installed before, is taken from here on — even when the entry is then skipped
    if (pack.name) takenPacks.add(pack.name);
    for (const sk of pack.skills ?? []) takenSkills.add(sk.name);
    if (prior) {
      takenPacks.add(prior[0]);
      for (const sk of confirmedSkills(prior[1])) takenSkills.add(sk);
    }
    if (!pack.ok) {
      skip(`"${given}"`, !existsSync(abs) ? PACK_TEXT.missing : pack.problems.slice(0, 3).map((p) => safe(p, 200)).join("; "));
      continue;
    }
    const who = `"${safe(pack.name)}" (${given})`;
    const planned = packDests(root, pack);
    if (planned.outside) {
      skip(who, PACK_TEXT.outside(planned.outside));
      continue;
    }
    let files;
    try {
      files = planned.dests.map((d) => ({ dest: d.dest, path: d.path, content: render(pack.texts[d.path], data), pack: pack.name }));
    } catch {
      skip(who, PACK_TEXT.notRendered);
      continue;
    }
    if (pack.hash !== entry.sha256) {
      unavailable.push(prior?.[1]);
      // A damaged list can hide dropped files until recovery has finished.
      mismatches.push(() => {
        const record = Object.values(packs.record).find((r) => typeof r.path === "string" && resolve(root, r.path) === abs);
        const mine = new Set([...confirmedSkills(prior?.[1]), ...confirmedSkills(record)]);
        for (const [name, path] of history) if (path === abs) mine.add(name);
        // In old manifests a pending folder omitted by every healthy pack
        // may also disappear when the new pin is accepted. Report it only.
        for (const name of record?.pending ?? []) {
          if (!history.has(name) && !candidates.some((c) => c.pack.skills.some((sk) => sk.name === name))) mine.add(name);
        }
        const changed = files.filter((f) => sha(f.content) !== packs.files[f.dest]).map((f) => f.dest);
        for (const rel of Object.keys(packs.files)) {
          if (rel.startsWith(".claude/skills/") && mine.has(rel.split("/")[2]) && !files.some((f) => f.dest === rel)) changed.push(rel);
        }
        packs.warnings.push(PACK_TEXT.mismatch(who, pack.hash, changed.map((c) => safe(c, 200))));
      });
      carry();
      continue;
    }
    // rule 17: a destination that is itself a link is never written through — that file stays as it is and is kept in the manifest
    const linked = files.filter((f) => isLink(join(root, ...f.dest.split("/"))));
    for (const f of linked) {
      packs.carried.add(f.dest);
      packs.warnings.push(PACK_TEXT.linked(who, safe(f.dest, 200)));
    }
    // Setup and upgrade decide later which destinations they can actually write.
    const writable = files.filter((f) => !linked.includes(f));
    out.push(...writable);
    candidates.push({ writable, prior, pack });
    installs.push(() => {
      const previous = confirmedSkills(prior?.[1]);
      const stillRecovering = [];
      if (prior && !files.some((f) => packs.written.has(f.dest) || packs.unchanged.has(f.dest))) {
        carry();
        return;
      }
      const skills = pack.skills.map((x) => x.name).filter((name) => {
        const prefix = `.claude/skills/${name}/`;
        const paths = files.filter((f) => f.dest.startsWith(prefix)).map((f) => f.dest);
        if (paths.some((rel) => packs.written.has(rel))) return true;
        // A skipped link or edit cannot finish recovery for this folder,
        // even if another skill in the same pack installed successfully.
        if (previous.includes(name) || history.get(name) === abs) {
          if (!paths.some((rel) => packs.unchanged.has(rel)) && keepSkill(name)
            && (prior?.[1]?.rebuilt || !ownsSkills(prior?.[1]))) stillRecovering.push(name);
          return folders.has(name);
        }
        return false;
      });
      if (skills.length) {
        packs.record[pack.name] = { path: entry.path, version: pack.version, sha256: pack.hash, skills };
        if (stillRecovering.length) {
          packs.record[pack.name].rebuilt = true;
          packs.warnings.push(PACK_TEXT.rebuilt(who, stillRecovering.map((x) => safe(x, 200))));
        }
        for (const skill of skills) if (!stillRecovering.includes(skill)) packs.owners.set(skill, entry.path);
      } else if (prior && ownsSkills(prior[1])) carry();
      // A write to gamma settles only gamma. A legacy beta in the very
      // same pack still needs a candidate until its history is resolved.
      if (!ownsSkills(prior?.[1]) && pack.skills.some(({ name }) =>
        folders.has(name) && !skills.includes(name) && !packs.owners.has(name))) {
        deferred.push({ abs, entry, prior, pack, given, installing: true, partial: packs.record[pack.name] });
      } else if (!skills.length && prior && !ownsSkills(prior[1])) carry();
    });
  }
  // Reinstall a managed file once on a change of owner. An identical file
  // ordinarily skips the write, which cannot establish a successor's record.
  for (const { writable, prior } of candidates) {
    for (const f of writable) {
      const name = f.dest.split("/")[2];
      if (packs.files[f.dest] !== sha(f.content) || confirmedSkills(prior?.[1]).includes(name)) continue;
      const owner = history.get(name);
      if (owner ? configured.has(owner) : unavailable.some((r) => !ownsSkills(r))) continue;
      f.reinstall = true;
    }
  }
  packs.finish = () => {
    for (const install of installs) install();
    for (const carry of carries) carry();
    // Resolve failed and unchanged entries together, regardless of order.
    rebuildRecords(deferred);
    for (const warn of mismatches) warn();
  };
  return out;
}

/** `saf pack add` / `pack list` messages (data: the same words in the output and in the tests). */
const PACK_ADD_TEXT = {
  unknown: (name, shipped) => `✗ "${safe(name, 80)}" is not a pack SAF ships — shipped packs: ${shipped.length ? shipped.join(", ") : "none"}`,
  unreadable: (name, why) => `✗ the shipped pack "${name}" cannot be read: ${why}`,
  link: (rel) => `✗ ${rel} is a symbolic link — SAF never writes through a link; nothing was written`,
  outside: (rel) => `✗ ${rel} would leave the project — nothing was written`,
  notFolder: (rel) => `✗ ${rel} is not a folder — nothing was written`,
  differs: (rel, name) => `✗ ${rel} exists and differs from the shipped pack — nothing was written; to see the difference run: node tools/saf/bin/saf.mjs pack add ${name} --update`,
  nothingToUpdate: (rel, name) => `✗ ${rel} does not exist, so there is nothing to update — nothing was written; to add the pack run: node tools/saf/bin/saf.mjs pack add ${name}`,
  difference: (rel, n) => `Difference between ${rel} and the shipped pack (${n}):`,
  same: (rel) => `${rel} already equals the shipped pack.`,
  dry: (what, cmd) => `Nothing was written. To ${what}, run: ${cmd}`,
  stepCopy: (rel) => `copy this pack to ${rel}`,
  stepReplace: (rel) => `replace ${rel} with the shipped pack`,
  stepEntry: (file) => `add its entry to ${file}`,
  stepHash: (file) => `change the hash of its entry in ${file}`,
  nothingToDo: (rel) => `Nothing to do: ${rel} equals the shipped pack and its entry in ${CONFIG_FILE} is in place.`,
  configBad: (why) => `✗ ${CONFIG_FILE} ${why} — nothing was written`,
  copied: (rel, n) => `Copied the pack to ${rel} (${n} files).`,
  replaced: (rel, n) => `Replaced ${rel} with the shipped pack (${n} files).`,
  entryAdded: (entry) => `Added to ${CONFIG_FILE}, "skills.external": ${JSON.stringify(entry)}`,
  entryChanged: (entry) => `Changed in ${CONFIG_FILE}, "skills.external": ${JSON.stringify(entry)}`,
  unchanged: (rel) => `${rel} and its entry in ${CONFIG_FILE} are already in place — nothing changed.`,
  listConfig: `Note: ${CONFIG_FILE} cannot be read as a JSON object, so no pack is marked as added.`,
  later: "No skill was installed now: the next setup or upgrade installs the skills of this pack.",
  failed: (code) => `✗ the pack could not be written (${code ?? "error"}) — the old folder was put back and ${CONFIG_FILE} was not changed by this run; run the command again`,
};

function syncDirectory(dir) {
  if (process.platform === "win32") return;
  const fd = openSync(dir, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function atomicWrite(file, text) {
  if (isLink(file)) throw new Error(`Refusing symbolic link: ${file}`);
  const mode = existsSync(file) ? statSync(file).mode & 0o777 : undefined;
  const tmp = `${file}.${randomBytes(12).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", mode);
  try {
    try {
      if (mode !== undefined) fchmodSync(fd, mode);
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(tmp, file);
    syncDirectory(dirname(file));
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

const configDigest = (file) => existsSync(file) ? sha(readFileSync(file)) : null;

// A rename cannot commit two paths. The durable config selects which generation to keep.
// Never recursively delete an interrupted run's directory, which may now contain user files.
function recoverSwap(work, dest, file) {
  const old = join(work, "old");
  const stage = join(work, "new");
  const marker = join(work, "pending.json");
  if ([work, old, stage, marker, dest, file].some(isLink)) throw new Error("linked recovery path");
  const record = readJson(marker, null);
  if (!record || record.name !== basename(dest) || typeof record.existed !== "boolean") throw new Error("invalid recovery record");
  const current = configDigest(file);
  const installed = existsSync(dest) && !existsSync(stage);
  if (current === record.after && installed && readPack(dest).hash === record.hash) {
    syncDirectory(dirname(file));
  } else {
    if (current !== record.before) throw new Error("configuration changed");
    if (installed && (!record.existed || existsSync(old))) {
      if (readPack(dest).hash !== record.hash) throw new Error("pack edited during recovery");
      renameSync(dest, stage);
    }
    if (existsSync(old)) {
      if (existsSync(dest) || !record.existed) throw new Error("destination occupied");
      renameSync(old, dest);
    }
    if (existsSync(dest) !== record.existed) throw new Error("missing backup");
  }
  syncDirectory(dirname(dest));
  syncDirectory(work);
  renameSync(marker, join(work, "recovered.json"));
  syncDirectory(work);
}

/**
 * `saf pack add <name> [--yes] [--update]` (skill-packs rules 19 and 21). Prints what `pack show` prints, then — only with `yes` — copies the
 * shipped pack to `packs/<name>/` and adds (or, with `update`, changes) its `skills.external` entry. Nothing is fetched or run. A folder that
 * exists and differs is never replaced without `update`; a link anywhere on the way is refused; the config is checked before anything is written.
 * @returns {{ code: 0|1, out: string[], err: string[] }}
 */
export function packAdd(root, name, { yes = false, update = false, preview } = {}, { dir = PACKS_DIR, shipped = PACKS_SHIPPED } = {}) {
  const out = [];
  const err = [];
  const done = (code) => ({ code, out, err });
  const known = shippedName(name, shipped);
  if (!known) {
    err.push(PACK_ADD_TEXT.unknown(name, shipped));
    return done(1);
  }
  const src = join(dir, known);
  const pack = readPack(src);
  const theirs = pack.ok ? folderFiles(src) : null;
  if (!pack.ok || theirs.problems.length) {
    err.push(PACK_ADD_TEXT.unreadable(known, safe([...pack.problems, ...(theirs?.problems ?? [])].join("; "), 300)));
    return done(1);
  }
  const rel = `${PACK_ADD_FOLDER}/${known}`;
  // The CLI prints these lines before any write. Library callers still receive them in out.
  const show = (lines) => preview ? preview(lines) : out.push(...lines);
  show(packShowLines(pack, rel));
  const parent = join(root, PACK_ADD_FOLDER);
  const dest = join(parent, known);
  if (isLink(parent)) err.push(PACK_ADD_TEXT.link(PACK_ADD_FOLDER));
  else if (existsSync(parent) && !statSync(parent).isDirectory()) err.push(PACK_ADD_TEXT.notFolder(PACK_ADD_FOLDER));
  else if (isLink(dest)) err.push(PACK_ADD_TEXT.link(rel));
  else if (!staysInside(dest, realOf(root))) err.push(PACK_ADD_TEXT.outside(rel));
  else if (existsSync(dest) && !statSync(dest).isDirectory()) err.push(PACK_ADD_TEXT.notFolder(rel));
  if (err.length) return done(1);
  const file = join(root, CONFIG_FILE);
  if (existsSync(parent) && statSync(parent).isDirectory()) {
    for (const item of readdirSync(parent, { withFileTypes: true })) {
      const prefix = `.${known}.saf-`;
      if (!item.isDirectory() || !item.name.startsWith(prefix) || !/^[a-f0-9]{24}$/.test(item.name.slice(prefix.length))) continue;
      const work = join(parent, item.name);
      if (!existsSync(join(work, "pending.json"))) continue;
      if (!yes) return { code: 1, out, err: [`Pending recovery in ${safe(work, 1024)}. Retry with --yes.`] };
      try {
        recoverSwap(work, dest, file);
        out.push(`Recovered interrupted pack operation. Preserved files in ${safe(work, 1024)}`);
      } catch (e) {
        return { code: 1, out, err: [`Recovery stopped at ${safe(work, 1024)}: ${safe(e.message)}`] };
      }
    }
  }
  const exists = existsSync(dest);
  const local = exists ? folderFiles(dest) : null;
  if (local?.problems.length) {
    err.push(`✗ Cannot safely replace ${rel}: ${local.problems.join("; ")}`);
    return done(1);
  }
  const diff = local ? packDifference(theirs, local, rel) : [];
  if (exists && diff.length && !update) {
    err.push(PACK_ADD_TEXT.differs(rel, known));
    return done(1);
  }
  if (update && !exists) {
    err.push(PACK_ADD_TEXT.nothingToUpdate(rel, known));
    return done(1);
  }
  if (update) show(["", ...(diff.length ? [PACK_ADD_TEXT.difference(rel, diff.length), ...diff] : [PACK_ADD_TEXT.same(rel)])]);
  // the config first: a config SAF cannot read or that the new entry would make invalid stops everything before a file is written
  let raw = {};
  if (isLink(file)) err.push(PACK_ADD_TEXT.configBad("is a symbolic link"));
  else if (existsSync(file)) {
    raw = readJson(file, null);
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) err.push(PACK_ADD_TEXT.configBad("cannot be read as a JSON object"));
  }
  if (err.length) return done(1);
  const next = JSON.parse(JSON.stringify(raw));
  next.skills ??= {};
  if (!isObject(next.skills) || (next.skills.external !== undefined && !Array.isArray(next.skills.external))) {
    err.push(PACK_ADD_TEXT.configBad(`has "skills" or "skills.external" in a shape SAF cannot add to`));
    return done(1);
  }
  next.skills.external ??= [];
  const entry = { path: rel, sha256: pack.hash };
  const at = next.skills.external.findIndex((e) => isObject(e) && typeof e.path === "string" && resolve(root, e.path) === dest);
  const had = at >= 0;
  const changed = !had || next.skills.external[at].sha256 !== entry.sha256;
  if (!had) next.skills.external.push(entry);
  else if (changed) next.skills.external[at] = { ...next.skills.external[at], sha256: entry.sha256 };
  const errors = validateConfig(next);
  if (errors.length) {
    err.push(PACK_ADD_TEXT.configBad("would be invalid. Run node tools/saf/bin/saf.mjs config --check to inspect the project settings"));
    return done(1);
  }
  const copy = !exists || diff.length > 0;
  if (!yes) {
    // what --yes would really do: copy or replace the folder, add or change the entry, or nothing
    const steps = [...(copy ? [exists ? PACK_ADD_TEXT.stepReplace(rel) : PACK_ADD_TEXT.stepCopy(rel)] : []), ...(changed ? [had ? PACK_ADD_TEXT.stepHash(CONFIG_FILE) : PACK_ADD_TEXT.stepEntry(CONFIG_FILE)] : [])];
    const command = `node tools/saf/bin/saf.mjs pack add ${known}${update ? " --update" : ""} --yes`;
    out.push("", ...(steps.length ? [PACK_ADD_TEXT.dry(steps.join(" and "), command)] : [PACK_ADD_TEXT.nothingToDo(rel), command]));
    return done(0);
  }
  let work; // a folder of ours, unique and new: the staged copy and the old folder moved aside live in it
  const text = `${JSON.stringify(next, null, 2)}\n`;
  let pending = false;
  try {
    if (copy) {
      mkdirSync(parent, { recursive: true });
      syncDirectory(root);
      const scratch = join(parent, `.${known}.saf-${randomBytes(12).toString("hex")}`);
      mkdirSync(scratch, { mode: 0o700 });
      work = scratch;
      syncDirectory(parent);
      const stage = join(work, "new");
      for (const [name, buf] of theirs.files) {
        const to = join(stage, ...name.split("/"));
        mkdirSync(dirname(to), { recursive: true });
        atomicWrite(to, buf);
        for (let d = dirname(to); d !== stage; d = dirname(d)) syncDirectory(dirname(d));
      }
      if (readPack(stage).hash !== pack.hash) throw Object.assign(new Error("staged copy differs"), { code: "EHASH" });
      const before = configDigest(file);
      atomicWrite(join(work, "pending.json"), JSON.stringify({
        name: known, existed: exists, before, after: changed ? sha(text) : before, hash: pack.hash,
      }));
      pending = true;
      if (exists) {
        renameSync(dest, join(work, "old"));
        syncDirectory(work);
        syncDirectory(parent);
      }
      renameSync(stage, dest);
      syncDirectory(parent);
      syncDirectory(work);
    }
    if (changed) atomicWrite(file, text);
  } catch (e) {
    if (pending) {
      try { recoverSwap(work, dest, file); }
      catch (failure) {
        err.push(`Recovery stopped. Keep ${safe(work, 1024)}: ${safe(failure.message)}`);
        return done(1);
      }
    }
    if (work) rmSync(work, { recursive: true, force: true });
    err.push(exists && pending && existsSync(dest) && readPack(dest).hash !== pack.hash
      ? PACK_ADD_TEXT.failed(e.code) : `Pack write failed (${safe(e.code ?? e.message)}). Check ${rel} and ${CONFIG_FILE}.`);
    return done(1);
  }
  if (work) {
    try {
      renameSync(join(work, "pending.json"), join(work, "committed.json"));
      syncDirectory(work);
      rmSync(work, { recursive: true, force: true });
    } catch (e) {
      err.push(`Pack and config committed. Could not clean up ${safe(work, 1024)}: ${safe(e.message)}`);
    }
  }
  out.push("");
  if (copy) out.push((exists ? PACK_ADD_TEXT.replaced : PACK_ADD_TEXT.copied)(rel, theirs.files.size));
  if (changed) out.push((had ? PACK_ADD_TEXT.entryChanged : PACK_ADD_TEXT.entryAdded)(had ? next.skills.external[at] : entry));
  if (!copy && !changed) out.push(PACK_ADD_TEXT.unchanged(rel));
  else out.push(PACK_ADD_TEXT.later);
  return done(0);
}

/** `saf pack list` (rule 20): every shipped pack with its description and whether this project has an entry for its folder. */
export function packList(root, { dir = PACKS_DIR, shipped = PACKS_SHIPPED } = {}) {
  const file = join(root, CONFIG_FILE);
  const raw = existsSync(file) ? readJson(file, null) : {};
  const unreadable = !isObject(raw);
  const entries = Array.isArray(raw?.skills?.external) ? raw.skills.external : [];
  const added = entries.filter((e) => isObject(e) && typeof e.path === "string").map((e) => resolve(root, e.path));
  const lines = packListLines(shipped, { dir, copyOf: (name) => join(root, PACK_ADD_FOLDER, name), added });
  return unreadable ? [...lines, "", PACK_ADD_TEXT.listConfig] : lines;
}

/** The pack bookkeeping of one run: what the manifest recorded before (`packs`, `files`), and what the run adds. */
const packState = (manifest) => ({
  before: isObject(manifest.packs) ? manifest.packs : {},
  unknownRecord: !isObject(manifest.packs),
  files: { ...manifest.files },
  owners: new Map(Object.entries(isObject(manifest.skillOwners) ? manifest.skillOwners : {})
    .filter(([, path]) => typeof path === "string" && path.length > 0)),
  written: new Set(),
  unchanged: new Set(),
  record: {},
  carried: new Set(),
  warnings: [],
});

/** Keep only last-installed paths for retained folders. Recovery guesses
 * (including pending lists) never become independent proof of a write. */
function savePacks(manifest, packs) {
  const records = Object.values(packs.record);
  if (records.length) manifest.packs = packs.record;
  else delete manifest.packs;
  const retained = new Set(records.flatMap((r) => [...r.skills, ...(r.pending ?? [])]));
  const owners = [...packs.owners].filter(([name]) => retained.has(name));
  if (owners.length) manifest.skillOwners = Object.fromEntries(owners);
  else delete manifest.skillOwners;
}

/** The reasons shown next to each action (data, so the dry run and the report say the same words). */
const REASONS = {
  create: "missing",
  same: "already what SAF would write",
  update: "SAF wrote it, nobody edited it — new content",
  "replace-edited": `edited, or not written by SAF — moved to ${ARCHIVE}/ and replaced`,
  "keep-edited": "edited living file — kept, the new settings do not reach it",
  "keep-asked": "kept as you asked (--keep) — the new settings do not reach it",
  remove: "no longer shipped, unedited — removed",
  "keep-unplanned": "no longer shipped, but edited in this project — kept",
  adopt: "existing file SAF did not write — moved aside first",
};
/** Said once when a first run leaves docs/plan alone because it already holds a plan (spec rule 37): with adopt on, and with adopt off. */
const PLAN_KEPT = {
  adopt: "docs/plan/ already holds a plan (milestones found) — adopt leaves it where it is; agent folders are still adopted",
  plain: "docs/plan/ already holds a plan (milestones found) — setup leaves its milestone and card files where they are",
};
const PLAN_KEPT_TEXTS = Object.values(PLAN_KEPT);

/** Why a `docs/plan` file cannot be read (spec rule 37): the words for the error codes a file read gives; any other code is named as it is. */
const READ_FAILS = { EACCES: "permission denied", EPERM: "permission denied", EISDIR: "it is a folder", ENOENT: "it is gone", EMFILE: "too many files open" };
const readFailure = (rel, e) => new ConfigError(`${rel} cannot be read (${READ_FAILS[e?.code] ?? e?.code ?? "unreadable"}) — nothing was changed; fix the file or its permissions, then run setup again`);

/** Text from another tool (a script command, a file name) as one printable line: control characters become spaces. */
export const plain = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

/**
 * Evidence in SAF's shape (the plan's loader reads it): a JSON object named by its own `id` that is a milestone's
 * (`kind: "milestone"`) or a card's (a text `status`). A file that cannot be read stops setup (it is not judged foreign).
 */
function safEvidence(abs, rel) {
  let text;
  try {
    text = readFileSync(abs, "utf8");
  } catch (e) {
    throw readFailure(rel, e);
  }
  try {
    const data = JSON.parse(text);
    if (rel.endsWith(".watch.json")) return data?.milestone === basename(abs, ".watch.json") && data.gates !== null && typeof data.gates === "object"; // time-gates rule 2: the watch results of a milestone are SAF's own file
    if (data === null || typeof data !== "object" || Array.isArray(data) || data.id !== basename(abs, ".json")) return false;
    return data.kind === "milestone" || typeof data.status === "string";
  } catch {
    return false;
  }
}

/** Where a file would be archived: the first free name, counting the moves already planned in this plan. */
function archiveDest(root, rel, taken) {
  let dest = `${ARCHIVE}/${rel}`;
  for (let n = 1; existsSync(join(root, dest)) || taken.has(dest); n++) dest = `${ARCHIVE}/${rel}.${n}`;
  taken.add(dest);
  return dest;
}

function moveAside(root, rel, to) {
  keepOut(rel);
  keepOut(to);
  mkdirSync(dirname(join(root, to)), { recursive: true });
  renameSync(join(root, rel), join(root, to));
}

/**
 * Files SAF wrote earlier under OWNED_DIRS that are no longer planned (a dropped command, role, rule or skill pack):
 * `remove` when nobody edited them since, `keep-unplanned` when edited, `forget` when the file is already gone (only the
 * manifest entry goes). Files SAF never wrote are never touched. Computes only.
 */
function planRetire(root, files, plannedDests) {
  const out = [];
  for (const [rel, hash] of Object.entries(files)) {
    if (plannedDests.has(rel) || isExtensionPath(rel) || !OWNED_DIRS.some((d) => rel.startsWith(d))) continue;
    const abs = join(root, rel);
    const action = !existsSync(abs) ? "forget" : sha(readText(abs)) !== hash ? "keep-unplanned" : "remove";
    out.push({ path: rel, action, reason: REASONS[action] ?? "recorded, but the file is gone" });
  }
  return out;
}

/** Performs a `planRetire` result: removes the files, drops their entries from `files`, reports kept ones. */
function applyRetire(root, entries, files, report) {
  for (const e of entries) {
    if (e.action === "keep-unplanned") {
      report.kept.push(e.path);
      report.warnings.push(keptWarning(e));
      continue;
    }
    delete files[e.path];
    if (e.action !== "remove") continue;
    keepOut(e.path);
    const abs = join(root, e.path);
    rmSync(abs);
    report.removed.push(e.path);
    const dir = dirname(abs);
    if (existsSync(dir) && readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
  }
}

/** The one warning a kept no-longer-shipped file gets (`report.kept` holds the plain path). */
const keptWarning = (e) => `${e.path}: ${REASONS["keep-unplanned"]}`;

/** Does this list of hook groups (one event of `settings.hooks`) already run `command`? A group whose `hooks` is not a list is skipped, with one warning in `report`. */
function hasHook(groups, command, where, report) {
  let odd = false;
  const found = groups.some((g) => {
    if (!Array.isArray(g?.hooks)) {
      odd = true;
      return false;
    }
    return g.hooks.some((h) => h?.command === command);
  });
  const warning = `${where} has an entry whose hooks is not a list — skipped`;
  if (odd && !report.warnings.includes(warning)) report.warnings.push(warning); // one warning for the event, however many hooks it gets
  return found;
}

/** The hooks setup and upgrade add to `.claude/settings.json`: event → the entries of that event, each with its command, the tool `matcher` of a tool hook (spec parallel-sessions rule 10, extension-points rule 10) and its time limit in seconds. */
export const HOOKS = {
  SessionStart: [{ command: 'cd "$CLAUDE_PROJECT_DIR" && node tools/saf/bin/saf.mjs hook session-start', timeout: 30 }],
  Stop: [{ command: 'cd "$CLAUDE_PROJECT_DIR" && node tools/saf/bin/saf.mjs hook check-stop', timeout: 30 }],
  PreToolUse: [
    { command: 'cd "$CLAUDE_PROJECT_DIR" && node tools/saf/bin/saf.mjs hook pre-bash', matcher: "Bash", timeout: 10 },
    { command: 'cd "$CLAUDE_PROJECT_DIR" && node tools/saf/bin/saf.mjs hook pre-edit', matcher: "Edit|Write|MultiEdit|NotebookEdit", timeout: 10 },
  ],
};
const SETTINGS = ".claude/settings.json";
const SETTINGS_LOCAL = ".claude/settings.local.json";

/** Unreadable: not valid JSON (`undefined` here) or valid JSON whose root is not an object. */
const unreadable = (json) => json === undefined || json === null || typeof json !== "object" || Array.isArray(json);
const NOT_READ = Symbol("not-read");
/** Why a settings file is unreadable, by reason: `warn` follows the file name in a warning, `line` is the dry-run line's reason. */
const UNREADABLE = {
  json: { warn: "is not valid JSON", line: "not valid JSON" },
  root: { warn: "is not a JSON object", line: "root is not a JSON object" },
};
/** An `env` value setup can merge: a plain JSON object. */
const mergeable = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** `.claude/settings.json` merge as data: hooks to add, the env block that moves, the new texts. Computes only. */
function planSettings(root, taken, report) {
  const file = join(root, SETTINGS);
  const read = readJson(file, existsSync(file) ? NOT_READ : {});
  const cur = read === NOT_READ ? undefined : read;
  let archivedTo = null;
  let archivedWhy = null;
  if (existsSync(file) && unreadable(cur)) {
    archivedTo = archiveDest(root, SETTINGS, taken);
    const why = UNREADABLE[cur === undefined ? "json" : "root"];
    archivedWhy = why.line;
    report.warnings.push(`${SETTINGS} ${why.warn} — archived to ${archivedTo} and replaced`);
  }
  const s = unreadable(cur) ? {} : cur;
  let localText = null;
  let localArchivedTo = null;
  let localArchivedWhy = null;
  if (Object.hasOwn(s, "env") && !mergeable(s.env)) {
    archivedTo ??= archiveDest(root, SETTINGS, taken);
    archivedWhy = "env is not a JSON object";
    delete s.env;
    report.warnings.push(`${SETTINGS} env is not a JSON object — archived to ${archivedTo}; nothing was moved to ${SETTINGS_LOCAL}`);
  } else if (Object.hasOwn(s, "env")) {
    const localFile = join(root, SETTINGS_LOCAL);
    let local = readJson(localFile, existsSync(localFile) ? NOT_READ : {});
    if (local === NOT_READ || unreadable(local)) {
      localArchivedTo = archiveDest(root, SETTINGS_LOCAL, taken);
      const why = UNREADABLE[local === NOT_READ ? "json" : "root"];
      localArchivedWhy = why.line;
      report.warnings.push(`${SETTINGS_LOCAL} ${why.warn} — archived to ${localArchivedTo} and replaced by the moved env block`);
      local = {};
    } else if (Object.hasOwn(local, "env") && !mergeable(local.env)) {
      localArchivedTo = archiveDest(root, SETTINGS_LOCAL, taken);
      localArchivedWhy = "env is not a JSON object";
      report.warnings.push(`${SETTINGS_LOCAL} env is not a JSON object — archived to ${localArchivedTo}; its other keys stay, env is now the block moved from ${SETTINGS}`);
      delete local.env;
    }
    const mine = local.env ?? {};
    const clash = Object.keys(s.env).filter((k) => Object.hasOwn(mine, k) && JSON.stringify(mine[k]) !== JSON.stringify(s.env[k])).length;
    if (clash) {
      archivedTo ??= archiveDest(root, SETTINGS, taken);
      archivedWhy = "env values differ from .claude/settings.local.json";
      report.warnings.push(`${clash} env key(s) set in both files with different values — kept the values of ${SETTINGS_LOCAL}; the values of ${SETTINGS} are in ${archivedTo}`);
    }
    local.env = { ...s.env, ...mine };
    localText = `${JSON.stringify(local, null, 2)}\n`;
    delete s.env;
    report.warnings.push(`moved the env block of ${SETTINGS} into ${SETTINGS_LOCAL} (not tracked) — values were not printed`);
  }
  const hooks = [];
  if (s.hooks !== undefined && !isObject(s.hooks)) report.warnings.push(`${SETTINGS} hooks is not an object — no hook was added`);
  else s.hooks ??= {};
  for (const [event, entries] of isObject(s.hooks) ? Object.entries(HOOKS) : []) {
    const groups = (s.hooks[event] ??= []);
    if (!Array.isArray(groups)) {
      report.warnings.push(`${SETTINGS} hooks.${event} is not a list — the hook was not added`);
      continue;
    }
    for (const { command, matcher, timeout } of entries) {
      if (hasHook(groups, command, `${SETTINGS} hooks.${event}`, report)) continue;
      groups.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command, timeout }] });
      if (!hooks.includes(event)) hooks.push(event);
    }
  }
  const text = `${JSON.stringify(s, null, 2)}\n`;
  const action = archivedTo ? "update" : actionFor(file, text);
  report.written.push(`${SETTINGS} (merged)`);
  return { action, hooks, envMoved: localText !== null, text, localText, archivedTo, archivedWhy, localArchivedTo, localArchivedWhy };
}

/** create / same / update for a whole-file write, compared as LF text. */
function actionFor(abs, text) {
  if (!existsSync(abs)) return "create";
  return readText(abs) === text.replace(/\r\n/g, "\n") ? "same" : "update";
}

export const GITIGNORE_LINES = [".claude/settings.local.json", `${ARCHIVE}/${SETTINGS_LOCAL}*`, `${ARCHIVE}/${SETTINGS}*`, ".saf-lane.json", LOCAL_CONFIG_FILE, ".saf/memory/", `${FRICTION_FILE}.lock`, `${BACKLOG_FILE}.lock`, `${ORDERS_FILE}.lock`, `${IDEAS_FILE}.lock`, `${LOG_FILES.live}.lock`, `${LOG_FILES.decision}.lock`, ".env", ".env.local", ".env.*.local"];

/** The `.gitignore` merge as data: the lines to add and the new text (`text: null` when nothing is missing). */
function planGitignore(root, config) {
  const file = join(root, ".gitignore");
  const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
  const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const want = [...GITIGNORE_LINES, `${config.workflow.worktreeDir.replace(/\/$/, "")}/`, ...config.policies.secrets.envFiles];
  const add = [...new Set(want)].filter((l) => !have.has(l));
  if (!add.length) return { add, text: null };
  return { add, text: `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}${cur ? "\n" : ""}# SAF\n${add.join("\n")}\n` };
}

export function mergeGitignore(root, config, report) {
  const { text } = planGitignore(root, config);
  if (text === null) return;
  writeFileSync(join(root, ".gitignore"), text);
  report?.written.push(".gitignore (merged)");
}

/** The package.json scripts SAF wants for a resolved config — the one list setup and upgrade share. */
export function engineScripts(config) {
  const want = { saf: "node tools/saf/bin/saf.mjs" };
  for (const [script, sub] of Object.entries(ENGINE_SCRIPTS)) {
    if (script === "measure" && !config.workflow.measure.enabled) continue;
    want[script] = `node tools/saf/bin/saf.mjs ${sub}`;
  }
  return want;
}

/** What is wrong with a package.json the scripts merge cannot use, by `mergeScriptsText` reason (setup and upgrade print these words). */
export const PACKAGE_INVALID = {
  json: "package.json is not valid JSON",
  root: "package.json is not a JSON object",
  scripts: "package.json: `scripts` is not a JSON object",
};

/**
 * The one package.json script merge — setup and `saf upgrade` both call it. Adds the scripts in `want` that are missing,
 * never changes an existing one, and returns the new text only when something was added (`text: null` otherwise, so the
 * caller leaves the file byte-identical). Keeps the byte-order mark, indentation, line endings and trailing newline.
 * @returns {{text:string|null, added:string[], kept:string[], replaced?:string[], scripts:object|null, invalid:boolean, reason?:"json"|"root"|"scripts"}} `reason` only when invalid: the key of PACKAGE_INVALID
 */
export function mergeScriptsText(text, want, replace = []) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = text.slice(bom.length);
  let pkg;
  try {
    pkg = JSON.parse(body);
  } catch {
    return { text: null, added: [], kept: [], scripts: null, invalid: true, reason: "json" };
  }
  const invalid = (reason) => ({ text: null, added: [], kept: [], scripts: null, invalid: true, reason });
  if (!isObject(pkg)) return invalid("root");
  if (pkg.scripts === undefined) pkg.scripts = {};
  else if (!isObject(pkg.scripts)) return invalid("scripts");
  const added = [];
  const kept = [];
  const replaced = [];
  for (const [name, value] of Object.entries(want)) {
    if (pkg.scripts[name] === undefined) {
      pkg.scripts[name] = value;
      added.push(name);
    } else if (pkg.scripts[name] !== value) {
      if (replace.includes(name)) {
        pkg.scripts[name] = value; // adopt-rules.md rule 9: only a script the caller named, only with the explicit flag
        replaced.push(name);
      } else kept.push(name);
    }
  }
  if (!added.length && !replaced.length) return { text: null, added, kept, replaced, scripts: pkg.scripts, invalid: false };
  const indent = body.match(/^([ \t]+)\S/m)?.[1]; // no indented line: a minified file stays minified
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const tail = /\r?\n$/.test(body) ? eol : "";
  return { text: `${bom}${JSON.stringify(pkg, null, indent).replace(/\n/g, eol)}${tail}`, added, kept, replaced, scripts: pkg.scripts, invalid: false };
}

/** Setup's package.json step as data: create the file when missing, otherwise write only when a script is added. */
function planPackageJson(root, config, report, repoint = false) {
  const none = { state: "none", added: [], kept: [], foreign: [], replaced: [], text: null, scripts: null };
  if (config.stack.packageManager === "none") return none;
  const file = join(root, "package.json");
  const name = config.project.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  const exists = existsSync(file);
  const text = exists ? readFileSync(file, "utf8") : `${JSON.stringify({ name, private: true }, null, 2)}\n`;
  const want = engineScripts(config);
  let res = mergeScriptsText(text, want);
  if (res.invalid) {
    report.warnings.push(`${PACKAGE_INVALID[res.reason]} — scripts were not added (see docs/plan/README.md for the commands)`);
    return { ...none, state: "invalid" };
  }
  // adopt-rules.md rules 8–9: an engine script name whose command does not run SAF's engine belongs to another tool
  const foreign = res.kept.filter((k) => k in ENGINE_SCRIPTS && !String(res.scripts[k]).includes(ENGINE_BIN)).map((name) => ({ name, command: String(res.scripts[name]) }));
  if (repoint && foreign.length) res = mergeScriptsText(text, want, foreign.map((f) => f.name));
  for (const k of res.kept) report.warnings.push(`package.json already has a different "${k}" script — kept yours; SAF docs assume "${want[k]}"`);
  if (res.text !== null) report.written.push("package.json (scripts merged)");
  return { state: !exists ? "create" : res.text !== null ? "update" : "same", added: res.added, kept: res.kept, foreign: foreign.filter((f) => !res.replaced.includes(f.name)), replaced: foreign.filter((f) => res.replaced.includes(f.name)), text: res.text, scripts: res.scripts };
}

/**
 * The status files as they will be once the plan is applied. loadPlan reads through an overlay — the files under
 * `docs/plan/` on disk (minus the ones adopt moves aside) with the planned writes laid over them — so nothing is
 * written, not even to a scratch folder.
 */
function planStatus(root, config, writes, moved) {
  const files = new Map(); // rel → planned text, or null = read it from disk
  for (const abs of walk(join(root, "docs/plan"))) {
    const rel = relative(root, abs).split("\\").join("/");
    if (!moved.has(rel) && lstatSync(abs).isFile()) files.set(rel, null); // loadPlan ignores links, so the overlay does too
  }
  for (const [rel, content] of writes) if (rel.startsWith("docs/plan/")) files.set(rel, String(content));
  const io = {
    has: (rel) => files.has(rel),
    read: (rel) => {
      const planned = files.get(rel);
      if (planned !== null && planned !== undefined) return planned;
      try {
        return readFileSync(join(root, rel), "utf8");
      } catch (e) {
        throw readFailure(rel, e);
      }
    },
    list: (dir) => {
      const seen = new Map();
      for (const rel of files.keys()) {
        if (!rel.startsWith(`${dir}/`)) continue;
        const [name, ...rest] = rel.slice(dir.length + 1).split("/");
        seen.set(name, rest.length > 0);
      }
      return [...seen].map(([name, isDirectory]) => ({ name, isDirectory }));
    },
  };
  return loadPlan(root, config, io);
}

/** A path as `--keep` may give it: forward slashes, no "./" or "a/../", relative to the project root. */
export function keepPath(root, p) {
  const raw = String(p).trim();
  const rel = isAbsolute(raw) ? relative(root, raw) : raw;
  return posix.normalize(rel.split("\\").join("/"));
}

/**
 * Matches the `--keep` paths with the planned rendered files (exact, else the one file that differs only in letter case) and
 * returns the set of planned paths to keep. A path that is not planned, or whose file is missing, is an error naming it.
 */
function resolveKeep(root, keepAsked, files) {
  const planned = files.map((f) => f.dest);
  const found = new Set();
  const bad = [];
  for (const [norm, typed] of keepAsked) {
    const hits = planned.includes(norm) ? [norm] : planned.filter((d) => d.toLowerCase() === norm.toLowerCase());
    if (hits.length !== 1) bad.push(`--keep ${typed}: not a file setup plans to write`);
    else if (!existsSync(join(root, hits[0]))) bad.push(`--keep ${typed}: ${hits[0]} does not exist yet, so there is nothing to keep`);
    else found.add(hits[0]);
  }
  if (bad.length) throw Object.assign(new Error(bad.join("\n")), { code: "SETUP_KEEP" });
  return found;
}

/** The project's rules from before SAF (docs/specs/adopt-rules.md): where an old CLAUDE.md goes, the first free `docs/project-rules[.<n>].md`. */
const RULES_FILE = "docs/project-rules";
const rulesName = (n) => `${RULES_FILE}${n ? `.${n}` : ""}.md`;
const RULES_FILES = ["CLAUDE.md", "docs/DECISIONS.md"];

/** An existing regular file at `rel` that SAF did not write; a link or a file that cannot be read stops setup before anything is written. */
function projectFile(root, rel) {
  const abs = join(root, rel);
  let st;
  try {
    st = lstatSync(abs);
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw readFailure(rel, e);
  }
  if (!st.isFile()) throw new ConfigError(`${rel} is a link or not a regular file — nothing was changed; replace it with the file itself, then run setup again`);
  try {
    return readFileSync(abs, "utf8");
  } catch (e) {
    throw readFailure(rel, e);
  }
}

/** Adds one row to the last row of the decision table of rendered text (same date and status cells, next id). */
function addDecisionRow(text, decision) {
  const rows = [...text.matchAll(/^\| D-(\d+) \|.*$/gm)];
  const last = rows.at(-1);
  if (!last) return text;
  const cells = last[0].split(" | ");
  const id = `D-${String(Number(last[1]) + 1).padStart(3, "0")}`;
  const row = `| ${id} | ${cells[1]} | ${decision} | ${cells.at(-1)}`;
  return text.slice(0, last.index + last[0].length) + "\n" + row + text.slice(last.index + last[0].length);
}

/** The kept docs/DECISIONS.md: its bytes, then SAF's rows under their own heading with ids continuing after the highest one. */
function appendSetupRows(old, rendered, heading) {
  const lines = rendered.split("\n");
  const first = lines.findIndex((l) => /^\| D-\d+ \|/.test(l));
  if (first < 2) return { text: old, continued: false };
  const head = lines.slice(first - 2, first);
  const rows = lines.slice(first).filter((l) => /^\| D-\d+ \|/.test(l));
  const ids = [...old.matchAll(/^\|\s*D-(\d+)\s*\|/gm)].map((m) => Number(m[1]));
  const max = ids.length ? Math.max(...ids) : 0;
  const renumbered = rows.map((r, i) => r.replace(/^\| D-\d+ \|/, `| D-${String(max + i + 1).padStart(3, "0")} |`));
  const gap = old.endsWith("\n\n") ? "" : old.endsWith("\n") ? "\n" : "\n\n";
  return { text: `${old}${gap}## ${heading}\n\n${[...head, ...renumbered].join("\n")}\n`, continued: ids.length > 0 };
}

/**
 * Computes everything a setup run would do and writes nothing (no file, folder, manifest or `.saf/`).
 * Returns the per-file `actions` (create · same · update · replace-edited · keep-edited · remove · keep-unplanned, each with
 * a reason), the `merges` as data, the `report` the real run returns, and the resolved `config`. `applySetup` performs it.
 * @param {string} root project folder
 * @param {object} answers partial or full config
 * @param {{now?:Date, adopt?:boolean, keep?:string[], repointScripts?:boolean}} opts `repointScripts`: replace the engine-named scripts that run another tool (adopt-rules.md rule 9) · `keep`: paths to keep as they are (a planned rendered file, not written, manifest entry unchanged)
 */
export function planSetup(root, answers, opts = {}) {
  const errors = validateConfig(answers);
  if (errors.length) throw new Error(["setup answers are invalid:", ...errors.map((e) => `  ✗ ${e}`)].join("\n"));
  const detected = detectProject(root);
  const report = { written: [], archived: [], kept: [], removed: [], warnings: [] };
  const manifest = readManifest(root);
  if (!manifest) throw new ConfigError(`${MANIFEST_UNREADABLE} — nothing was changed; restore it from git (git checkout -- ${MANIFEST})`);
  const ownedUnchanged = (rel) => {
    const abs = join(root, rel);
    return manifest.files[rel] && existsSync(abs) && sha(readText(abs)) === manifest.files[rel];
  };
  // a project SAF already set up (manifest present) is a re-run: never archive in bulk, only replace files one by one
  const rerun = existsSync(join(root, MANIFEST));
  const adopt = !rerun && (opts.adopt ?? detected.adopt);
  const keepAsked = new Map((opts.keep ?? []).map((p) => [keepPath(root, p), p])); // normalised path → as the person typed it
  const keptLower = new Set([...keepAsked.keys()].map((k) => k.toLowerCase())); // a kept file is not moved aside by adopt
  const taken = new Set();
  const archiveLine = (rel, to) => `${rel} → ${to}`;

  // 1. adopt: pre-existing agent docs and plan files that SAF did not write move into the archive
  const adoptMoves = [];
  // rule 37: a first run (adopt on or off) leaves the milestone and card files of a plan that loadPlan reads where they are
  const planKept = !rerun && planStatus(root, resolveConfig(answers), new Map(), new Set()).milestones.length > 0;
  if (planKept) report.warnings.push(adopt ? PLAN_KEPT.adopt : PLAN_KEPT.plain);
  if (adopt) {
    for (const dir of [".claude/agents", ".claude/commands", ".claude/rules", ...(planKept ? [] : ["docs/plan"])]) {
      for (const abs of walk(join(root, dir))) {
        const rel = relative(root, abs).split("\\").join("/");
        if (manifest.files[rel] || keptLower.has(rel.toLowerCase())) continue;
        const to = archiveDest(root, rel, taken);
        adoptMoves.push({ path: rel, to, reason: REASONS.adopt });
        report.archived.push(archiveLine(rel, to));
      }
    }
  }
  if (adopt && planKept) {
    // adopt-rules.md rule 11: another tool's evidence is never converted — what is not in SAF's shape goes to its own archive folder
    const dir = join(root, "docs/plan/evidence");
    const real = existsSync(dir) && !lstatSync(dir).isSymbolicLink() && withinOrSame(realOf(dir), realOf(root)); // a linked folder may lead outside the project
    for (const e of real ? readdirSync(dir, { withFileTypes: true }) : []) {
      if (!e.isFile()) continue; // links and folders are never followed or moved
      const abs = join(dir, e.name);
      const rel = `docs/plan/evidence/${e.name}`;
      if (!rel.endsWith(".json") || manifest.files[rel] || keptLower.has(rel.toLowerCase()) || safEvidence(abs, rel)) continue;
      let to = `${EVIDENCE_ARCHIVE}/${basename(rel)}`;
      for (let n = 1; existsSync(join(root, to)) || taken.has(to); n++) to = `${EVIDENCE_ARCHIVE}/${basename(rel)}.${n}`;
      taken.add(to);
      adoptMoves.push({ path: rel, to, reason: textFor(resolveConfig(answers).people.docLanguage).adoptRules.evidenceMoved });
      report.archived.push(plain(archiveLine(rel, to)));
    }
  }
  const moved = new Set(adoptMoves.map((a) => a.path));
  // adopt-rules.md rules 1–2: the project's own CLAUDE.md and docs/DECISIONS.md stay binding instead of going to the archive
  let rulesMove = null;
  let oldDecisions = null;
  if (adopt) {
    if (!manifest.files["CLAUDE.md"] && !keptLower.has("claude.md") && projectFile(root, "CLAUDE.md") !== null) {
      let n = 0;
      while (existsSync(join(root, rulesName(n)))) n++;
      rulesMove = { path: "CLAUDE.md", to: rulesName(n), reason: "" }; // the reason is set once the document language is known
    }
    if (!manifest.files["docs/DECISIONS.md"] && !keptLower.has("docs/decisions.md")) oldDecisions = projectFile(root, "docs/DECISIONS.md");
  }
  // the files the generated CLAUDE.md imports: the project's own (a first run with adopt, or a re-run), then the one just moved
  const projectRules = [];
  if (adopt || rerun) {
    for (let n = 0; existsSync(join(root, rulesName(n))) || rulesMove?.to === rulesName(n); n++) projectRules.push(rulesName(n));
  }

  // 2. config + package scripts first (templates need to know which scripts exist)
  // models.pairing not answered: a re-run keeps the value of the config on disk, a new setup (no manifest yet) gets NEW_SETUP_PAIRING
  const kept = readJson(join(root, CONFIG_FILE), null)?.models?.pairing;
  const pairing = answers.models?.pairing ?? (PAIRING_MODES.includes(kept) ? kept : rerun ? undefined : NEW_SETUP_PAIRING);
  let config = resolveConfig(pairing === undefined ? answers : { ...answers, models: { ...answers.models, pairing } });
  const gitignore = planGitignore(root, config);
  if (gitignore.text !== null) report.written.push(".gitignore (merged)");
  const packageJson = planPackageJson(root, config, report, opts.repointScripts === true);
  const scripts = packageJson.scripts;
  if (answers.workflow?.mergeChecks === undefined || answers.workflow?.mergeChecks === null) {
    config.workflow.mergeChecks = config.workflow.mergeChecks.filter((cmd) => {
      const name = scriptOf(cmd);
      return !name || !scripts || name in scripts;
    });
  }
  const stored = JSON.parse(JSON.stringify(config));
  stored.$schema = "tools/saf/schema/saf.config.schema.json";
  delete stored.workflow.sizesLegacy; // resolved-only: the size table applies unless the answers override it (docs/specs/card-sizes.md rule 2)
  for (const key of ["sizes", "testCaps"]) stored.workflow[key] = answers.workflow?.[key] ?? null;
  const ordered = { $schema: stored.$schema, ...stored };
  const configText = `${JSON.stringify(ordered, null, 2)}\n`;
  config = resolveConfig(ordered);
  report.written.push(CONFIG_FILE);

  // 3. rendered files: one action each
  const adoptText = textFor(config.people.docLanguage).adoptRules;
  if (rulesMove) rulesMove.reason = adoptText.rulesMoved;
  const data = { ...templateData(config, detected, { now: opts.now, scripts, version: SAF_VERSION() }), projectRules: projectRules.map((path) => ({ path })), projectRulesHeading: adoptText.heading };
  const packs = packState(manifest);
  const files = plannedFiles(config, data, detected, root, packs).filter((f) => !isExtensionPath(f.dest));
  if (projectRules.length) {
    for (const f of files) {
      if (f.dest === "docs/DECISIONS.md") f.content = projectRules.reduce((t, p) => addDecisionRow(t, adoptText.rulesRowDecision(p)), f.content);
      if (f.dest === "docs/INDEX.md") f.content = f.content.replace(/^.*\]\(\.\.\/CLAUDE\.md\) \|[ \t]*$/m, (line) => [line, ...projectRules.map((p) => adoptText.indexRow(p))].join("\n"));
    }
  }
  for (const f of files) if (f.fallback) report.warnings.push(fallbackWarning(f, config.people.docLanguage));
  const asked = resolveKeep(root, keepAsked, files);
  const next = { version: SAF_VERSION(), files: {} };
  const actions = [];
  for (const f of files) {
    const abs = join(root, f.dest);
    const present = existsSync(abs) && !moved.has(f.dest) && !(rulesMove && f.dest === "CLAUDE.md");
    if (oldDecisions !== null && f.dest === "docs/DECISIONS.md") {
      const kept = appendSetupRows(oldDecisions, f.content, adoptText.setupDecisions);
      if (!kept.continued) report.warnings.push(adoptText.noIds);
      // no manifest entry: the file is the project's, so a re-run keeps it as an edited living file
      actions.push({ path: f.dest, action: "keep", reason: adoptText.decisionsKept, content: kept.text, current: oldDecisions });
      report.written.push(f.dest);
      continue;
    }
    if (present && !statSync(abs).isFile()) throw new Error(`${f.dest} is a folder — SAF plans a file there`);
    let action = "create";
    let to;
    let current;
    if (moved.has(f.dest)) {
      action = "replace-edited"; // already moved aside by the adopt step
      current = readText(abs);
    } else if (present) {
      const cur = readText(abs);
      current = cur;
      const edited = cur !== f.content && !ownedUnchanged(f.dest);
      const stays = !adopt && RULES_FILES.includes(f.dest) && !manifest.files[f.dest]; // adopt off: the project's own rules are not touched (adopt-rules.md rule 6)
      action = asked.has(f.dest) ? "keep-edited" : cur === f.content ? "same" : !edited ? "update" : stays ? "keep-edited" : (rerun || (planKept && f.dest.startsWith("docs/plan/"))) && (f.pack || isLiving(f.dest)) ? "keep-edited" : "replace-edited";
      // Equal incoming bytes do not turn a local edit into a managed file.
      if (action === "same" && f.pack && manifest.files[f.dest] !== sha(cur)) action = "keep-edited";
      if (action === "same" && f.reinstall) action = "update";
      if (action === "replace-edited") {
        to = archiveDest(root, f.dest, taken);
        report.archived.push(archiveLine(f.dest, to));
      }
    }
    const reason = action === "keep-edited" && !adopt && RULES_FILES.includes(f.dest) && !manifest.files[f.dest] ? (rerun ? adoptText.rulesOwn : adoptText.rulesStay) : rulesMove && f.dest === "CLAUDE.md" ? adoptText.rulesNewFile(rulesMove.to) : moved.has(f.dest) ? REASONS.adopt : asked.has(f.dest) ? REASONS["keep-asked"] : REASONS[action];
    const showsCurrent = current !== undefined && action !== "same";
    actions.push({ path: f.dest, action, reason, content: f.content, ...(showsCurrent ? { current } : {}), ...(to ? { to } : {}) });
    if (action === "keep-edited") {
      // the team's own working file: keep its old manifest entry so the next run still sees it as edited
      if (manifest.files[f.dest]) next.files[f.dest] = manifest.files[f.dest];
      report.kept.push(f.dest);
      report.warnings.push(asked.has(f.dest) ? `${f.dest} kept as you asked (--keep) — the new settings did not reach it` : `${f.dest} has your edits — kept, the new settings did not reach it`);
      continue;
    }
    if (f.pack) (action === "same" ? packs.unchanged : packs.written).add(f.dest);
    next.files[f.dest] = sha(f.content);
    report.written.push(f.dest);
  }
  packs.finish();
  report.warnings.push(...packs.warnings);
  for (const rel of packs.carried) if (manifest.files[rel]) next.files[rel] = manifest.files[rel]; // an entry that did not install: what it installed before stays as it is
  savePacks(next, packs);
  const retire = planRetire(root, manifest.files, new Set([...files.map((f) => f.dest), ...packs.carried])).filter((e) => e.action !== "forget");
  actions.push(...retire);
  for (const e of retire) {
    if (e.action !== "keep-unplanned") continue;
    next.files[e.path] = manifest.files[e.path]; // like a kept living file: the next run still sees it as edited
    report.kept.push(e.path);
    report.warnings.push(keptWarning(e));
  }
  for (const e of retire) if (e.action === "remove") report.removed.push(e.path);
  const settings = planSettings(root, taken, report);
  if (settings.archivedTo) report.archived.push(archiveLine(SETTINGS, settings.archivedTo));
  if (settings.localArchivedTo) report.archived.push(archiveLine(SETTINGS_LOCAL, settings.localArchivedTo));

  // 4. generated status files (and the evidence folder's .gitkeep), as they will be after the apply
  const writes = new Map(actions.filter((a) => a.content !== undefined && a.action !== "keep-edited").map((a) => [a.path, a.content]));
  const status = [];
  const keepFile = join(root, "docs/plan/evidence/.gitkeep");
  const keepThere = existsSync(keepFile) && !moved.has("docs/plan/evidence/.gitkeep");
  const keepText = keepThere ? readFileSync(keepFile, "utf8") : "";
  status.push({ path: "docs/plan/evidence/.gitkeep", action: keepThere ? "same" : "create", content: keepText });
  next.files["docs/plan/evidence/.gitkeep"] = sha(keepText);
  const plan = planStatus(root, config, writes, moved);
  for (const issue of plan.issues) report.warnings.push(`plan: ${issue}`);
  for (const [rel, content] of generatedFiles(plan)) {
    const abs = join(root, rel);
    const there = existsSync(abs) && !moved.has(rel);
    const same = there && readText(abs) === content.replace(/\r\n/g, "\n");
    status.push({ path: rel, action: !there ? "create" : same ? "same" : "update", content });
    if (rel === "docs/plan/STATE.md") next.files[rel] = sha(same ? readFileSync(abs, "utf8") : content);
  }
  const manifestText = `${JSON.stringify(next, null, 2)}\n`;
  const manifestAction = actionFor(join(root, MANIFEST), manifestText);
  return {
    config,
    detected,
    rerun,
    adopt,
    actions,
    report,
    merges: {
      adopt: adoptMoves,
      rulesMove,
      planKept,
      gitignore,
      packageJson,
      config: { action: actionFor(join(root, CONFIG_FILE), configText), text: configText, current: existsSync(join(root, CONFIG_FILE)) ? readText(join(root, CONFIG_FILE)) : undefined },
      settings,
      status,
      manifest: { action: manifestAction, text: manifestText },
    },
  };
}

const writeAt = (root, rel, text) => {
  keepOut(rel);
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

/** Performs a `planSetup` result, in the order the old generate() did, and returns the report the plan announced. */
export function applySetup(root, plan) {
  const m = plan.merges;
  const report = JSON.parse(JSON.stringify(plan.report));
  for (const a of m.adopt) moveAside(root, a.path, a.to);
  if (m.rulesMove) moveAside(root, m.rulesMove.path, m.rulesMove.to);
  if (m.gitignore.text !== null) writeFileSync(join(root, ".gitignore"), m.gitignore.text);
  if (m.packageJson.text !== null) writeFileSync(join(root, "package.json"), m.packageJson.text);
  atomicWrite(join(root, CONFIG_FILE), m.config.text);
  for (const a of plan.actions) {
    if (a.content === undefined || a.action === "keep-edited" || a.action === "same") continue;
    if (a.to) moveAside(root, a.path, a.to);
    if (a.action === "update" && a.current === a.content) atomicWrite(join(root, a.path), a.content);
    else writeAt(root, a.path, a.content);
  }
  applyRetire(root, plan.actions.filter((a) => a.content === undefined), {}, { kept: [], removed: [], warnings: [] });
  const s = m.settings;
  if (s.localArchivedTo) moveAside(root, SETTINGS_LOCAL, s.localArchivedTo);
  if (s.localText !== null) writeAt(root, SETTINGS_LOCAL, s.localText);
  if (s.archivedTo) moveAside(root, SETTINGS, s.archivedTo);
  writeAt(root, SETTINGS, s.text);
  for (const f of m.status) if (f.action !== "same") writeAt(root, f.path, f.content);
  mkdirSync(dirname(join(root, MANIFEST)), { recursive: true });
  atomicWrite(join(root, MANIFEST), m.manifest.text);
  return report;
}

/**
 * @param {string} root project folder
 * @param {object} answers partial or full config
 * @param {{now?:Date, adopt?:boolean}} opts
 */
export function generate(root, answers, opts = {}) {
  const plan = planSetup(root, answers, opts);
  const report = applySetup(root, plan);
  const { foreign, replaced } = plan.merges.packageJson;
  return { config: plan.config, report, detected: plan.detected, scripts: { foreign, replaced: replaced.map((r) => r.name) } };
}

const PAD = 15;
/** The dry run's text: one line per path (action · path · reason), then the merges. */
export function planLines(plan) {
  const m = plan.merges;
  const lines = plan.actions.map((a) => `${a.action.padEnd(PAD)} ${a.path}  ${a.reason}${a.action === "replace-edited" && a.to ? ` → ${a.to}` : ""}`);
  for (const a of m.adopt) lines.push(plain(`${"adopt".padEnd(PAD)} ${a.path}  ${a.reason} → ${a.to}`));
  if (m.rulesMove) lines.push(`${"move".padEnd(PAD)} ${m.rulesMove.path} → ${m.rulesMove.to}  ${m.rulesMove.reason}`);
  if (m.planKept) lines.push(`${(plan.adopt ? "adopt-skip" : "plan-kept").padEnd(PAD)} docs/plan  ${plan.adopt ? PLAN_KEPT.adopt : PLAN_KEPT.plain}`);
  lines.push("", "merges:");
  lines.push(`  .gitignore: ${m.gitignore.add.length ? `add ${m.gitignore.add.join(" ")}` : "nothing to add"}`);
  const p = m.packageJson;
  lines.push(`  package.json: ${p.state}${p.added.length ? ` — add scripts ${p.added.join(", ")}` : ""}${p.kept.length ? ` — keep yours ${p.kept.join(", ")}` : ""}`);
  const scriptText = textFor(plan.config.people.docLanguage).adoptRules;
  for (const f of p.foreign) lines.push(`    script ${f.name}: ${scriptText.scriptOther(plain(f.command))}`);
  for (const f of p.replaced) lines.push(`    script ${f.name}: ${scriptText.scriptRepointed(plain(f.command))}`);
  const s = m.settings;
  lines.push(`  ${SETTINGS}: ${s.action}${s.archivedTo ? ` — ${s.archivedWhy}, archived to ${s.archivedTo}` : ""}${s.hooks.length ? ` — add hooks ${s.hooks.join(", ")}` : ""}${s.envMoved ? ` — env block moves to ${SETTINGS_LOCAL}` : ""}${s.localArchivedTo ? ` — ${SETTINGS_LOCAL} ${s.localArchivedWhy}, archived to ${s.localArchivedTo}` : ""}`);
  lines.push(`  ${CONFIG_FILE}: ${m.config.action}`);
  for (const f of [...m.status, { path: MANIFEST, action: m.manifest.action }]) lines.push(`  ${f.path}: ${f.action}`);
  const warnings = plan.report.warnings.filter((w) => !(m.planKept && PLAN_KEPT_TEXTS.includes(w))); // the adopt-skip or plan-kept line above already says it (B-137)
  if (warnings.length) lines.push("", "warnings:", ...warnings.map((w) => `  ⚠ ${w}`));
  return lines;
}

/** What `--diff` shows, as lines: one unified diff (disk → new) per update · replace-edited · keep-edited file and for saf.config.json. */
export function planDiffs(plan) {
  const shown = new Set(["update", "replace-edited", "keep-edited", "keep"]);
  const pairs = plan.actions.filter((a) => shown.has(a.action) && a.current !== undefined).map((a) => [a.path, a.current, a.content]);
  if (plan.merges.config.action === "update") pairs.push([CONFIG_FILE, plan.merges.config.current, plan.merges.config.text]);
  const lines = [];
  for (const [path, a, b] of pairs) lines.push(...(unifiedDiff(path, a, b) || `${path}: no differences`).split("\n"));
  return lines.length ? lines : ["no file to show a diff for"];
}

/** The hooks `upgrade` adds to a `.claude/settings.json` that lacks them (data: the other hooks are the project's to keep or remove). */
export const UPGRADE_HOOKS = ["PreToolUse"];

/** Spec parallel-sessions rule 10: add the hooks of UPGRADE_HOOKS once, leave everything else in the file as it is. A missing or unreadable file is left alone. */
function addUpgradeHooks(root, report) {
  const file = join(root, SETTINGS);
  if (!existsSync(file)) return;
  const s = readJson(file, NOT_READ);
  if (s === NOT_READ || unreadable(s) || (s.hooks !== undefined && (s.hooks === null || typeof s.hooks !== "object" || Array.isArray(s.hooks)))) {
    report.warnings.push(`${SETTINGS} could not be read as settings — hooks ${UPGRADE_HOOKS.join(", ")} were not added`);
    return;
  }
  s.hooks ??= {};
  const added = [];
  for (const event of UPGRADE_HOOKS) {
    const groups = s.hooks[event] ?? [];
    if (!Array.isArray(groups)) {
      report.warnings.push(`${SETTINGS} hooks.${event} is not a list — the hook was not added`);
      continue;
    }
    for (const { command, matcher, timeout } of HOOKS[event]) {
      if (hasHook(groups, command, `${SETTINGS} hooks.${event}`, report)) continue;
      s.hooks[event] = [...(s.hooks[event] ?? groups), { ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command, timeout }] }];
      if (!added.includes(event)) added.push(event);
    }
  }
  if (!added.length) return;
  writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
  report.written.push(`${SETTINGS} (hook ${added.join(", ")} added)`);
}

/**
 * Upgrade step (the engine itself is copied by the installer): bring the kit-owned agent files up to date with the new
 * templates — `/saf` commands and skills (core + the packs in saf.config.json) — rendered with the project's settings.
 * A file is written when it is missing or unchanged since SAF wrote it; edited files are kept and listed.
 * Commands and skills an older SAF shipped that are no longer planned are removed when unedited (never files SAF did not write).
 * Project docs (CLAUDE.md, docs/, plan) are not touched — re-run setup for those.
 */
export function refreshKitFiles(root) {
  const report = { written: [], archived: [], kept: [], removed: [], warnings: [] };
  const manifest = readManifest(root);
  if (!manifest) {
    report.warnings.push(`${MANIFEST_UNREADABLE} — commands and skills were not refreshed; restore it from git (git checkout -- ${MANIFEST})`);
    return report;
  }
  const raw = readJson(join(root, CONFIG_FILE), existsSync(join(root, CONFIG_FILE)) ? null : {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    report.warnings.push(`${CONFIG_FILE} is not valid JSON — commands and skills were not refreshed`);
    return report;
  }
  const errors = validateConfig(raw);
  if (errors.length) {
    report.warnings.push(`${CONFIG_FILE} is invalid — commands and skills were not refreshed`);
    return report;
  }
  const config = resolveConfig(raw);
  const detected = detectProject(root);
  const pkg = config.stack.packageManager === "none" ? null : readJson(join(root, "package.json"), null);
  const data = templateData(config, detected, { scripts: pkg?.scripts ?? null, version: SAF_VERSION() });
  const kitDirs = [".claude/commands/", ".claude/skills/"];
  const inKit = (rel) => kitDirs.some((d) => rel.startsWith(d)) || isVariantDest(rel, config);
  const packs = packState(manifest);
  const planned = plannedFiles(config, data, detected, root, packs).filter((f) => !isExtensionPath(f.dest));
  for (const f of planned.filter((x) => inKit(x.dest))) {
    if (f.fallback) report.warnings.push(fallbackWarning(f, config.people.docLanguage));
    const abs = join(root, f.dest);
    if (existsSync(abs)) {
      const cur = readText(abs);
      if (cur === f.content && !f.reinstall && (!f.pack || manifest.files[f.dest] === sha(cur))) {
        if (f.pack) packs.unchanged.add(f.dest);
        manifest.files[f.dest] = sha(f.content);
        continue;
      }
      if (!manifest.files[f.dest] || sha(cur) !== manifest.files[f.dest]) {
        report.kept.push(f.dest);
        report.warnings.push(`${f.dest} edited in this project — kept`);
        continue;
      }
    }
    mkdirSync(dirname(abs), { recursive: true });
    if (f.reinstall) atomicWrite(abs, f.content);
    else writeFileSync(abs, f.content);
    if (f.pack) packs.written.add(f.dest);
    manifest.files[f.dest] = sha(f.content);
    report.written.push(f.dest);
  }
  packs.finish();
  report.warnings.push(...packs.warnings);
  const scoped = { files: Object.fromEntries(Object.entries(manifest.files).filter(([rel]) => inKit(rel))) };
  const before = Object.keys(scoped.files);
  applyRetire(root, planRetire(root, scoped.files, new Set([...planned.map((x) => x.dest), ...packs.carried])), scoped.files, report);
  for (const rel of before) if (!(rel in scoped.files)) delete manifest.files[rel];
  manifest.version = SAF_VERSION();
  savePacks(manifest, packs);
  addUpgradeHooks(root, report);
  mkdirSync(join(root, ".saf"), { recursive: true });
  atomicWrite(join(root, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return report;
}
