#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { appendFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "../kit/tools-saf/lib/config.mjs";
import { templateData } from "../kit/tools-saf/lib/generate.mjs";
import { loadPlan, renderMirror, renderState } from "../kit/tools-saf/lib/plan.mjs";
import { render } from "../kit/tools-saf/lib/template.mjs";

const kit = fileURLToPath(new URL("../kit/tools-saf/", import.meta.url));
const LEGACY_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const defaultName = "lwf";
const usageLine = "usage: node scripts/lwf-bridge.mjs --dir <project> [--legacy-name <name>] [--dry-run|--apply]";
const legacyEvidence = "docs/plan/evidence";
const instructions = "docs/saf-plan/README.md";
const policyFiles = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"];
const suffixes = new Map([
  ["docs/plan", "docs/saf-plan"],
  ["docs/specs", "docs/saf-specs"],
  ["docs/design", "docs/saf-design"],
  ["docs/discovery", "docs/saf-discovery"],
  ["docs/DECISIONS.md", "docs/SAF-DECISIONS.md"],
  ["docs/INDEX.md", "docs/SAF-INDEX.md"],
  [".claude/worktrees", ".saf/worktrees"],
  [".saf-lane.json", ".saf/lane.json"],
]);
const mergeAnchor = '  const laneDirty = changedSince(dir, "HEAD");';
const requiredReview = String.raw`  const review = (plan.reviews.get(id) ?? []).filter((round) => round.axis !== "ux").at(-1);
  if (review?.result !== "pass" || review.head !== resolveCommit(dir, "HEAD") ||
      review.verifyAt !== v.at || review.verifyAttempts !== onBranch.attempts) {
    refuse("a passing independent spec review of this lane head and verification is required");
  }
`;
const namespaces = ["tools/saf", "docs/saf-plan", "docs/saf-specs", "docs/saf-design", "docs/saf-discovery", ".saf"];
const installRecord = ".saf/lwf-bridge.json";
const substitutions = (text) => {
  for (const [from, to] of suffixes) text = text.replaceAll(from, to);
  return text;
};
const rootReader = String.raw`
import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";

function trustedMain() {
  const git = spawnSync("git", ["--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { encoding: "utf8" });
  const first = git.stdout?.split("\0")[0];
  if (git.status !== 0 || !first?.startsWith("worktree ")) throw new Error("Git main worktree unavailable. Run from the trusted project.");
  const root = realpathSync(first.slice(9));
  regular(root, ".saf/lwf-bridge.json");
  return root;
}

function regular(root, path, directory = false) {
  let file = root;
  const parts = path.split("/");
  for (const [i, part] of parts.entries()) {
    file = join(file, part);
    const stat = lstatSync(file);
    const isValid = i < parts.length - 1 || directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1;
    if (!isValid) throw new Error(path + " must be an unlinked " + (directory ? "directory" : "regular file"));
  }
  return file;
}
`;

