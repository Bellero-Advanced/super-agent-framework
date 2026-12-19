import { createHash } from "node:crypto";
import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, opendirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_SKILLS, SKILL_PACKS } from "./config.mjs";
import { frontmatter } from "./markdown.mjs";
import { parseYaml } from "./yaml.mjs";

/**
 * Skill packs from other repositories (docs/specs/skill-packs.md). A pack is third-party text that agents will follow, so
 * this file only READS: it never writes, never executes, never imports and never fetches anything from a pack. Files are
 * looked at with `lstat` (a symbolic link is a problem, never followed), each installed file is opened once without following
 * a link and its open handle is checked with `fstat`, and only regular `.md` files inside a listed skill folder are ever read. Everything a pack supplies that is printed passes through `safe()` first.
 */

/** Data, not logic: every limit and pattern in one table. */
export const PACK_LIMITS = {
  files: 200, // installed files in the whole pack
  bytes: 1024 * 1024, // total size of the installed files
  fileBytes: 256 * 1024, // one installed file
  manifestBytes: 64 * 1024, // saf-pack.json
  entries: 2000, // every file and folder looked at (refused ones too), so a huge tree is not walked to the end
  depth: 8, // folder levels below the pack folder
  skills: 50,
  text: 300, // longest pack-supplied text printed (description, version)
  tools: 50, // asked tools per skill: more is a problem, never a silent cut
  toolChars: 100, // one asked tool: longer is a problem, never a silent cut
};

/** The longest pack or skill name; `PACK.namePattern` is built from it. */
const NAME_CHARS = 64;

export const PACK = {
  nameChars: NAME_CHARS,
  manifest: "saf-pack.json",
  skillsDir: "skills",
  skillFile: "SKILL.md",
  extension: ".md",
  /** skill names, pack names and each folder or file name of an installed path */
  namePattern: new RegExp(`^[a-z0-9][a-z0-9-]{0,${NAME_CHARS - 1}}$`),
  segmentPattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/,
  windowsReserved: /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,
  vcsFolder: ".git", // listed as refused, never walked
  ownSkillsFolder: [".claude", "skills"], // a pack inside this folder would install over itself
  /** frontmatter keys a pack skill may use; the rest (hooks, shell, model, context, agent …) can run or redirect things */
  frontmatterKeys: ["name", "description", "when_to_use", "argument-hint", "disable-model-invocation", "user-invocable", "allowed-tools", "license", "metadata", "version"],
  reserved: ["saf-setup"],
  /** where the open flag does not exist (Windows) the `lstat` before and the `fstat` after the open must agree instead */
  noFollow: fsConstants.O_NOFOLLOW ?? 0,
  unprintable: /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu,
};

