import { lstatSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, win32 } from "node:path";
import { git } from "./git.mjs";

/**
 * Companion tools (docs/specs/companion-tools.md): third-party tools SAF only detects. It reads files and the PATH
 * folders, and runs nothing but `git log` through the shared git helper. It never installs, fetches or executes a companion.
 */

/** The only list of companions (rule 1). Documents and agent templates name a companion by id; none copies `install` or `writes`. */
export const COMPANIONS = [
  {
    id: "impeccable",
    name: "impeccable",
    home: "https://github.com/pbakaus/impeccable",
    purpose: "a frontend design skill with audit, polish and critique commands for UI look work",
    roles: ["designer", "implementer"],
    install: "/plugin marketplace add pbakaus/impeccable, then /plugin install it as its README says (follow the README for the current command)",
    privacy: "privacy: its instructions can ask your agent to run a script on your machine (scripts/context.mjs) — read it first; SAF never runs it",
    writes: [".claude/skills/impeccable/"],
    detect: "a folder named impeccable holding SKILL.md in .claude/skills, ~/.claude/skills or ~/.claude/plugins",
  },
  {
    id: "graphify",
    name: "graphify",
    home: "https://github.com/safishamsi/graphify",
    purpose: "builds a knowledge graph of the repository; graphify-out/GRAPH_REPORT.md is a map an agent reads before opening code",
    roles: ["designer", "implementer"],
    install: "pipx install graphifyy (or: uv tool install graphifyy), then the setup step in its README, then /graphify .  (Python 3.10+)",
    privacy: "privacy: documents and images are sent to the Claude API under your own key; graphify-out/ holds summaries of your code",
    writes: ["graphify-out/"],
    detect: "graphify-out/GRAPH_REPORT.md in the project, or a file named graphify in a PATH folder",
  },
];

/** The guide in the SAF repository: `docs/*.md` is not in the npm package, so every user-facing pointer is this full address. */
export const GUIDE_URL = "https://github.com/Bellero-Advanced/super-agent-framework/blob/main/docs/companions.md";

/** Bounds of the plugin-folder search (rule 2). */
export const COMPANION_LIMITS = { depth: 6, folders: 2000 };

/** Program file names looked up in PATH, by platform. */
const PROGRAM_NAMES = { default: ["graphify"], win32: ["graphify", "graphify.exe", "graphify.cmd"] };
/** Age units, largest first (milliseconds). */
const AGE_UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];
const REPORT_REL = ["graphify-out", "GRAPH_REPORT.md"];

const lst = (p) => {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
};
const isRealDir = (p) => lst(p)?.isDirectory() === true;
const isRealFile = (p) => lst(p)?.isFile() === true;
const tilde = (p, home) => (home && (p === home || p.startsWith(home + "/") || p.startsWith(home + "\\")) ? `~${p.slice(home.length)}` : p);

/** `<dir>/impeccable/SKILL.md` as real folder + real file (no link followed). */
const hasSkill = (dir) => isRealDir(join(dir, "impeccable")) && isRealFile(join(dir, "impeccable", "SKILL.md"));

/** Breadth-first search under `base`; returns { found, stopped }. */
function searchPlugins(base) {
  let read = 0;
  let level = isRealDir(base) ? [base] : [];
  for (let depth = 0; level.length && depth <= COMPANION_LIMITS.depth; depth++) {
    const next = [];
    for (const dir of level) {
      if (++read > COMPANION_LIMITS.folders) return { found: null, stopped: true };
      if (hasSkill(dir)) return { found: join(dir, "impeccable"), stopped: false };
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) if (e.isDirectory()) next.push(join(dir, e.name));
    }
    level = next;
  }
  return { found: null, stopped: false };
}

function findImpeccable(root, home) {
  const project = join(root, ".claude", "skills");
  if (hasSkill(project)) return { where: join(".claude", "skills", "impeccable"), stopped: false };
  if (!home) return { where: null, stopped: false };
  const user = join(home, ".claude", "skills");
  if (hasSkill(user)) return { where: tilde(join(user, "impeccable"), home), stopped: false };
  const { found, stopped } = searchPlugins(join(home, ".claude", "plugins"));
  return { where: found ? tilde(found, home) : null, stopped };
}