/** Everything that names the legacy workflow comes from this one name. */
function legacyNames(name) {
const L = name.toUpperCase();
const handoffFile = `.agents/skills/${name}/scripts/handoff.mjs`;
const marker = `SAF alongside ${L}`;
const protectedPaths = ["tools/workflow/**", "docs/plan/**", `.${name}/**`, `.agents/skills/${name}/**`, ".claude/settings*.json", ".claude/worktrees/**", ...policyFiles];
const guide = `Run \`node tools/saf/bin/handoff.mjs\` at session start. It runs ${L} first, then shows SAF lanes.
Existing project policies, rules, hooks and approvals remain binding. Resume in the worktree reported by the owning engine.
Inspect \`git status\`, \`git diff\` and \`git diff --cached\` in that worktree. Respect review holds and owner approvals before edits.
Check both plans and lane occupancy before planning new, non-overlapping SAF work. Keep ${L} cards on the ${L} workflow.
Read \`${instructions}\` for SAF commands and the independent review and merge gates.
`;
const policyBlock = `<!-- BEGIN ${marker} -->
${guide}<!-- END ${marker} -->
`;
const nativeGuide = `# SAF alongside ${L}

${guide.replace(`Read \`${instructions}\` for SAF commands and the independent review and merge gates.\n`, "")}
${L} owns \`docs/plan/\`, \`.${name}/plan.md\`, its existing scripts and lanes. SAF uses \`docs/saf-plan/\`,
\`docs/saf-specs/\`, \`.saf/plan.md\`, \`.saf/worktrees/\` and branches beginning with \`saf-card/\`.
Use explicit Node commands for SAF. Existing package scripts retain their meaning.

Use \`node tools/saf/bin/lwf-status.mjs\` for a read-only summary of recognized fields in ${L} evidence.
Use \`node tools/saf/bin/saf.mjs config --check\`, \`node tools/saf/bin/saf.mjs task state --check\` and
\`node tools/saf/bin/saf.mjs task lint\` for read-only native checks.

## New SAF work

1. Ask the designer to draft a milestone and cards after reviewing both plans, worktree paths, branches,
   open changes and touch scopes. Choose unused milestone and card numbers across both engines.
   Templates live in the SAF plan and spec directories. Replace their example values and name real project files
   and checks. Keep local policies binding and record the owner's Go before activating the milestone.
2. Run \`node tools/saf/bin/saf.mjs task state\` and commit the bridge and native plan before starting a lane.
   Before Go, use \`node tools/saf/bin/saf.mjs task new M101 --title "Example"\` to scaffold a card in a planned milestone.
   List the finished card in its milestone. Run \`node tools/saf/bin/saf.mjs task next --parallel\` to see SAF candidates,
   and recheck ${L} occupancy and touch scopes before dispatch.
3. From the main worktree run \`node tools/saf/bin/saf.mjs task start T-M101-01 --worktree\`.
   Use the role, effort and worktree reported by SAF. The implementer follows the card's touch limits and test-first workflow.
   In the lane commit the implementation, run \`node tools/saf/bin/saf.mjs task verify T-M101-01\`, and commit the resulting lane evidence.
4. From main run \`node tools/saf/bin/saf.mjs task diff T-M101-01\` and give the diff, card and specs to a fresh
   read-only spec reviewer. Record the actual result with \`node tools/saf/bin/saf.mjs task review T-M101-01 pass\`
   or use \`fail --kind <kind>\` for findings. Commit the review record. Honor owner and review holds.
5. Coordinate use of the shared main checkout with ${L}. After all gates pass run
   \`node tools/saf/bin/saf.mjs task merge T-M101-01\` from main. Run
   \`node tools/saf/bin/saf.mjs task report M101\` to write a native report under \`docs/saf-plan/reports/\`.

The bridge installs no hooks and runs no dependency installer. Configure project checks deliberately before using
native lanes on work that needs them. Leave ordinary setup, provider sync, adoption and release outside this workflow.
`;

const bridgeHandoff = `#!/usr/bin/env node
import { handoff } from "../lib/providers.mjs";
${rootReader}
try {
  const root = trustedMain();
  const script = regular(root, ${JSON.stringify(handoffFile)});
  const lwf = spawnSync(process.execPath, [script], { cwd: root, stdio: "inherit" });
  if (lwf.error) throw lwf.error;
  process.exitCode = lwf.status ?? 1;
  if (lwf.signal) console.error("${L} handoff stopped by " + lwf.signal);
  try {
    console.log("\\nSAF handoff");
    const cards = handoff(root);
    console.log(cards.length ? JSON.stringify(cards, null, 2) : "No active SAF cards.");
    console.log("Check both engines, worktree changes, review holds and owner approvals before acting.");
  } catch (error) {
    console.error("SAF handoff unavailable: " + error.message);
    process.exitCode ||= 1;
  }
} catch (error) {
  console.error("${L} handoff unavailable: " + error.message + ". Check the trusted project's ${L} script.");
  process.exitCode = 1;
}
`;