const M = {
  noManifest: (p) => `${p} is not a skill pack: there is no ${PACK.manifest} in it`,
  badManifest: (why) => `${PACK.manifest} ${why}`,
  symlink: (p) => `${p} is a symbolic link — a pack may not contain one`,
  notRegular: (p) => `${p} is neither a file nor a folder`,
  tooMany: (what, n) => `the pack has more than ${n} ${what}`,
  tooBig: (p, n) => `${p} is larger than ${n} bytes`,
  tooDeep: (p) => `${p} is nested deeper than ${PACK_LIMITS.depth} folders`,
  noSkillFolder: (s) => `skill "${s}" has no folder ${PACK.skillsDir}/${s}/`,
  noSkillFile: (s) => `skill "${s}" has no ${PACK.skillsDir}/${s}/${PACK.skillFile}`,
  notText: (p) => `${p} is not plain UTF-8 text`,
  noFrontmatter: (p) => `${p} has no frontmatter`,
  badFrontmatter: (p, why) => `${p} frontmatter cannot be read (${why})`,
  nameMismatch: (p, folder) => `${p} frontmatter name is not "${folder}" (the folder name)`,
  noDescription: (p) => `${p} frontmatter has no description`,
  keyNotAllowed: (p, k) => `${p} frontmatter key "${k}" is not allowed in a pack skill`,
  badTools: (p) => `${p} frontmatter "allowed-tools" must be text or a list of text`,
  tooManyTools: (p, n) => `${p} asks for more than ${n} tools`,
  longTool: (p, n) => `${p} asks for a tool whose name is longer than ${n} characters`,
  clash: (name, with_) => `skill "${name}" clashes with ${with_}`,
  packTaken: (n) => `pack name "${n}" is already used by another pack`,
  packNameIsSkill: (n) => `pack name "${n}" is already used by a skill of an earlier pack`,
  insideClaude: (p) => `${p} is inside ${PACK.ownSkillsFolder[0]}/ (or is that folder) — SAF writes its skills, agents, commands and rules there; keep a pack outside it`,
  caseClash: (p) => `${p} differs from another file only by upper and lower case`,
  changedWhileRead: (p) => `${p} changed while it was being read`,
  insideSkills: (p) => `${p} is inside ${PACK.ownSkillsFolder.join("/")}/ — installing it would copy it over itself`,
  refusedNotListed: "not inside the folder of a listed skill",
  refusedNotMd: "not a Markdown (.md) file",
  refusedName: "its name uses characters or a name a pack file may not have",
  refusedVcs: "version-control data, not looked at",
  refusedSize: "too large to install",
};

/** Text from a pack made safe to print: control characters (terminal escapes), line breaks and hidden direction marks become `?`/space, and it is cut short. */
export function safe(value, max = PACK_LIMITS.text) {
  const text = String(value ?? "").replace(/\s+/g, " ").replace(PACK.unprintable, "?").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const noCr = (s) => s.replace(/\r\n/g, "\n");
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const goodSegments = (rel) => rel.split("/").every((s) => PACK.segmentPattern.test(s) && !PACK.windowsReserved.test(s) && !s.includes(".."));

/**
 * Asked tools: a list of text, or text separated by commas or spaces outside parentheses (`Bash(git add:*)` stays one tool).
 * Every tool is listed as written: any other shape, too many tools or a too long tool is a problem, never a silent cut.
 */
function toolsOf(value, file) {
  if (value === undefined) return { tools: [], problems: [] };
  const items = Array.isArray(value) ? value : typeof value === "string" ? splitTools(value) : null;
  if (!items || items.some((t) => typeof t !== "string")) return { tools: [], problems: [M.badTools(file)] };
  const tools = items.map((t) => t.trim()).filter(Boolean);
  if (tools.length > PACK_LIMITS.tools) return { tools: [], problems: [M.tooManyTools(file, PACK_LIMITS.tools)] };
  if (tools.some((t) => t.length > PACK_LIMITS.toolChars)) return { tools: [], problems: [M.longTool(file, PACK_LIMITS.toolChars)] };
  return { tools: tools.map((t) => safe(t, PACK_LIMITS.toolChars)), problems: [] };
}
function splitTools(text) {
  const out = [];
  let cur = "";
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === "," || /\s/.test(ch))) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Every entry below `dir` (relative POSIX paths), by `lstat` only; stops once the entry budget is spent. */
function walk(root, problems, copying = false) {
  const found = [];
  let spent = 0;
  const visit = (rel, depth) => {
    const names = [];
    let handle;
    try {
      handle = opendirSync(rel ? join(root, ...rel.split("/")) : root);
      for (let e = handle.readSync(); e; e = handle.readSync()) {
        if (++spent > PACK_LIMITS.entries) break;
        names.push(e.name);
      }
    } catch {
      problems.push(`${safe(rel) || "the pack folder"} cannot be read`);
    } finally {
      handle?.closeSync();
    }
    if (spent > PACK_LIMITS.entries) return;
    for (const name of names.sort()) {
      const path = rel ? `${rel}/${name}` : name;
      let st;
      try {
        st = lstatSync(join(root, ...path.split("/")));
      } catch {
        problems.push(`${safe(path)} cannot be read`);
        continue;
      }
      if (copying && name.toLowerCase() === PACK.vcsFolder) problems.push(`${safe(path)} is Git metadata`);
      else if (st.isSymbolicLink()) problems.push(M.symlink(safe(path)));
      else if (st.isDirectory()) {
        if (!rel && name === PACK.vcsFolder) found.push({ path, kind: "vcs" });
        else if (depth >= PACK_LIMITS.depth) problems.push(M.tooDeep(safe(path)));
        else visit(path, depth + 1);
      } else if (st.isFile()) found.push({ path, kind: "file", size: st.size });
      else problems.push(M.notRegular(safe(path)));
    }
  };
  visit("", 0);
  if (spent > PACK_LIMITS.entries) problems.push(M.tooMany("files and folders", PACK_LIMITS.entries));
  return found;
}

