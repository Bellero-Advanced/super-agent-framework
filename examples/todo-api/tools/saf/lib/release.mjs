import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { CONFIG_FILE, SAF_DIR } from "./config.mjs";
import { MergeLockHeld, RELEASE_HOLDER, lockPath, lockState, lockedWhy, readLock, takeMergeLock } from "./mergelock.mjs";
import { activeCards, cardStatus, diskIo, gateResults, isDone, loadPlan } from "./plan.mjs";

/**
 * Automatic release (docs/specs/auto-release.md rules 1-13, decision D-015). The guards and the dry run only READ.
 * `prepareRelease` and `tagRelease` are the only functions that change anything: one commit and one branch push, then one
 * annotated tag and one tag push, each only after every guard holds. Every call to the outside world (git, the registry,
 * `gh`) goes through one injected `run(cmd, args)` that returns `{ code, out, err }`, so tests use fakes and the engine
 * never touches the network by itself. Files are written in one place (`putFile`), never outside the planned list.
 */

/** Where the release log lives (append-only, written by the prepare step). */
export const RELEASE_LOG = "docs/plan/releases.md";

/** Data, not logic: names, patterns and tables the guards read. */
export const RELEASE = {
  remote: "origin",
  fallbackBranch: "main",
  changelog: "CHANGELOG.md",
  fragments: "changelog.d", // rule 29: one `<card id>.md` per card; --prepare folds them into the new section and deletes them
  fragmentFile: /\.md$/i,
  sectionOrder: ["breaking", "added", "changed", "fixed"], // rule 31: the sub-sections in this order, then any other name alphabetically
  mirror: ".saf/plan.md",
  planDir: "docs/plan/",
  evidenceDir: "docs/plan/evidence/",
  version: /^(\d+)\.(\d+)\.(\d+)$/,
  branchName: /^[A-Za-z0-9][A-Za-z0-9._/-]*$/,
  hexHead: /^[0-9a-f]{7,64}$/i,
  fullSha: /^[0-9a-f]{40}([0-9a-f]{24})?$/,
  milestoneId: /^M\d+$/,
  badBranch: /\.\.|\/\/|\/$|\.$|\.lock$|\/\.|@\{/, // shapes git refuses or reads as something else
  logHeader: "# Releases\n\nOne line per release, added by `task:release --prepare`. Append only: never edit or remove a line.\n\n",
  packageName: /^(@[a-z0-9~][a-z0-9-._~]*\/)?[a-z0-9~][a-z0-9-._~]*$/, // no leading "-" (it would read as an npm option) and no shell characters
  shortHead: 7,
  checkTail: 20, // lines of a failed release check's output that are printed
  checkGraceMs: 10000, // the outer time limit of a check is its own limit plus this: the supervisor (checkrun.mjs) stops the tree first
  checkTimeoutMarker: "saf-check-timeout", // the line checkrun.mjs prints on stderr when it stopped a check for time (for people: the supervisor's exit code is what this module reads)
  timeoutExit: 124, // the exit code checkrun.mjs exits with, and the one shown, for a release check that ran out of time
  interruptExits: { 130: "SIGINT", 143: "SIGTERM or SIGHUP" }, // the exit codes checkrun.mjs exits with after it was interrupted and stopped the check's group
  secretEnvName: /TOKEN|SECRET|PASSWORD|PASSWD|KEY|WEBHOOK|CREDENTIAL|^DATABASE_URL|_DSN$/i, // env vars whose values never reach the screen
  minSecret: 8,
  // shapes hidden in a check's output (same idea as run.mjs `redactSecrets`, kept here: this module may import only config.mjs, plan.mjs and mergelock.mjs)
  secretShapes: [[/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]*:[^\s/?#@]*@/gi, "$1<userinfo>@"], [/\b(Bearer\s+)[^\s'"<>]+/gi, "$1<token>"], [/(?<![\w-])([\w-]*(?:TOKEN|SECRET|PASSWORD|API_KEY|APIKEY)[\w-]*\s*[=:]\s*)(?!<)("[^"]*"|'[^']*'|\S+)/gi, "$1<redacted>"]],
  maxBuffer: 64 * 1024 * 1024,
  registryMissing: /E404/,
  // sub-section of `## Unreleased` (lower case) → bump; anything else is `otherBump`
  sectionBump: { breaking: "major", fixed: "patch" },
  otherBump: "minor",
  bumpOrder: ["major", "minor", "patch"],
  zeroMajor: { major: "minor" },
  // the dependency maps of a package.json that can name another released package
  dependencyKeys: ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"],
  subject: (version, mid) => `chore(release): v${version} (${mid})`,
  lockHolder: (mid) => `${RELEASE_HOLDER}${mid}`, // the merge lock's holder while --prepare or --tag runs (multi-milestone rule 20)
  tagPattern: "v[0-9]*.[0-9]*.[0-9]*", // the tags that mark a release
  alsoLabel: "also released", // rule 21: the dry-run line and the release-log suffix
};

const num = (v) => (typeof v === "string" ? v.match(RELEASE.version)?.slice(1).map(Number) : null) ?? null;
const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
const oneLine = (s) => clean(s).trim();
/** First line of a failed call's message; a user name and token inside a URL are hidden. */
const why = (r) => oneLine(String(r.err || r.out || "").split(/\r?\n/).find((l) => l.trim()) ?? `exit ${r.code}`).replace(/\/\/[^/@\s]+@/g, "//***@");
const noCr = (text) => String(text ?? "").replace(/\r\n/g, "\n");

/** Compare two `x.y.z` versions: negative, 0 or positive; `null` when either is not `x.y.z` (callers fail closed). */
export function compareVersions(a, b) {
  const [x, y] = [num(a), num(b)];
  if (!x || !y) return null;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i < 0 ? 0 : x[i] - y[i];
}

/** The runner a real run uses: one process per call, an argument array, no prompts, a time limit. */
export function commandRunner(cwd, { timeoutMs, shell = false, env = process.env } = {}) {
  return (cmd, args) => {
    const r = spawnSync(cmd, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: RELEASE.maxBuffer,
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: shell || (process.platform === "win32" && cmd === "npm"), // a shell runs only for npm on Windows (a .cmd file; its only variable argument is a package name that passed RELEASE.packageName); a release check is a shell command line on purpose (it comes from the tracked saf.config.json at HEAD) but its shell is started by checkrun.mjs, not here
      env: { ...env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
    });
    return { code: r.error ? 127 : (r.status ?? 1), out: r.stdout ?? "", err: r.error ? r.error.message : (r.stderr ?? ""), timedOut: r.error?.code === "ETIMEDOUT" }; // timedOut: this runner's own limit ended the process, not anything the process printed
  };
}

// ── CHANGELOG, release log, the bump ─────────────────────────────────────────

/** `{ unreleased: { <sub-section>: [non-blank lines] }, releases: [version] }` — a missing Unreleased section reads as `{}`. */
export function readChangelog(text, { folding = false } = {}) {
  const sections = new Map();
  const releases = [];
  let inside = false;
  let sub = null;
  for (const line of noCr(text).split("\n")) {
    const h3 = line.match(/^###\s+(.*?)\s*$/);
    const h2 = h3 ? null : line.match(/^##\s+(.*?)\s*$/);
    if (h2) {
      inside = /^\[?unreleased\]?$/i.test(h2[1]);
      sub = null;
      const v = h2[1].match(/^\[?v?(\d+\.\d+\.\d+)\]?/);
      if (v) releases.push(v[1]);
    } else if (inside && h3) {
      sub = h3[1];
      sectionLines(sections, sub, folding);
    } else if (inside && line.trim() && !line.startsWith("# ")) sectionLines(sections, sub ?? "", folding).push(folding ? line : line.trimEnd());
  }
  return { unreleased: Object.fromEntries(sections.values()), releases };
}

// ── changelog fragments (rules 29-35, D-045) ────────────────────────────────

/** Return the lines for a section, keeping its first spelling and order of appearance. */
function sectionLines(sections, name, ignoreCase = true) {
  const key = ignoreCase ? name.toLowerCase() : name;
  if (!sections.has(key)) sections.set(key, [name, []]);
  return sections.get(key)[1];
}

const FRAGMENT_TEXT = {
  outside: "is outside a list",
  heading: "is a heading of another level — only ### <Section> is allowed",
  empty: "is a section with no list line",
  missing: "is missing a section name",
};
const lineProblem = (file, n, kind, line) => `${file} line ${n}: "${oneLine(line).slice(0, 60)}" ${FRAGMENT_TEXT[kind]}`;

/** `{ sections: { <name>: [lines] }, problems }` of one fragment text: `### <Section>` headings, each followed by `- ` list lines (an indented line continues the list item); blank lines are free. */
export function parseFragment(file, text) {
  const sections = new Map();
  const problems = [];
  if (!text.trim()) return { sections: {}, problems: [`${file} line 1: empty fragment`] }; // rule 33
  let name = null;
  let lines = null;
  let item = false; // the last non-blank line was a list line
  let opened = 0; // the line number of the heading of the open section
  const closeSection = () => {
    if (name !== null && !item) problems.push(lineProblem(file, opened, "empty", `### ${name}`));
  };
  noCr(text).split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.trim()) return;
    const h3 = line.match(/^###\s+(\S.*?)\s*$/);
    if (h3) {
      closeSection();
      name = h3[1];
      opened = i + 1;
      lines = sectionLines(sections, name);
      item = false;
    } else if (line === "###") problems.push(lineProblem(file, i + 1, "missing", line));
    else if (/^#{1,6}(\s|$)/.test(line)) problems.push(lineProblem(file, i + 1, "heading", line));
    else if (lines && /^- \S/.test(line)) {
      lines.push(raw);
      item = true;
    } else if (item && /^\s+\S/.test(line)) lines.push(raw);
    else problems.push(lineProblem(file, i + 1, "outside", line));
  });
  closeSection();
  return { sections: Object.fromEntries(sections.values()), problems };
}

function isFragmentPath(file) {
  return posix.dirname(file) === RELEASE.fragments && RELEASE.fragmentFile.test(posix.basename(file));
}

/** The fragments of `root`: `{ fragments: [{ file, text, sections }], problems }` in file-name order; a missing folder reads as none. `problems` name the file and the line. */
export function readFragments(root) {
  let links, names;
  try {
    const here = lstatSync(join(root, RELEASE.fragments), { throwIfNoEntry: false });
    if (!here) return { fragments: [], problems: [] };
    if (!here.isDirectory()) return { fragments: [], problems: [`${RELEASE.fragments} is not a folder`] };
    const io = diskIo(root);
    links = new Set(io.links(RELEASE.fragments));
    const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    names = [...new Set([...io.list(RELEASE.fragments).map((e) => e.name), ...links])].filter((n) => RELEASE.fragmentFile.test(n)).sort(byName);
  } catch (e) {
    return { fragments: [], problems: [`${RELEASE.fragments} could not be inspected: ${oneLine(e.message)}`] };
  }
  const fragments = [];
  const problems = [];
  for (const name of names) {
    const file = `${RELEASE.fragments}/${name}`;
    let bytes;
    try {
      if (links.has(name) || !lstatSync(join(root, file)).isFile()) {
        problems.push(`${file} is not a plain file`);
        continue;
      }
      bytes = readFileSync(join(root, file));
    } catch (e) {
      problems.push(`${file} could not be read: ${oneLine(e.message)}`);
      continue;
    }
    const text = bytes.toString("utf8");
    const parsed = parseFragment(file, text);
    problems.push(...parsed.problems);
    fragments.push({ file, text, bytes, sections: parsed.sections });
  }
  return { fragments, problems };
}

/** `changelog` with the fragment lines added to its Unreleased sections (the Unreleased lines of a name first, then the fragments' in the order given); the input is not changed. */
export function withFragments(changelog, fragments) {
  if (!fragments?.length) return changelog;
  const sections = new Map();
  for (const source of [changelog.unreleased, ...fragments.map((f) => f.sections)]) {
    for (const [name, lines] of Object.entries(source)) {
      const lower = name.toLowerCase();
      const heading = RELEASE.sectionOrder.includes(lower) ? lower[0].toUpperCase() + lower.slice(1) : name;
      sectionLines(sections, heading).push(...lines);
    }
  }
  return { ...changelog, unreleased: Object.fromEntries(sections.values()) };
}

/** Rule 31: `[[name, lines]]` in the order Breaking, Added, Changed, Fixed, then any other name alphabetically; a name with no line is left out and lines under no heading come first. */
export function sectionList(unreleased) {
  const rank = (name) => { const i = RELEASE.sectionOrder.indexOf(name.toLowerCase()); return i < 0 ? RELEASE.sectionOrder.length : i; };
  const named = Object.entries(unreleased).filter(([name, lines]) => name !== "" && lines.length);
  named.sort(([a], [b]) => rank(a) - rank(b) || (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0));
  return [...(unreleased[""]?.length ? [["", unreleased[""]]] : []), ...named];
}

/** The text of one released section of the CHANGELOG (from its heading to the next one), or `null`. */
export function changelogSection(text, version) {
  const lines = noCr(text).split("\n");
  const heading = new RegExp(`^##\\s+\\[?v?${version.replace(/\./g, "\\.")}\\]?(\\s|$)`);
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join("\n").trim();
}

/** `{ bump, reason }` for the Unreleased section (rule 7), or `null` when nothing is there or `current` is not `x.y.z`. */
export function releaseBump(current, changelog) {
  const now = num(current);
  const named = Object.entries(changelog?.unreleased ?? {}).filter(([, lines]) => lines.length).map(([name]) => name);
  if (!now || !named.length) return null;
  const kindOf = (name) => {
    const key = name.trim().toLowerCase();
    return Object.hasOwn(RELEASE.sectionBump, key) ? RELEASE.sectionBump[key] : RELEASE.otherBump;
  };
  const top = RELEASE.bumpOrder.find((k) => named.some((n) => kindOf(n) === k));
  const reason = named.find((n) => kindOf(n) === top);
  return { bump: now[0] === 0 ? (RELEASE.zeroMajor[top] ?? top) : top, reason: oneLine(reason) || "Unreleased" };
}

/** The next version after `current` for the Unreleased section of `changelog`, or `null` (nothing to release). */
export function nextVersion(current, changelog) {
  const r = releaseBump(current, changelog);
  if (!r) return null;
  const [major, minor, patch] = num(current);
  return { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[r.bump];
}

/** One release-log entry (rule 10): `- v<next> · <date> · <M> · gate <short head> · from v<previous> · bump <kind> (<reason>)`. */
export const releaseLogLine = ({ version, date, mid, head, from, bump, reason, also = [] }) =>
  `- v${version} · ${date} · ${mid} · gate ${String(head).slice(0, RELEASE.shortHead)} · from v${from} · bump ${bump} (${reason})${also.length ? ` · ${RELEASE.alsoLabel} ${also.join(", ")}` : ""}`;

const LOG_LINE = new RegExp(String.raw`^- v(\S+) · (\d{4}-\d{2}-\d{2}) · (\S+) · gate (\S+) · from v(\S+) · bump (major|minor|patch) \((.*)\)(?: · ${RELEASE.alsoLabel} (\S+(?:, \S+)*))?$`);
/** The entries of the release log text; lines that are not entries are ignored. */
export function readReleaseLog(text) {
  return noCr(text).split("\n").flatMap((l) => {
    const m = l.trimEnd().match(LOG_LINE);
    return m ? [{ version: m[1], date: m[2], mid: m[3], head: m[4], from: m[5], bump: m[6], reason: m[7], ...(m[8] ? { also: m[8].split(", ") } : {}) }] : [];
  });
}

// ── settings and project facts ───────────────────────────────────────────────

const safeDir = (p) => typeof p === "string" && p.trim() !== "" && !/[\u0000-\u001f\u007f]/.test(p) && !/^([A-Za-z]:)?[\\/]/.test(p) && !p.split(/[\\/]/).includes("..") && !p.startsWith("-");
const asPath = (dir, file) => posix.normalize(`${dir.split("\\").join("/")}/${file}`);

/** The release settings of the config, checked: unusable values are listed in `errors` by name. */
function settings(ctx) {
  const rel = ctx.config.policies.release;
  const branch = ctx.config.policies.protectedBranches[0] ?? RELEASE.fallbackBranch;
  const errors = {};
  if (!RELEASE.branchName.test(branch) || RELEASE.badBranch.test(branch)) errors.branch = `the release branch "${oneLine(branch)}" is not a plain branch name`;
  const badPaths = [...rel.packages, ...rel.versionFiles].filter((p) => !safeDir(p));
  if (badPaths.length) errors.packages = `${badPaths.map(oneLine).join(", ")} is not a folder inside the project`;
  if (!safeDir(rel.ciWorkflow) || /[\\/]/.test(rel.ciWorkflow)) errors.ciWorkflow = `ciWorkflow "${oneLine(rel.ciWorkflow)}" is not a workflow file name`;
  const checks = rel.checks ?? [];
  if (!Array.isArray(checks) || checks.some((c) => typeof c !== "string" || c.trim() === "")) errors.checks = "policies.release.checks must be a list of non-empty command strings";
  return { ...rel, checks: Array.isArray(checks) ? checks : [], branch, errors };
}

const readText = (ctx, file) => {
  const p = join(ctx.root, file);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
const readJson = (ctx, file) => {
  try {
    return JSON.parse(readText(ctx, file));
  } catch {
    return null;
  }
};

/** What the version guard and the plan share: the released packages, their version, the bump and the next version. */
function describe(ctx, step) {
  const s = settings(ctx);
  const problems = [];
  if (s.errors.packages) return { s, problems: [s.errors.packages], packages: [] };
  const packages = s.packages.map((dir) => {
    const file = asPath(dir, "package.json");
    const json = readJson(ctx, file);
    return { dir, file, name: json?.name, version: json?.version, json };
  });
  for (const p of packages) {
    if (!p.json) problems.push(`${p.file} is missing or not valid JSON`);
    else if (!RELEASE.packageName.test(String(p.name))) problems.push(`${p.file} has no usable name`);
    else if (!num(p.version)) problems.push(`${p.file} has no x.y.z version`);
  }
  const versions = [...new Set(packages.map((p) => p.version))];
  if (!problems.length && versions.length > 1) problems.push(`package versions differ: ${packages.map((p) => `${p.name} ${p.version}`).join(" · ")}`);
  const current = problems.length ? null : versions[0];
  let changelogBytes = null;
  try {
    changelogBytes = readFileSync(join(ctx.root, RELEASE.changelog));
  } catch (e) {
    if (e.code !== "ENOENT") problems.push(`${RELEASE.changelog} could not be read: ${oneLine(e.message)}`);
  }
  const changelog = changelogBytes?.toString("utf8") ?? null;
  const found = step === "tag" ? { fragments: [], problems: [] } : readFragments(ctx.root); // the release commit holds no fragment: at the tag step they are not read
  const own = changelog === null ? null : readChangelog(changelog, { folding: found.fragments.length > 0 });
  const parsed = own && withFragments(own, found.fragments);
  let bump = null;
  let next = null;
  if (current && step === "tag") next = current;
  else if (current && parsed && !found.problems.length) {
    bump = releaseBump(current, parsed);
    next = nextVersion(current, parsed);
  }
  return { s, problems, packages, current, changelog, changelogBytes, parsed, own, fragments: found.fragments, fragmentProblems: found.problems, bump, next };
}

const git = (ctx, ...args) => ctx.run("git", args);
const verdict = (id, problems, okText) => ({ id, ok: problems.length === 0, reason: problems.length ? problems.join("; ") : okText });

// ── the guards ───────────────────────────────────────────────────────────────

/** `auto` of saf.config.json as git shows it at `rev`: `{ auto }` or `{ error }`. */
function switchAt(ctx, rev, label = rev) {
  const r = git(ctx, "show", `${rev}:${CONFIG_FILE}`);
  if (r.code !== 0) return { error: `cannot read ${CONFIG_FILE} at ${label} (${why(r)})` };
  try {
    return { auto: JSON.parse(r.out)?.policies?.release?.auto ?? "off" };
  } catch {
    return { error: `${CONFIG_FILE} at ${label} is not valid JSON` };
  }
}

function guardSwitch(ctx, s, fetched) {
  const problems = [];
  const at = (rev, label = rev) => {
    const v = switchAt(ctx, rev, label);
    if (v.error) problems.push(v.error);
    else if (v.auto !== "on") problems.push(`policies.release.auto is "${oneLine(v.auto)}" at ${label}`);
  };
  at("HEAD");
  if (s.errors.checks) problems.push(s.errors.checks);
  if (s.errors.branch) problems.push(s.errors.branch);
  else if (fetched.error) problems.push(`${RELEASE.remote}/${s.branch} not read: ${fetched.error}`);
  else at(fetched.sha, `${RELEASE.remote}/${s.branch}`);
  return verdict("G-switch", problems, `policies.release.auto is on at HEAD and on ${RELEASE.remote}/${s.branch}`);
}

/** The refusal line while a merge or another release holds the merge lock; null when it is free or is the one this run took. */
function foreignLock(ctx) {
  if (lockState(ctx.root).state !== "held") return null;
  if (ctx.lockToken && readLock(lockPath(ctx.root))?.token === ctx.lockToken) return null;
  return lockedWhy(ctx.root);
}

function guardBranch(ctx, s, fetched, plan, step, d, mid) {
  const problems = [];
  const branch = git(ctx, "rev-parse", "--abbrev-ref", "HEAD");
  const here = branch.code === 0 ? branch.out.trim() : `unknown (${why(branch)})`;
  if (here !== s.branch) problems.push(`the branch is ${oneLine(here)}, not ${s.branch}`);
  const status = git(ctx, "--no-optional-locks", "status", "--porcelain");
  if (status.code !== 0) problems.push(`git status failed (${why(status)})`);
  else if (status.out.trim()) problems.push("the worktree is not clean");
  if (plan.error) problems.push(`the plan cannot be read (${plan.error})`);
  else for (const c of activeCards(plan.plan).filter((x) => !plan.plan.evidence.get(x.id)?.lane)) problems.push(`card ${oneLine(c.id)} is in progress`); // a lane card works in its own worktree
  const running = foreignLock(ctx);
  if (running) problems.push(oneLine(running));
  if (fetched.error) problems.push(`fetch failed (${fetched.error})`);
  else if (!s.errors.branch) {
    const head = git(ctx, "rev-parse", "HEAD");
    if (head.code !== 0 || head.out.trim() !== fetched.sha) problems.push(`HEAD is not ${RELEASE.remote}/${s.branch}`);
  }
  if (step === "tag") {
    const subject = git(ctx, "log", "-1", "--format=%s", "HEAD");
    const want = d.current ? RELEASE.subject(d.current, mid) : null;
    if (!want || subject.out.trim() !== want) problems.push(`HEAD is not the release commit${want ? ` "${want}"` : ""}`);
  }
  return verdict("G-branch", problems, `on ${s.branch}, clean, no card in progress, HEAD is ${RELEASE.remote}/${s.branch}${step === "tag" ? ", HEAD is the release commit" : ""}`);
}

function guardMilestone(ctx, s, plan, mid, d) {
  if (plan.error) return verdict("G-milestone", [`the plan cannot be read (${plan.error})`]);
  const p = plan.plan;
  const m = p.milestones.find((x) => x.id === mid);
  if (!m) return verdict("G-milestone", [`${mid} is not a milestone of this plan`]);
  const problems = [];
  if (m.status !== "done") problems.push(`milestone ${mid} is ${oneLine(m.status)}, not done`);
  for (const id of m.cards) if (!isDone(cardStatus(p, id))) problems.push(`card ${oneLine(id)} is not done (${oneLine(cardStatus(p, id))})`);
  const gate = p.gateEvidence.get(mid);
  if (!gate) problems.push(`no gate evidence for ${mid} — run task:verify ${mid}`);
  else {
    for (const g of gateResults(gate).filter((x) => x.pass === false)) problems.push(`gate ${oneLine(g.id)} failed`);
    const head = String(gate.verified?.head ?? "");
    if (!RELEASE.hexHead.test(head)) problems.push(`the gate evidence of ${mid} has no commit — run task:verify ${mid}`);
    else {
      const diff = git(ctx, "diff", "--name-only", "--no-renames", "-z", head, "HEAD", "--");
      if (diff.code !== 0) problems.push(`cannot compare the gate commit with HEAD (${why(diff)}) — run task:verify ${mid}`);
      else {
        const allowed = new Set([RELEASE.changelog, RELEASE.mirror, ...d.packages.map((x) => x.file), ...s.versionFiles.filter(safeDir).map((f) => asPath(".", f))]);
        const other = diff.out.split("\0").filter((f) => f && !allowed.has(f) && !f.startsWith(RELEASE.planDir) && !isFragmentPath(f)); // rule 32: only direct fragments are release files
        if (other.length) problems.push(`${other.map(oneLine).join(", ")} changed since the gate evidence (${head.slice(0, RELEASE.shortHead)}) — run task:verify ${mid} again`);
      }
    }
  }
  return verdict("G-milestone", problems, `${mid} is done, its cards are done, no gate failed, only release files changed since the gate`);
}

/** The versions of `name` on the registry: `{ versions }` or `{ error }`; a package that is not there yet has none. */
function registryVersions(ctx, name) {
  const r = ctx.run("npm", ["view", name, "versions", "--json"]);
  if (r.code !== 0) return RELEASE.registryMissing.test(`${r.err}${r.out}`) ? { versions: [] } : { error: `the registry did not answer for ${name} (${why(r)})` };
  try {
    const v = r.out.trim() ? JSON.parse(r.out) : [];
    return { versions: (Array.isArray(v) ? v : [v]).filter((x) => num(x)) };
  } catch {
    return { error: `the registry answer for ${name} is not JSON` };
  }
}

/** Is the local tag an annotated tag whose commit is HEAD (a --tag whose push failed leaves exactly this)? */
function localTagOnHead(ctx, tag) {
  const kind = git(ctx, "cat-file", "-t", `refs/tags/${tag}`);
  const at = git(ctx, "rev-parse", `refs/tags/${tag}^{commit}`);
  const head = git(ctx, "rev-parse", "HEAD");
  return kind.code === 0 && kind.out.trim() === "tag" && at.code === 0 && head.code === 0 && at.out.trim() === head.out.trim();
}

function guardVersion(ctx, d, step) {
  const problems = [...d.problems, ...(d.fragmentProblems ?? [])];
  if (!problems.length && d.changelog === null) problems.push(`${RELEASE.changelog} is missing`);
  if (!problems.length && step === "prepare" && !d.next) problems.push("Unreleased is empty — nothing to release");
  if (!problems.length && step === "tag" && !d.parsed.releases.includes(d.next)) problems.push(`${RELEASE.changelog} has no section for ${d.next}`);
  if (!problems.length) {
    for (const p of d.packages) {
      const r = registryVersions(ctx, p.name);
      if (r.error) problems.push(r.error);
      else {
        const newer = r.versions.filter((v) => (compareVersions(v, d.next) ?? 1) >= 0);
        if (newer.length) problems.push(`${p.name} ${newer.at(-1)} is on the registry (the new version must be above it)`);
      }
    }
    const tag = `v${d.next}`;
    const local = git(ctx, "tag", "--list", tag);
    if (local.code !== 0) problems.push(`git tag --list failed (${why(local)})`);
    else if (local.out.trim() && !(step === "tag" && localTagOnHead(ctx, tag))) problems.push(`tag ${tag} exists locally${step === "tag" ? " and is not an annotated tag on HEAD" : ""}`);
    const remote = git(ctx, "ls-remote", "--tags", RELEASE.remote, `refs/tags/${tag}`);
    if (remote.code !== 0) problems.push(`the tags of ${RELEASE.remote} could not be read (${why(remote)})`);
    else if (remote.out.trim()) problems.push(`tag ${tag} exists on ${RELEASE.remote}`);
  }
  const ok = step === "tag" ? `v${d.next} is not on the registry or in any tag` : `v${d.current} → v${d.next} (${d.bump?.bump}: ${d.bump?.reason}); the registry and the tags are free`;
  return verdict("G-version", problems, ok);
}

function guardCi(ctx, s) {
  if (s.errors.ciWorkflow) return verdict("G-ci", [s.errors.ciWorkflow]);
  const head = git(ctx, "rev-parse", "HEAD");
  if (head.code !== 0) return verdict("G-ci", [`HEAD is unknown (${why(head)})`]);
  const sha = head.out.trim();
  const short = sha.slice(0, RELEASE.shortHead);
  const list = ctx.run("gh", ["run", "list", "--workflow", s.ciWorkflow, "--commit", sha, "--json", "databaseId,status,conclusion,headSha"]);
  if (list.code !== 0) return verdict("G-ci", [`gh failed (${why(list)})`]);
  let runs;
  try {
    runs = JSON.parse(list.out);
  } catch {
    return verdict("G-ci", ["gh run list did not answer with JSON"]);
  }
  const latest = Array.isArray(runs) ? runs[0] : null;
  if (!latest) return verdict("G-ci", [`no run of ${s.ciWorkflow} for ${short}`]);
  if (!Number.isSafeInteger(latest.databaseId)) return verdict("G-ci", ["gh run list gave no run id"]);
  if (latest.headSha !== sha) return verdict("G-ci", [`gh did not say that run ${latest.databaseId} is for ${short}`]);
  const problems = [];
  if (latest.status !== "completed" || latest.conclusion !== "success") problems.push(`the newest run ${latest.databaseId} is ${oneLine(latest.status)}/${oneLine(latest.conclusion)}, not completed/success`);
  const view = ctx.run("gh", ["run", "view", String(latest.databaseId), "--json", "status,conclusion,headSha,jobs"]);
  let jobs = null;
  try {
    const shown = view.code === 0 ? JSON.parse(view.out) : null;
    jobs = shown?.headSha === sha ? shown.jobs : null;
  } catch {
    jobs = null;
  }
  if (!Array.isArray(jobs) || !jobs.length) problems.push(view.code === 0 ? `run ${latest.databaseId} lists no jobs for ${short}` : `gh failed (${why(view)})`);
  else for (const j of jobs.filter((x) => x?.conclusion !== "success")) problems.push(`job ${oneLine(j?.name)} is ${oneLine(j?.conclusion || j?.status)}`);
  return verdict("G-ci", problems, `run ${latest.databaseId} of ${s.ciWorkflow} for ${short} succeeded in all ${jobs?.length} jobs`);
}

function guardLog(ctx, d, mid) {
  const found = readReleaseLog(readText(ctx, RELEASE_LOG) ?? "").find((e) => e.version === d.next && e.mid === mid);
  return verdict("G-log", found ? [] : [`${RELEASE_LOG} has no entry for v${d.next} (${mid}) — run --prepare first`], `${RELEASE_LOG} has the entry for v${d.next}`);
}

/** The step the dry run looks at: `tag` when HEAD is already the release commit of the package version, else `prepare`. */
export function chooseStep(ctx, mid) {
  return stepForVersion(ctx, mid, describe(ctx, "tag").current);
}

function stepForVersion(ctx, mid, current) {
  const subject = git(ctx, "log", "-1", "--format=%s", "HEAD");
  return current && subject.code === 0 && subject.out.trim() === RELEASE.subject(current, mid) ? "tag" : "prepare";
}

/** Every guard of the step as `[{ id, ok, reason }]` — rules 4-9. Reads only; a failed read fails its guard. */
export function releaseGuards(ctx, mid, { step = "prepare" } = {}) {
  return checkRelease(ctx, mid, step).guards;
}

function checkRelease(ctx, mid, step) {
  const s = settings(ctx);
  let fetched = { error: s.errors.branch };
  if (!s.errors.branch) {
    const r = git(ctx, "fetch", "--quiet", RELEASE.remote, `refs/heads/${s.branch}`); // the full ref name: a tag called like the branch would win over a bare name
    const sha = r.code === 0 ? git(ctx, "rev-parse", "FETCH_HEAD^{commit}") : r; // the commit this fetch brought, not a remote-tracking ref a narrow refspec may leave stale
    if (r.code !== 0) fetched = { error: why(r) };
    else fetched = sha.code === 0 && RELEASE.fullSha.test(sha.out.trim()) ? { sha: sha.out.trim() } : { error: `FETCH_HEAD is not a commit (${why(sha)})` };
  }
  let plan;
  try {
    plan = { plan: loadPlan(ctx.root, ctx.config) };
  } catch (e) {
    plan = { error: oneLine(e?.message) };
  }
  const d = describe(ctx, step);
  const guards = [guardSwitch(ctx, s, fetched), guardBranch(ctx, s, fetched, plan, step, d, mid), guardMilestone(ctx, s, plan, mid, d), guardVersion(ctx, d, step), guardCi(ctx, s)]; // G-ci reads HEAD: the commit the release starts from (prepare, rule 28) or the release commit (tag)
  if (step === "tag") guards.push(guardLog(ctx, d, mid));
  return { guards, description: d };
}

const PUSH_SAFE = "--no-follow-tags"; // a push of a branch must never carry a tag along
/** Every printed line: no control character from a CHANGELOG heading, a config path or a log field reaches the terminal (the indent stays). */
const printer = (write) => (line) => write(clean(line));

/**
 * Rule 21: the ids of cards of milestones other than `mid` whose id appears in a commit subject between the previous release tag and HEAD
 * (at the tag step the release commit is left out). No previous tag, an unreadable plan or no such card → an empty list.
 */
export function alsoReleased(ctx, mid, step = "prepare") {
  let cards;
  try {
    cards = [...loadPlan(ctx.root, ctx.config).cards.values()].filter((c) => c.milestone !== mid).map((c) => c.id);
  } catch {
    return [];
  }
  if (!cards.length) return [];
  const tag = git(ctx, "describe", "--tags", "--abbrev=0", "--match", RELEASE.tagPattern, step === "tag" ? "HEAD^" : "HEAD");
  if (tag.code !== 0 || !tag.out.trim()) return [];
  const log = git(ctx, "log", "--format=%s", `${tag.out.trim()}..HEAD`);
  if (log.code !== 0) return [];
  const subjects = noCr(log.out).split("\n");
  return cards.filter((id) => subjects.some((l) => new RegExp(`(^|[^\\w-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(l))).sort();
}

// ── the plan ─────────────────────────────────────────────────────────────────

const foldLine = (fragments) => `fold ${fragments.length} changelog fragment${fragments.length === 1 ? "" : "s"} into the new section and delete ${fragments.length === 1 ? "it" : "them"}: ${fragments.map((f) => f.file).join(", ")}`;

/** The version and what each step would do, as text; `null` when there is no version to plan. At the tag step `prepare` is empty and `done` says what --prepare already did. */
export function planRelease(ctx, mid, { step = "prepare" } = {}) {
  return makeReleasePlan(ctx, mid, step, describe(ctx, step));
}

function makeReleasePlan(ctx, mid, step, d) {
  if (!d.next) return null;
  const date = (ctx.now?.() ?? new Date()).toISOString().slice(0, 10);
  const names = d.packages.map((p) => p.name);
  const gate = readJson(ctx, `${RELEASE.evidenceDir}${mid}.json`)?.verified?.head;
  const bump = d.bump ?? { bump: "none", reason: "the version in package.json" };
  const also = alsoReleased(ctx, mid, step);
  const line = releaseLogLine({ version: d.next, date, mid, head: typeof gate === "string" ? gate : "", from: d.current, bump: bump.bump, reason: bump.reason, also });
  const entry = readReleaseLog(readText(ctx, RELEASE_LOG) ?? "").find((e) => e.version === d.next && e.mid === mid);
  const done = step === "tag" ? (entry ? releaseLogLine(entry) : `${RELEASE.subject(d.next, mid)} (no entry in ${RELEASE_LOG})`) : null;
  const prepare = step === "tag" ? [] : [
    ...d.packages.map((p) => `set version ${d.next} in ${p.file}`),
    ...d.packages.flatMap((p) => names.filter((n) => n !== p.name && RELEASE.dependencyKeys.some((k) => p.json?.[k]?.[n] !== undefined)).map((n) => `set ${n} to ${d.next} in ${p.file}`)),
    ...d.s.versionFiles.map((f) => `set version ${d.next} in ${f}`),
    `rename "## Unreleased" to "## ${d.next} — ${date}" in ${RELEASE.changelog} and add a new empty "## Unreleased" above it`,
    ...(d.fragments.length ? [foldLine(d.fragments), "reorder sections in Unreleased when folding fragments (blank lines and comments may be discarded)"] : []),
    `append to ${RELEASE_LOG}: ${line}`,
    ...d.s.checks.map((c) => `run release check: ${oneLine(c)}`),
    `git commit those files as "${RELEASE.subject(d.next, mid)}"`,
    `git push ${PUSH_SAFE} ${RELEASE.remote} <the release commit>:refs/heads/${d.s.branch}`,
  ];
  const tag = [`git tag -a v${d.next} on HEAD (message: the ${RELEASE.changelog} section of ${d.next})`, `git push ${PUSH_SAFE} ${RELEASE.remote} refs/tags/v${d.next}`];
  return { version: d.next, previous: d.current, bump: bump.bump, reason: bump.reason, also, step, prepare, done, tag };
}

/** `task:release <M>` without a step flag: print every guard of the next step and the plan, change nothing. Returns the exit code (0 all hold · 1 one failed). */
export function runRelease(ctx, mid, { step, out: write }) {
  const at = step ?? chooseStep(ctx, mid);
  const out = printer(write);
  out(`task:release ${mid} — dry run, nothing is written (next step: ${at === "tag" ? "--tag" : "--prepare"})`);
  const { guards, description } = checkRelease(ctx, mid, at);
  for (const g of guards) out(`${g.ok ? "✓" : "✗"} ${g.id} — ${g.reason}`);
  const plan = makeReleasePlan(ctx, mid, at, description);
  if (plan) {
    out(at === "tag" ? `version: v${plan.version} (the release commit)` : `version: v${plan.previous} → v${plan.version} (${plan.bump}: ${plan.reason})`);
    if (plan.also.length) out(`${RELEASE.alsoLabel}: ${plan.also.join(", ")} (cards of other milestones in the commits since the last release tag)`);
    if (at === "tag") out(`--prepare already done: ${plan.done}`);
    else {
      out("--prepare would:");
      plan.prepare.forEach((a) => out(`  - ${a}`));
    }
    out("--tag would (after the CI run of the release commit is green):");
    plan.tag.forEach((a) => out(`  - ${a}`));
  }
  const failed = guards.filter((g) => !g.ok);
  out(failed.length ? `✗ ${failed.length} guard(s) failed — nothing was changed` : "✓ every guard holds — nothing was changed");
  return failed.length ? 1 : 0;
}

// ── --prepare and --tag: the steps that change the outside world ─────────────

/** The absolute path of a planned release file: inside the project (links resolved), not itself a link. Throws a plain message. */
function plannedPath(ctx, file, planned) {
  if (!planned.has(file)) throw new Error(`refusing to write ${oneLine(file)}: it is not one of the release files`);
  const abs = join(ctx.root, file);
  const inside = relative(realpathSync(ctx.root), realpathSync(dirname(abs)));
  if (/^\.\.([\\/]|$)/.test(inside) || /^([A-Za-z]:)?[\\/]/.test(inside)) throw new Error(`${oneLine(file)} is outside the project (a linked folder)`);
  if (lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${oneLine(file)} is a symbolic link`); // lstat, not existsSync: a dangling link must be seen too
  return abs;
}

/** The one place a file is written; a file that is not there yet is created exclusively (never through something that appeared meanwhile). */
function putFile(ctx, file, data, planned) {
  const abs = plannedPath(ctx, file, planned);
  writeFileSync(abs, data, { flag: lstatSync(abs, { throwIfNoEntry: false }) ? "w" : "wx" });
}

/** The one place a release file is removed (a folded fragment, or a file that did not exist before the run). */
function dropFile(ctx, file, planned) {
  rmSync(plannedPath(ctx, file, planned));
}

/** Put the named files back byte for byte (`bytes` null = the file did not exist). Never throws: returns the files it could not put back. */
function restore(ctx, files, touched) {
  const failed = [];
  for (const file of touched) {
    try {
      const f = files.get(file);
      if (f.bytes !== null) putFile(ctx, file, f.bytes, files);
      else if (lstatSync(join(ctx.root, file), { throwIfNoEntry: false })) dropFile(ctx, file, files);
    } catch {
      failed.push(file);
    }
  }
  return failed;
}

const eolOf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");

/** A package.json with the new version and the exact new version for its dependencies on the other released packages; layout (indent, line ends, final newline) kept. */
function bumpedPackage(text, own, names, next) {
  const json = JSON.parse(text);
  json.version = next;
  for (const key of RELEASE.dependencyKeys) for (const n of names) if (n !== own && json[key] && Object.hasOwn(json[key], n)) json[key][n] = next;
  const indent = text.match(/^([ \t]+)"/m)?.[1] ?? 2;
  const eol = eolOf(text);
  return JSON.stringify(json, null, indent).replace(/\n/g, eol) + (/\n$/.test(text) ? eol : "");
}

/** The files --prepare changes: `Map<path, { before, after }>` and the reasons it cannot (nothing is written here). */
function releaseFiles(ctx, mid, d, date) {
  const files = new Map();
  const problems = [];
  const names = d.packages.map((p) => p.name);
  for (const p of d.packages) files.set(p.file, { before: readText(ctx, p.file), after: null });
  for (const p of d.packages) {
    try {
      files.get(p.file).after = bumpedPackage(files.get(p.file).before, p.name, names, d.next);
    } catch {
      problems.push(`${p.file} could not be rewritten`);
    }
  }
  for (const v of d.s.versionFiles) {
    const file = asPath(".", v);
    const before = readText(ctx, file);
    if (before === null) problems.push(`${file} is missing`);
    else if (before.trim() !== d.current) problems.push(`${file} holds "${oneLine(before)}", not ${d.current}`);
    else files.set(file, { before, after: `${d.next}${/\n$/.test(before) ? eolOf(before) : ""}` });
  }
  const lines = d.changelog.split(/(?<=\n)/);
  const at = lines.findIndex((l) => /^##\s+\[?unreleased\]?\s*$/i.test(l));
  if (at < 0) problems.push(`${RELEASE.changelog} has no "## Unreleased" heading`);
  else {
    const eol = lines[at].match(/\r?\n$/)?.[0] ?? eolOf(d.changelog);
    if (!d.fragments.length) lines[at] = `## Unreleased${eol}${eol}## ${d.next} — ${date}${eol}`;
    else {
      // rule 31: the section is written from the Unreleased lines and the fragment lines together
      const end = lines.findIndex((l, i) => i > at && /^##\s/.test(l));
      const body = sectionList(d.parsed.unreleased).map(([name, ls]) => `${name === "" ? "" : `### ${name}${eol}${eol}`}${ls.join(eol)}${eol}`).join(eol);
      lines.splice(at, (end < 0 ? lines.length : end) - at, `## Unreleased${eol}${eol}## ${d.next} — ${date}${eol}${eol}${body}${end < 0 ? "" : eol}`);
    }
    files.set(RELEASE.changelog, { before: d.changelog, after: lines.join(""), validated: d.changelogBytes });
    for (const f of d.fragments) files.set(f.file, { before: f.text, after: null, remove: true, validated: f.bytes }); // deleted in the release commit; restored byte for byte by `restore`
  }
  const gate = readJson(ctx, `${RELEASE.evidenceDir}${mid}.json`)?.verified?.head;
  const entry = releaseLogLine({ version: d.next, date, mid, head: oneLine(gate), from: d.current, bump: d.bump.bump, reason: oneLine(d.bump.reason), also: alsoReleased(ctx, mid, "prepare") });
  if (readReleaseLog(entry).length !== 1) problems.push("the release-log line could not be built from this milestone");
  const log = readText(ctx, RELEASE_LOG);
  const eol = log === null ? "\n" : eolOf(log);
  files.set(RELEASE_LOG, { before: log, after: `${log === null ? RELEASE.logHeader : log + (/\n$/.test(log) ? "" : eol)}${entry}${eol}` });
  // Capture rollback bytes before the first change. The changelog and fragments must still match the inputs used by G-version.
  for (const [file, f] of files) {
    try {
      const path = join(ctx.root, file);
      f.bytes = f.validated || existsSync(path) ? readFileSync(path) : null;
      if (f.validated && !f.bytes.equals(f.validated)) problems.push(`G-version — ${file} changed after validation`);
    } catch (e) {
      problems.push(`G-version — ${file} could not be read for rollback: ${oneLine(e.message)}`);
    }
  }
  return { files, problems };
}

/** Run one git command and print it first (rule 13). */
const gitw = (ctx, out, ...args) => {
  out(`$ git ${args.map((a) => oneLine(a)).join(" ")}`);
  return git(ctx, ...args);
};

/** The opening lines of --prepare and --tag: what runs, then every guard. Returns the guards. */
function showGuards(ctx, out, mid, step) {
  out(`task:release ${mid} --${step} — guards first, then the change`);
  const result = checkRelease(ctx, mid, step);
  for (const g of result.guards) out(`${g.ok ? "✓" : "✗"} ${g.id} — ${g.reason}`);
  return result;
}
const stopLine = (guards) => `✗ ${guards.filter((g) => !g.ok).length} guard(s) failed — nothing was changed`;

/** Secret values (of secret-looking env vars) and secret shapes replaced before a line is printed. */
function hideSecrets(text, env) {
  let t = String(text);
  const values = Object.entries(env).filter(([k, v]) => v && RELEASE.secretEnvName.test(k)).flatMap(([k, v]) => String(v).split(/\r?\n/).map((x) => x.trim()).concat(String(v)).filter((x) => x.length >= RELEASE.minSecret).map((x) => [k, x]));
  values.sort((a, b) => b[1].length - a[1].length);
  for (const [k, v] of values) t = t.split(v).join(`<$${k}>`);
  for (const [re, to] of RELEASE.secretShapes) t = t.replace(re, to);
  return t;
}

/** Rule 23: run each release check in order, printing `$ <command>`; returns `{ command, code, stopped }` of the first one that fails (a timeout or a command that did not start has a non-zero code; `stopped` = the supervisor was interrupted), else `null`. */
function runChecks(ctx, out, checks) {
  for (const command of checks) {
    out(`$ ${oneLine(command)}`);
    const limit = ctx.config.workflow?.commandTimeoutMs;
    const supervisor = [join(SAF_DIR, "lib", "checkrun.mjs"), command, String(limit ?? 0)]; // the supervisor owns the shell and the time limit; this spawnSync limit is only a backstop
    const r = commandRunner(ctx.root, { timeoutMs: limit ? limit + RELEASE.checkGraceMs : undefined, env: ctx.env ?? process.env })(process.execPath, supervisor);
    if (r.code === 0) continue;
    // The exit code is the channel: only the supervisor exits 124 / 130 / 143 (a check's own such code becomes 1), and `timedOut` is the backstop limit of this runner; nothing a check prints decides it.
    const timedOut = r.code === RELEASE.timeoutExit || r.timedOut === true;
    const signal = RELEASE.interruptExits[r.code];
    const lines = `${r.out}${r.timedOut ? "" : r.err}`.split(/\r?\n/).filter((l) => l.trim());
    const mark = lines.lastIndexOf(RELEASE.checkTimeoutMarker);
    if (timedOut && r.code === RELEASE.timeoutExit && mark >= 0) lines.splice(mark, 1); // the supervisor's own last line; any line of the check stays
    if (timedOut) lines.push(`<stopped: exceeded ${(limit ?? 0) / 1000}s>`);
    else if (signal) lines.push(`<stopped: interrupted by ${signal}>`);
    lines.slice(-RELEASE.checkTail).forEach((l) => out(hideSecrets(l, ctx.env ?? process.env)));
    return { command, code: timedOut ? RELEASE.timeoutExit : r.code, stopped: Boolean(signal) && !timedOut };
  }
  return null;
}

/** What a person does after a rejected push or a release commit that never reached origin (pulling alone does not help: the version is then already bumped). */
const NEXT_AFTER_REJECTED = "reset the local commit, pull, then run --prepare again — or rebase it onto origin and push it yourself, then run --tag";

/** Multi-milestone rule 20: run `fn(ctx)` while this release holds the merge lock (`release <M>`); every way out, a throw too, releases it. A held lock → exit 1, nothing changed. */
function withReleaseLock(ctx, mid, out, fn) {
  let held;
  try {
    held = takeMergeLock(ctx.root, RELEASE.lockHolder(mid));
  } catch (e) {
    if (!(e instanceof MergeLockHeld)) throw e;
    return out(`✗ ${e.message} — nothing was changed: wait for it to finish, then run this again`), 1;
  }
  try {
    if (held.tookOver) out(`stale merge lock of ${oneLine(held.tookOver.card)} (started ${oneLine(held.tookOver.at)}, process ${held.tookOver.pid} is not running) — taken over`);
    return fn({ ...ctx, lockToken: held.token });
  } finally {
    held.release();
  }
}

/** `task:release <M> --prepare` (rule 10). Returns the exit code: 0 pushed · 1 a guard failed, a step failed (and was undone) or the push did not go through · 2 not a milestone id. */
export function prepareRelease(ctx, mid, { out: write }) {
  const out = printer(write);
  if (!RELEASE.milestoneId.test(String(mid))) return out(`✗ "${oneLine(mid)}" is not a milestone id`), 2;
  return withReleaseLock(ctx, mid, out, (held) => prepareLocked(held, mid, out));
}

function prepareLocked(ctx, mid, out) {
  const before = git(ctx, "rev-parse", "HEAD");
  const { guards, description: d } = showGuards(ctx, out, mid, "prepare");
  if (stepForVersion(ctx, mid, d.current) === "tag") {
    out(`✗ HEAD is already the release commit "${RELEASE.subject(d.current, mid)}" — there is nothing to prepare: run --tag once CI is green on it (if its push was rejected: ${NEXT_AFTER_REJECTED})`);
    return 1;
  }
  if (guards.some((g) => !g.ok)) return out(stopLine(guards)), 1;
  const now = git(ctx, "rev-parse", "HEAD");
  const base = now.out.trim(); // the commit every guard looked at: the release commit must sit directly on it
  if (before.code !== 0 || now.code !== 0 || before.out.trim() !== base || !RELEASE.fullSha.test(base)) return out("✗ HEAD moved while the guards ran — nothing was changed; run it again"), 1;
  const date = (ctx.now?.() ?? new Date()).toISOString().slice(0, 10);
  const { files, problems } = releaseFiles(ctx, mid, d, date);
  try {
    for (const file of files.keys()) plannedPath(ctx, file, files); // every path is checked before the first byte is written
  } catch (e) {
    problems.push(oneLine(e?.message));
  }
  if (problems.length) {
    problems.forEach((p) => out(`✗ ${p}`));
    return out("✗ nothing was changed"), 1;
  }
  if (d.fragments.length) out(foldLine(d.fragments));
  const paths = [...files.keys()];
  const touched = [];
  const undo = (reason, staged = "") => {
    const left = restore(ctx, files, touched);
    const trouble = [left.length ? `could not put back: ${left.join(", ")}` : "", staged].filter(Boolean);
    return out(`✗ ${reason} — ${trouble.length ? trouble.join("; ") : "every file is back as it was"}; nothing was committed or pushed`), 1;
  };
  try {
    for (const [file, f] of files) {
      touched.push(file);
      if (f.remove) dropFile(ctx, file, files);
      else putFile(ctx, file, f.after, files);
    }
  } catch (e) {
    return undo(oneLine(e?.message));
  }
  const failedCheck = runChecks(ctx, out, d.s.checks);
  if (failedCheck) return undo(`release check ${failedCheck.stopped ? "stopped" : "failed"}: ${oneLine(failedCheck.command)} (exit ${failedCheck.code})`);
  const failed = (what, r) => {
    if (git(ctx, "rev-parse", "HEAD").out.trim() !== base) {
      // git made the commit although it reported a failure (a hook after the commit): never write over it, never say it was not made
      out(`✗ ${what} reported a failure (${why(r)}) but the release commit exists in your local ${d.s.branch} — nothing was pushed and no file was touched: a person decides (${NEXT_AFTER_REJECTED})`);
      return 1;
    }
    const reset = gitw(ctx, out, "--literal-pathspecs", "reset", "-q", "--", ...paths); // unstage what git add took
    return undo(`${what} failed (${why(r)})`, reset.code === 0 ? "" : `still staged: ${paths.join(", ")} (the reset failed: ${why(reset)})`);
  };
  const added = gitw(ctx, out, "--literal-pathspecs", "add", "--", ...paths);
  if (added.code !== 0) return failed("git add", added);
  const made = gitw(ctx, out, "--literal-pathspecs", "commit", "-q", "-m", RELEASE.subject(d.next, mid), "--", ...paths);
  if (made.code !== 0) return failed("git commit", made);
  const branch = d.s.branch;
  const release = git(ctx, "rev-parse", "HEAD").out.trim();
  const parent = git(ctx, "rev-parse", "HEAD^");
  if (!RELEASE.fullSha.test(release) || parent.code !== 0 || parent.out.trim() !== base) {
    out(`✗ another commit landed while the release commit was made (it does not sit directly on ${base.slice(0, RELEASE.shortHead)}) — nothing was pushed; the release commit stays in your local ${branch}: a person decides (${NEXT_AFTER_REJECTED})`);
    return 1;
  }
  const pushed = gitw(ctx, out, "push", PUSH_SAFE, RELEASE.remote, `${release}:refs/heads/${branch}`);
  if (pushed.code !== 0) {
    out(`✗ the push was rejected or failed (${why(pushed)}) — the release commit stays in your local ${branch}; SAF never rewrites history or forces a push. To go on: ${NEXT_AFTER_REJECTED}`);
    return 1;
  }
  const remote = gitw(ctx, out, "ls-remote", RELEASE.remote, `refs/heads/${branch}`);
  if (remote.code !== 0 || remote.out.split(/\s/)[0] !== release) return out(`✗ the push went through but ${RELEASE.remote} does not show the release commit (${why(remote)})`), 1;
  out(`✓ v${d.next} is committed and pushed to ${RELEASE.remote}/${branch} (${release.slice(0, RELEASE.shortHead)}) — next: wait until every CI job is green on it, then --tag`);
  return 0;
}

/** The CHANGELOG section as a tag message: line ends kept, other control characters replaced. */
const tagMessage = (section) => noCr(section).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ");

/** `task:release <M> --tag` (rule 11). Returns the exit code: 0 tag pushed · 1 a guard failed or the push did not go through · 2 not a milestone id. */
export function tagRelease(ctx, mid, { out: write }) {
  const out = printer(write);
  if (!RELEASE.milestoneId.test(String(mid))) return out(`✗ "${oneLine(mid)}" is not a milestone id`), 2;
  return withReleaseLock(ctx, mid, out, (held) => tagLocked(held, mid, out));
}

function tagLocked(ctx, mid, out) {
  const before = git(ctx, "rev-parse", "HEAD");
  const { guards } = showGuards(ctx, out, mid, "tag"); // includes G-ci: the CI run of this exact commit, read just now
  if (guards.some((g) => !g.ok)) return out(stopLine(guards)), 1;
  const now = git(ctx, "rev-parse", "HEAD");
  const sha = now.out.trim();
  if (before.code !== 0 || now.code !== 0 || before.out.trim() !== sha || !RELEASE.fullSha.test(sha)) return out("✗ HEAD moved while the guards ran — nothing was changed; run it again"), 1;
  const d = describe(ctx, "tag");
  const tag = `v${d.next}`;
  const section = RELEASE.version.test(String(d.next)) ? changelogSection(d.changelog, d.next) : null;
  if (!section) return out(`✗ ${RELEASE.changelog} has no section for ${oneLine(d.next)} — nothing was changed`), 1;
  if (git(ctx, "tag", "--list", tag).out.trim()) out(`${tag} already exists here as an annotated tag on this commit — it is pushed as it is`);
  else {
    const made = gitw(ctx, out, "tag", "-a", tag, "--cleanup=whitespace", "-m", tagMessage(section), sha);
    if (made.code !== 0) return out(`✗ git tag failed (${why(made)}) — nothing was pushed`), 1;
  }
  const pushed = gitw(ctx, out, "push", PUSH_SAFE, RELEASE.remote, `refs/tags/${tag}`);
  if (pushed.code !== 0) {
    out(`✗ the tag push failed (${why(pushed)}) — the tag stays in your local repository (SAF never moves or deletes a tag); run --tag again to retry the push`);
    return 1;
  }
  const remote = gitw(ctx, out, "ls-remote", "--tags", RELEASE.remote, `refs/tags/${tag}`, `refs/tags/${tag}^{}`);
  const seen = new Map(remote.out.split("\n").map((l) => l.split("\t")).filter((x) => x.length === 2).map(([id, ref]) => [ref.trim(), id.trim()]));
  if (remote.code !== 0 || !seen.has(`refs/tags/${tag}`) || seen.get(`refs/tags/${tag}^{}`) !== sha) return out(`✗ the push went through but ${RELEASE.remote} does not show ${tag} pointing at the release commit (${why(remote)})`), 1;
  out(`✓ ${tag} is on ${RELEASE.remote} (${sha.slice(0, RELEASE.shortHead)}) — the release workflow takes it from here`);
  return 0;
}