const diagnostic = `#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
${rootReader}
const evidence = ${JSON.stringify(legacyEvidence)};
const fields = ["id", "status", "branch", "worktree", "attempts"];
const valid = (field, value) => field === "attempts"
  ? Number.isInteger(value) && value >= 0
  : typeof value === "string" && value.length > 0;

try {
  const root = trustedMain();
  const dir = regular(root, evidence, true);
  let unavailable = false;
  console.log("${L} evidence source: " + evidence + "/*.json");
  console.log("${L} remains authoritative. This summary supplies no SAF verification.");
  const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  if (!files.length) console.log("No ${L} JSON evidence in this directory.");
  for (const name of files) {
    const source = evidence + "/" + name;
    try {
      const data = JSON.parse(readFileSync(regular(root, source), "utf8"));
      if (!data || Array.isArray(data) || typeof data !== "object" || data.id + ".json" !== name || !valid("status", data.status)) {
        console.log(JSON.stringify({ source, unsupported: "expected an object with a matching id and text status" }));
        continue;
      }
      const compatible = Object.fromEntries(fields.filter((key) => valid(key, data[key])).map((key) => [key, data[key]]));
      const unsupportedFields = Object.keys(data).filter((key) => !Object.hasOwn(compatible, key)).sort();
      console.log(JSON.stringify({ source, compatible, unsupportedFields }));
    } catch (error) {
      console.error(JSON.stringify({ source, unavailable: "unreadable, linked or invalid JSON" }));
      unavailable = true;
    }
  }
  if (unavailable) process.exitCode = 1;
} catch (error) {
  console.error("${L} evidence summary unavailable. Inspect " + evidence + " in the trusted project.");
  process.exitCode = 1;
}
`;
return { name, label: L, handoffFile, marker, protectedPaths, guide, policyBlock, nativeGuide, bridgeHandoff, diagnostic };
}

function entry(path) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function checkEntryCase(parent, part, rel) {
  const names = readdirSync(parent);
  if (names.includes(part)) return;
  const matches = names.filter((name) => name.toLowerCase() === part.toLowerCase()).sort();
  if (matches.length) {
    const spellings = matches.map((name) => JSON.stringify(name)).join(", ");
    throw new Error(`case mismatch at ${rel}. Check the expected spelling: ${spellings}`);
  }
}

/** Look at each existing component before opening a file, including dangling links. */
function inspect(root, rel, kind, caseIndex) {
  let here = root;
  const parts = rel.split("/");
  for (const [index, part] of parts.entries()) {
    if (index === caseIndex) checkEntryCase(here, part, rel);
    here = join(here, part);
    const stat = entry(here);
    if (!stat) return undefined;
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) throw new Error(`linked path at ${rel}`);
    const wantDirectory = index < parts.length - 1 || kind === "directory";
    if (wantDirectory ? !stat.isDirectory() : !stat.isFile()) throw new Error(`conflicting path type at ${rel}`);
    if (index === parts.length - 1) return stat;
  }
}

function target(dir, names) {
  const root = resolve(dir);
  if (realpathSync.native(root) !== root || !entry(join(root, ".git"))?.isDirectory()) {
    throw new Error(`choose the unlinked ${names.label} main Git checkout root`);
  }
  const git = spawnSync("git", ["--no-optional-locks", "rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" });
  if (git.status !== 0 || realpathSync.native(git.stdout.trimEnd()) !== root) throw new Error("target is not the Git root");
  const inputs = [
    ["tools/workflow", "directory"],
    ["docs/plan/STATE.md", "file"],
    [legacyEvidence, "directory"],
    [`.${names.name}/plan.md`, "file", 0],
    [names.handoffFile, "file", 2],
  ];
  for (const [rel, kind, caseIndex] of inputs) {
    if (!inspect(root, rel, kind, caseIndex)) throw new Error(`missing required ${names.label} input ${rel}`);
  }
  return root;
}

function mapEngineFile(rel, source) {
  if (!/\.(mjs|md|json)$/.test(rel)) return source;
  const text = substitutions(source.toString("utf8"));
  if (rel === "lib/providers.mjs") {
    return text.replace(/\btask:(resume|verify|diff)(?: --)?/g, "node tools/saf/bin/saf.mjs task $1");
  }
  if (rel !== "lib/task.mjs") return text;
  if (text.split(mergeAnchor).length !== 2) throw new Error("local kit has no unique lane review gate insertion point");
  return text.replace(mergeAnchor, requiredReview + mergeAnchor);
}

function engineFiles(path = "", result = new Map()) {
  for (const item of readdirSync(join(kit, path), { withFileTypes: true })) {
    const rel = path ? `${path}/${item.name}` : item.name;
    if (item.isDirectory()) engineFiles(rel, result);
    else if (item.isFile()) {
      result.set(`tools/saf/${rel}`, mapEngineFile(rel, readFileSync(join(kit, rel))));
    } else throw new Error(`linked or non-regular kit entry ${rel}`);
  }
  return result;
}