/**
 * Rule 15: the one read of a pack file. `lstat` first (a link is a problem), then ONE open without following a link, then
 * `fstat` on the open handle (a regular file, within `max` bytes, and — where the OS has no no-follow flag — the same
 * device, inode and type as the `lstat` saw). The bytes come from that handle; the file is never read by name again.
 * @returns {{buf:Buffer}|{problem:string}|{tooBig:true}}
 */
export function readChecked(root, rel, max) {
  const abs = join(root, ...rel.split("/"));
  const shown = safe(rel);
  let before;
  let fd;
  try {
    before = lstatSync(abs);
    if (before.isSymbolicLink()) return { problem: M.symlink(shown) };
    if (!before.isFile()) return { problem: M.notRegular(shown) };
    fd = openSync(abs, fsConstants.O_RDONLY | PACK.noFollow);
    const st = fstatSync(fd);
    if (!st.isFile()) return { problem: M.notRegular(shown) };
    if (!PACK.noFollow && (st.dev !== before.dev || st.ino !== before.ino)) return { problem: M.changedWhileRead(shown) };
    if (st.size > max) return { tooBig: true };
    const buf = readFileSync(fd);
    return buf.length > max ? { tooBig: true } : { buf };
  } catch (e) {
    return { problem: e?.code === "ELOOP" ? M.symlink(shown) : `${shown} cannot be read` };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The text of read bytes the way rule 6 hashes it: plain UTF-8, a leading byte-order mark dropped, LF line endings. */
function decodeText(buf) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return text.includes("\u0000") ? { binary: true } : { text: noCr(text), size: buf.length };
  } catch {
    return { binary: true };
  }
}

/** Rule 15 + 16 for one installed file: `{ text, size }`, or `{ tooBig }` · `{ binary }` · `{ problem }`. */
function readText(root, rel) {
  const got = readChecked(root, rel, PACK_LIMITS.fileBytes);
  return got.buf ? decodeText(got.buf) : got;
}