/** Newest commit time in ms, or null (not a repository · no commit). Through the shared git helper only. */
function lastCommitMs(root) {
  try {
    const s = Number(git(root, ["log", "-1", "--format=%ct"]).trim());
    return Number.isFinite(s) && s > 0 ? s * 1000 : null;
  } catch {
    return null;
  }
}

function findReport(root) {
  const p = join(root, ...REPORT_REL);
  const st = lst(p);
  if (!st || !st.isFile()) return null; // a link or a folder is not followed
  const commit = lastCommitMs(root);
  return { path: REPORT_REL.join("/"), modified: new Date(st.mtimeMs).toISOString(), stale: commit === null ? null : commit > st.mtimeMs };
}

function findProgram(pathValue, platform) {
  if (!pathValue) return null;
  const win = platform === "win32";
  const names = win ? PROGRAM_NAMES.win32 : PROGRAM_NAMES.default;
  for (const dir of pathValue.split(win ? ";" : delimiter)) {
    if (!dir) continue;
    for (const n of names) {
      const p = win ? win32.join(dir, n) : join(dir, n);
      const st = lst(p);
      if (st && (st.isFile() || st.isSymbolicLink())) return p;
    }
  }
  return null;
}

/**
 * Detect every companion. `home` defaults to os.homedir(), `path` to process.env.PATH, `platform` to process.platform.
 * Result per companion: { id, installed: true|false|null (null: the search stopped), where (null unless installed), report, program } (report/program: graphify only).
 */
export function detectCompanions(root, opts = {}) {
  let home = opts.home;
  if (home === undefined) {
    try {
      home = homedir();
    } catch {
      home = null;
    }
  }
  const path = opts.path === undefined ? process.env.PATH : opts.path;
  const platform = opts.platform ?? process.platform;
  const imp = findImpeccable(root, home || null);
  const report = findReport(root);
  const program = findProgram(path, platform);
  return COMPANIONS.map((c) =>
    c.id === "impeccable"
      ? { id: c.id, installed: imp.where !== null ? true : imp.stopped ? null : false, where: imp.where, report: null, program: false }
      : { id: c.id, installed: program !== null, where: program ? tilde(program, home || null) : null, report, program: program !== null },
  );
}

/** The JSON shape of rule 5. */
export const companionsJson = (results) => results.map(({ id, installed, where, report, program }) => ({ id, installed, where, report, program }));

function ageText(modifiedIso, now) {
  const ms = Math.max(0, now - Date.parse(modifiedIso));
  for (const [unit, size] of AGE_UNITS) {
    const n = Math.floor(ms / size);
    if (n >= 1) return `${n} ${unit}${n === 1 ? "" : "s"} old`;
  }
  return "less than a minute old";
}

/** Text lines of `saf companions` (rule 5). */
export function formatCompanions(results, { now = Date.now() } = {}) {
  const lines = [];
  for (const c of COMPANIONS) {
    const r = results.find((x) => x.id === c.id);
    lines.push(`${c.name} — ${c.purpose}`);
    if (r.installed) lines.push(`  installed: yes (${r.where})`);
    else if (r.installed === null) lines.push("  installed: unknown (search stopped)");
    else lines.push(`  installed: no — install it yourself: ${c.install} (${GUIDE_URL})`);
    if (c.id === "graphify") {
      if (r.report) {
        const fresh = r.report.stale === null ? "freshness unknown (no commit)" : r.report.stale ? "stale (older than the last commit)" : "fresh";
        lines.push(`  report: ${r.report.path} · ${ageText(r.report.modified, now)} · ${fresh}`);
      } else lines.push("  report: none");
    }
    lines.push(`  ${c.privacy}`, "");
  }
  return lines.slice(0, -1);
}