function desiredFiles(root, names) {
  const { guide, nativeGuide, bridgeHandoff, diagnostic, protectedPaths } = names;
  const files = engineFiles();
  const config = {
    $schema: "./tools/saf/schema/saf.config.schema.json",
    version: 1,
    project: { type: "other" },
    firstMilestone: { goal: "Describe the first SAF milestone." },
    stack: { packageManager: "none" },
    workflow: {
      review: "every-card", branchPrefix: "saf-card/", worktreeDir: ".saf/worktrees",
      laneInstall: "", lanePorts: { base: 18000, step: 10, env: ["PORT"] }, measure: { enabled: false },
      mergeChecks: ["node tools/saf/bin/saf.mjs config --check", "node tools/saf/bin/saf.mjs check-secrets"],
    },
    policies: { forbiddenPaths: protectedPaths, release: { auto: "off" } },
  };
  const empty = { read: () => undefined, has: () => false, list: () => [] };
  const settings = resolveConfig(config);
  const plan = loadPlan(root, settings, empty);
  const templateValues = templateData(settings, {});
  for (const rel of ["plan/tasks/_template.md", "plan/briefs/_template.md", "specs/_template.md", "plan/milestones/M1.md"]) {
    const template = readFileSync(join(kit, "templates", "en", "docs", rel), "utf8").replaceAll("\r\n", "\n");
    const dest = substitutions(`docs/${rel.replace("milestones/M1.md", "milestones/_template.md")}`);
    files.set(dest, render(substitutions(template), templateValues));
  }
  files.set("saf.config.json", JSON.stringify(config, null, 2) + "\n");
  files.set(instructions, nativeGuide);
  files.set("docs/saf-plan/STATE.md", substitutions(renderState(plan)));
  files.set("docs/saf-plan/.gitignore", "!/evidence/**/*.json\n!/briefs/**/*.json\n");
  files.set("docs/saf-discovery/.gitignore", "!*.json\n");
  files.set("docs/saf-specs/README.md", "# Native SAF specs\n\nUse this directory for specs referenced by SAF cards.\n");
  files.set(".saf/plan.md", substitutions(renderMirror(plan)));
  files.set(".saf/.gitignore", "/worktrees/\n/memory/\n/lane.json\n");
  files.set("tools/saf/bin/handoff.mjs", bridgeHandoff);
  files.set("tools/saf/bin/lwf-status.mjs", diagnostic);
  files.set(".claude/commands/saf.md", `---\ndescription: Use SAF alongside ${names.label}\n---\n\n` + guide);
  files.set(".agents/skills/saf/SKILL.md", `---\nname: saf\ndescription: Use SAF alongside ${names.label}\n---\n\n` + guide);
  const paths = [...files.keys(), installRecord];
  files.set(installRecord, JSON.stringify({ version: 1, files: paths, policyFiles }, null, 2) + "\n");
  return files;
}

const mutable = new Set(["docs/saf-plan/STATE.md", ".saf/plan.md"]);

function checkPendingDeletions(root, managed) {
  for (const compare of [[], ["--cached"]]) {
    const diff = spawnSync("git", [
      "--no-optional-locks", "-c", "core.fsmonitor=false", "diff", ...compare, "--no-renames", "--no-ext-diff", "--no-textconv",
      "--diff-filter=D", "--name-only", "-z", "--",
    ], { cwd: root, encoding: "utf8" });
    if (diff.status !== 0) throw new Error("could not read pending Git deletions");
    const removed = diff.stdout.split("\0").filter((rel) => managed.has(rel));
    if (removed.length) throw new Error(`pending tracked deletion at ${removed.join(", ")}`);
  }
}