/** sha256 over `[path, LF text]` pairs (rule 6): sorted by path, each as path · 0 · text · 0. */
function hashTexts(pairs) {
  const sum = createHash("sha256");
  for (const [rel, text] of [...pairs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    sum.update(rel);
    sum.update(Buffer.from([0]));
    sum.update(text, "utf8");
    sum.update(Buffer.from([0]));
  }
  return sum.digest("hex");
}

/** Why `name` is not a pack or skill name — built from the pattern's own limits — or null. */
function nameProblem(name) {
  if (typeof name !== "string" || !name) return "must be non-empty text";
  if (PACK.namePattern.test(name)) return null;
  if (name.length > PACK.nameChars) return `is longer than ${PACK.nameChars} characters`;
  if (!/^[a-z0-9]/.test(name)) return "must start with a lower-case letter or a digit";
  return `may only hold lower-case letters, digits and "-"`;
}

function readManifest(root, problems) {
  let st;
  try {
    st = lstatSync(join(root, PACK.manifest));
  } catch {
    problems.push(M.noManifest(safe(root)));
    return null;
  }
  if (st.isSymbolicLink()) {
    problems.push(M.symlink(PACK.manifest));
    return null;
  }
  if (!st.isFile() || st.size > PACK_LIMITS.manifestBytes) {
    problems.push(M.badManifest(st.isFile() ? `is larger than ${PACK_LIMITS.manifestBytes} bytes` : "is not a file"));
    return null;
  }
  const read = readChecked(root, PACK.manifest, PACK_LIMITS.manifestBytes);
  if (!read.buf) {
    problems.push(read.problem ?? M.badManifest(`is larger than ${PACK_LIMITS.manifestBytes} bytes`));
    return null;
  }
  let raw;
  let text;
  try {
    text = noCr(new TextDecoder("utf-8", { fatal: true }).decode(read.buf));
    raw = JSON.parse(text);
  } catch {
    problems.push(M.badManifest("is not valid JSON in plain UTF-8 text"));
    return null;
  }
  if (!isObject(raw)) {
    problems.push(M.badManifest("is not a JSON object"));
    return null;
  }
  let ok = true;
  const bad = (why) => {
    problems.push(M.badManifest(why));
    ok = false;
  };
  const badName = nameProblem(raw.name);
  if (badName) bad(`"name" ${badName}`);
  if (typeof raw.version !== "string" || !raw.version.trim()) bad(`"version" must be non-empty text`);
  if (typeof raw.description !== "string" || !raw.description.trim()) bad(`"description" must be non-empty text`);
  const list = raw.skills;
  if (!Array.isArray(list) || !list.length || list.length > PACK_LIMITS.skills || list.some((s) => typeof s !== "string" || !PACK.namePattern.test(s)) || new Set(list).size !== list.length) {
    const why = Array.isArray(list) ? list.map(nameProblem).find(Boolean) : null;
    bad(`"skills" must be a non-empty list of at most ${PACK_LIMITS.skills} different names${why ? ` (a name ${why})` : ""}`);
  }
  return ok ? { name: raw.name, version: safe(raw.version), description: safe(raw.description), skills: list, text } : null;
}

/** `realpath` of a path; of its nearest existing parent (plus the rest) when it does not exist yet. */
export function realOf(path) {
  const rest = [];
  for (let p = resolve(path); ; ) {
    try {
      return join(realpathSync(p), ...rest);
    } catch {
      const up = resolve(p, "..");
      if (up === p) return resolve(path);
      rest.unshift(p.slice(up.length).replace(/^[\\/]+/, ""));
      p = up;
    }
  }
}
/** Whether `child` is `parent` or below it (both already real paths). */
export function withinOrSame(child, parent) {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function clashOf(skill, { taken, takenSkills, handWritten }) {
  if (CORE_SKILLS.includes(skill)) return "a core skill";
  if (SKILL_PACKS.includes(skill)) return "a kit skill pack";
  if (PACK.reserved.includes(skill)) return "the setup skill";
  if (handWritten.has(skill)) return `a hand-written skill in ${PACK.ownSkillsFolder.join("/")}/ (SAF did not write it)`;
  if (taken.has(skill) || takenSkills.has(skill)) return "a skill of another pack";
  return null;
}

/**
 * Read one pack folder. Never throws for a bad pack: `{ ok: false, problems }`. The names already taken (rules 5 and 14):
 * `taken` — names that block both a pack name and a skill name; `takenPacks` — names of earlier packs; `takenSkills` — skills of earlier packs;
 * `handWritten` — skill folders of the project that SAF did not write.
 * `project` (the project root, install time) adds the rule 17 check: the REAL path of the pack folder may not be the project's real
 * `.claude` folder or inside it. `texts` holds the text of each installed file (LF, no leading BOM) as it was hashed (rule 16).
 * @returns {{ ok:boolean, name?:string, version?:string, description?:string, skills:{name:string,description:string,tools:string[],files:string[]}[],
 *   files:{path:string,size:number}[], texts:Record<string,string>, refused:{path:string,why:string}[], problems:string[], hash:string|null }}
 */
export function readPack(dir, { taken = [], takenPacks = [], takenSkills = [], handWritten = [], project } = {}) {
  const root = resolve(String(dir));
  const names = { taken: new Set(taken), takenSkills: new Set(takenSkills), handWritten: new Set(handWritten) };
  const packsTaken = new Set([...taken, ...takenPacks]);
  const problems = [];
  const result = { ok: false, skills: [], files: [], texts: {}, refused: [], problems, hash: null };
  const real = realOf(root);
  const inside = [root, real].some((p) => {
    const segments = p.split(/[\\/]/);
    return segments.some((seg, i) => seg === PACK.ownSkillsFolder[0] && segments[i + 1] === PACK.ownSkillsFolder[1]);
  }) || (project !== undefined && withinOrSame(real, join(realOf(resolve(String(project))), ...PACK.ownSkillsFolder)));
  if (inside) problems.push(M.insideSkills(safe(root)));
  else if (project !== undefined && withinOrSame(real, join(realOf(resolve(String(project))), PACK.ownSkillsFolder[0]))) problems.push(M.insideClaude(safe(root)));
  let rootStat;
  try {
    rootStat = lstatSync(root);
  } catch {
    problems.push(M.noManifest(safe(root)));
    return result;
  }
  if (rootStat.isSymbolicLink()) problems.push(M.symlink(safe(root)));
  if (!rootStat.isDirectory()) {
    if (!rootStat.isSymbolicLink()) problems.push(M.noManifest(safe(root)));
    return result;
  }
  if (rootStat.isSymbolicLink()) return result;

  const manifest = readManifest(root, problems);
  const entries = walk(root, problems);
  const lower = new Map();
  for (const e of entries) {
    const key = e.path.toLowerCase();
    if (lower.has(key)) problems.push(M.caseClash(safe(e.path)));
    lower.set(key, e.path);
  }
  if (!manifest) return result;
  Object.assign(result, { name: manifest.name, version: manifest.version, description: manifest.description });
  if (packsTaken.has(manifest.name)) problems.push(M.packTaken(manifest.name));
  else if (names.takenSkills.has(manifest.name)) problems.push(M.packNameIsSkill(manifest.name));

  const skillOf = (rel) => {
    const [top, skill] = rel.split("/");
    return top === PACK.skillsDir && manifest.skills.includes(skill) ? skill : null;
  };
  let total = 0;
  for (const e of entries) {
    if (e.kind === "vcs") {
      result.refused.push({ path: `${e.path}/`, why: M.refusedVcs });
      continue;
    }
    if (e.path === PACK.manifest) continue;
    const shown = safe(e.path);
    const skill = skillOf(e.path);
    const why = !skill ? M.refusedNotListed : !e.path.endsWith(PACK.extension) ? M.refusedNotMd : !goodSegments(e.path) ? M.refusedName : e.size > PACK_LIMITS.fileBytes ? M.refusedSize : null;
    if (why) {
      result.refused.push({ path: shown, why });
      if (why === M.refusedSize) problems.push(M.tooBig(shown, PACK_LIMITS.fileBytes));
      continue;
    }
    result.files.push({ path: e.path, size: e.size });
    total += e.size;
  }
  if (result.files.length > PACK_LIMITS.files) problems.push(M.tooMany("files to install", PACK_LIMITS.files));
  if (total > PACK_LIMITS.bytes) problems.push(M.tooMany("bytes of files to install", PACK_LIMITS.bytes));
  if (result.files.length > PACK_LIMITS.files || total > PACK_LIMITS.bytes) return result;

  const present = new Set(result.files.map((f) => f.path));
  for (const skill of manifest.skills) {
    const clash = clashOf(skill, names);
    if (clash) problems.push(M.clash(skill, clash));
    const file = `${PACK.skillsDir}/${skill}/${PACK.skillFile}`;
    if (!entries.some((e) => e.path.startsWith(`${PACK.skillsDir}/${skill}/`))) {
      problems.push(M.noSkillFolder(skill));
      continue;
    }
    const info = { name: skill, description: "", tools: [], files: result.files.map((f) => f.path).filter((p) => p.startsWith(`${PACK.skillsDir}/${skill}/`)) };
    result.skills.push(info);
    if (!present.has(file)) {
      problems.push(M.noSkillFile(skill));
      continue;
    }
    const got = readText(root, file);
    if (got.problem || got.tooBig || got.binary) {
      problems.push(got.problem ?? (got.tooBig ? M.tooBig(file, PACK_LIMITS.fileBytes) : M.notText(file)));
      continue;
    }
    result.texts[file] = got.text;
    const fm = frontmatter(got.text);
    if (!fm) {
      problems.push(M.noFrontmatter(file));
      continue;
    }
    let meta;
    try {
      meta = parseYaml(fm.yaml);
    } catch (e) {
      problems.push(M.badFrontmatter(file, safe(e.message, 100)));
      continue;
    }
    if (!isObject(meta)) {
      problems.push(M.badFrontmatter(file, "not a mapping"));
      continue;
    }
    if (meta.name !== skill) problems.push(M.nameMismatch(file, skill));
    if (typeof meta.description !== "string" || !meta.description.trim()) problems.push(M.noDescription(file));
    for (const key of Object.keys(meta)) if (!PACK.frontmatterKeys.includes(key)) problems.push(M.keyNotAllowed(file, safe(key, 60)));
    info.description = safe(meta.description);
    const asked = toolsOf(meta["allowed-tools"], file);
    problems.push(...asked.problems);
    info.tools = asked.tools;
  }
  // an installed file must be plain text too (it is copied into the project); the SKILL.md files were checked above
  for (const f of result.files) {
    if (f.path.endsWith(`/${PACK.skillFile}`) && f.path.split("/").length === 3) continue;
    const got = readText(root, f.path);
    if (got.problem || got.tooBig || got.binary) problems.push(got.problem ?? (got.tooBig ? M.tooBig(f.path, PACK_LIMITS.fileBytes) : M.notText(f.path)));
    else result.texts[f.path] = got.text;
  }
  if (!problems.length) {
    // the hash covers the very texts read above (rule 16): no file is read again between hashing and copying
    result.hash = hashTexts([...result.files.map((f) => [f.path, result.texts[f.path]]), [PACK.manifest, manifest.text]]);
    result.ok = true;
  }
  return result;
}

/**
 * The content hash (rule 6): sha256 over the installed files plus saf-pack.json, sorted by POSIX path, each as
 * path · 0 byte · text with line endings normalised to LF · 0 byte. Refused files never take part.
 * @param {string} dir  @param {(string|{path:string})[]} files installed files, relative POSIX paths
 */
export function packHash(dir, files) {
  const root = resolve(String(dir));
  const paths = [...new Set([...files.map((f) => (typeof f === "string" ? f : f.path)), PACK.manifest])].sort();
  for (const rel of paths) if (rel !== PACK.manifest && !(goodSegments(rel) && rel.endsWith(PACK.extension))) throw new Error(`not a pack file path: ${safe(rel)}`);
  return hashTexts(paths.map((rel) => [rel, noCr(new TextDecoder("utf-8").decode(readFileSync(join(root, ...rel.split("/")))))]));
}

/** What `saf pack show` prints for a valid pack (rule 7): lines of text; every pack-supplied part is printable-safe. */
export function packShowLines(pack, given) {
  const bytes = pack.files.reduce((n, f) => n + f.size, 0);
  const lines = [`Pack ${safe(pack.name)} ${safe(pack.version)}`, safe(pack.description), "", `Skills (${pack.skills.length}):`];
  for (const s of pack.skills) {
    lines.push(`  ${safe(s.name)} — ${safe(s.description)}`);
    lines.push(`    asks for tools: ${s.tools.length ? s.tools.map((t) => safe(t, PACK_LIMITS.toolChars)).join(", ") : "none"}`);
  }
  lines.push("", `Files that would be installed (${pack.files.length}, ${bytes} bytes):`);
  for (const f of pack.files) lines.push(`  ${safe(f.path)}  (${f.size} bytes)`);
  lines.push("", `Files refused, never copied (${pack.refused.length}):`);
  for (const r of pack.refused) lines.push(`  ${safe(r.path)} — ${r.why}`);
  if (!pack.refused.length) lines.push("  none");
  lines.push("", `Content hash: ${pack.hash}`, "", 'Entry for "skills.external" in saf.config.json:', `  ${JSON.stringify({ path: safe(given, 500), sha256: pack.hash })}`);
  lines.push("", "A skill is instructions that agents will follow. Read the files above before you add the entry; nothing was installed.");
  return lines;
}

/** The names of the packs SAF ships (rule 18): each one is a folder of `PACKS_DIR`. Data, not logic — a pack card adds its name here. */
export const PACKS_SHIPPED = [
  "creative",
  "mobile-release",
  "hardware",
  "owner-switches",
  "ops-runbooks",
  "submodule-deploy",
  "db-migration",
  "security-scanners",
];
/** Where the shipped packs are: `../packs` next to this file, so the engine copy in a project (`tools/saf/packs/`) finds them as `kit/tools-saf/packs/` does. */
export const PACKS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "packs");
/** The project folder `pack add` copies a pack to (rule 19). */
export const PACK_ADD_FOLDER = "packs";

/** A name given on the command line: a shipped name or null — never joined to a path before it is in the list and matches the name pattern. */
export const shippedName = (name, shipped = PACKS_SHIPPED) => (typeof name === "string" && PACK.namePattern.test(name) && shipped.includes(name) ? name : null);

/**
 * Every regular file below a folder, with its bytes (nothing is followed: a link, an unreadable or a too large file, an odd name is a problem).
 * @returns {{ files: Map<string, Buffer>, problems: string[] }}
 */
export function folderFiles(root) {
  const problems = [];
  const files = new Map();
  for (const e of walk(root, problems, true)) {
    if (e.kind !== "file") continue;
    const shown = safe(e.path);
    if (!goodSegments(e.path)) {
      problems.push(`${shown} — ${M.refusedName}`);
      continue;
    }
    const got = readChecked(root, e.path, PACK_LIMITS.bytes);
    if (got.buf) files.set(e.path, got.buf);
    else problems.push(got.problem ?? M.tooBig(shown, PACK_LIMITS.bytes));
  }
  return { files, problems };
}

/** What differs between the shipped folder and the project's copy, as lines (empty = byte-equal, nothing else in it). `where` names the project folder. */
export function packDifference(shipped, copy, where) {
  const lines = [];
  for (const [rel, buf] of [...shipped.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!copy.files.has(rel)) lines.push(`  missing in ${where}: ${safe(rel)}`);
    else if (!copy.files.get(rel).equals(buf)) lines.push(`  differs in ${where}: ${safe(rel)}`);
  }
  for (const rel of [...copy.files.keys()].sort()) if (!shipped.files.has(rel)) lines.push(`  only in ${where}: ${safe(rel)}`);
  for (const p of copy.problems) lines.push(`  cannot be compared in ${where}: ${safe(p, 200)}`);
  return lines;
}

/** `saf pack list` (rule 20): one block per shipped pack with its description and whether `added` (a list of resolved paths of the project's entries) has the folder `copyOf(name)`. */
export function packListLines(shipped, { dir = PACKS_DIR, copyOf, added }) {
  if (!shipped.length) return ["No packs are shipped with this version of SAF."];
  const lines = [];
  for (const name of shipped) {
    const pack = readPack(join(dir, name));
    const state = added.includes(copyOf(name)) ? "added to this project" : "not added";
    lines.push(`${safe(name, 80)} — ${pack.ok ? safe(pack.description) : `cannot be read: ${safe(pack.problems.join("; "), 200)}`}`, `  ${state}`);
  }
  return lines;
}