function preflight(root, desired, names) {
  const { marker, policyBlock } = names;
  checkPendingDeletions(root, new Set([...desired.keys(), ...policyFiles]));
  const changes = [];
  const installed = inspect(root, installRecord, "file");
  if (!installed) {
    for (const dir of namespaces) {
      if (inspect(root, dir, "directory") && readdirSync(join(root, dir)).length) {
        throw new Error(`conflicting existing namespace ${dir}`);
      }
    }
    for (const file of ["saf.config.local.json", "docs/SAF-DECISIONS.md", "docs/SAF-INDEX.md", "tools/saf-local"]) {
      if (entry(join(root, file))) throw new Error(`conflicting existing path ${file}`);
    }
  }

  for (const [rel, content] of desired) {
    const data = Buffer.from(content);
    const stat = inspect(root, rel, "file");
    if (!stat) changes.push({ rel, data });
    else if (!(installed && mutable.has(rel))) {
      const before = readFileSync(join(root, rel));
      if (!before.equals(data) && !before.equals(Buffer.from(data.toString("utf8").replaceAll("\n", "\r\n")))) {
        throw new Error(`conflicting file ${rel}; preserve your edits and compare with the local kit`);
      }
    }
  }
  for (const rel of policyFiles) {
    const stat = inspect(root, rel, "file");
    if (!stat) {
      changes.push({ rel, data: Buffer.from(policyBlock) });
      continue;
    }
    const before = readFileSync(join(root, rel));
    const policy = before.toString("utf8").replaceAll("\r\n", "\n");
    if (policy.includes(`<!-- BEGIN ${marker} -->`) || policy.includes(`<!-- END ${marker} -->`)) {
      if (policy.split(policyBlock).length !== 2 ||
          policy.split(`<!-- BEGIN ${marker} -->`).length !== 2 ||
          policy.split(`<!-- END ${marker} -->`).length !== 2) throw new Error(`conflicting policy block in ${rel}`);
      continue;
    }
    const newline = before.includes("\r\n") ? "\r\n" : "\n";
    const data = Buffer.from(((before.length ? "\n\n" : "") + policyBlock).replaceAll("\n", newline));
    changes.push({ rel, data, before });
  }
  return changes;
}

function apply(root, changes) {
  const createdDirs = [];
  const written = [];
  function parents(dir) {
    if (dir === root || entry(dir)) return;
    parents(dirname(dir));
    mkdirSync(dir);
    createdDirs.push(dir);
  }
  try {
    for (const change of changes) {
      const { rel, data, before } = change;
      const file = join(root, rel);
      const exists = inspect(root, rel, "file");
      if (before) {
        if (!exists || !readFileSync(file).equals(before)) throw new Error(`policy changed during install: ${rel}`);
        appendFileSync(file, data, { flag: "a" });
      } else {
        parents(dirname(file));
        writeFileSync(file, data, { flag: "wx" });
      }
      written.push(change);
    }
  } catch (error) {
    for (const { rel, data, before } of written.reverse()) {
      const file = join(root, rel);
      try {
        if (!inspect(root, rel, "file") || !readFileSync(file).equals(before ? Buffer.concat([before, data]) : data)) continue;
        if (before) writeFileSync(file, before);
        else unlinkSync(file);
      } catch {
        console.error(`Check partial installation at ${rel}`);
      }
    }
    for (const dir of createdDirs.reverse()) {
      try { rmdirSync(dir); } catch { /* A changed or nonempty directory is kept. */ }
    }
    throw error;
  }
}

/** Any order, each option at most once. The argument after --legacy-name is always its value. */
function parseArgs(args) {
  const seen = new Map();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!["--dir", "--legacy-name", "--dry-run", "--apply"].includes(arg) || seen.has(arg)) throw new Error(usageLine);
    if (arg === "--dir" || arg === "--legacy-name") {
      const value = args[++i];
      if (value === undefined || (arg === "--dir" && (!value || value.startsWith("-")))) throw new Error(usageLine);
      seen.set(arg, value);
    } else seen.set(arg, true);
  }
  if (!seen.has("--dir") || (seen.has("--dry-run") && seen.has("--apply"))) throw new Error(usageLine);
  return { dir: seen.get("--dir"), name: seen.get("--legacy-name") ?? defaultName, mode: seen.has("--apply") ? "--apply" : seen.has("--dry-run") ? "--dry-run" : undefined };
}

try {
  const { dir, name, mode } = parseArgs(process.argv.slice(2));
  if (!LEGACY_NAME.test(name)) {
    throw new Error("--legacy-name must start with a letter or a digit and hold only letters, digits, - and _ (at most 64 characters)");
  }
  const names = legacyNames(name);
  const root = target(dir, names);
  const changes = preflight(root, desiredFiles(root, names), names);
  if (mode === "--apply") apply(root, changes);
  console.log(`Trusted ${names.label} checkout: ${root}`);
  console.log(mode === "--apply" ? "SAF side-by-side installation" : "SAF preview. No files were written.");
  if (!changes.length) console.log("No changes.");
  for (const { rel, before } of changes) console.log(`  ${before ? "append" : "create"} ${rel}`);
} catch (error) {
  console.error(`SAF bridge refused: ${error.message}. Check the target and resolve conflicts without resetting existing work.`);
  process.exitCode = 1;
}
