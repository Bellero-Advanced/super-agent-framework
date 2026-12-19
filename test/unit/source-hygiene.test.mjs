import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, tmp, write } from "../helpers.mjs";

/** Source hygiene of this repository (docs/specs/source-hygiene.md · T-M11-06). */
const HYGIENE = {
  exportDir: "kit/tools-saf/lib",
  importRoots: ["kit", "scripts", "bin", "src", "test", "packages"],
  excludedFolders: ["node_modules", "tools", "examples"], // tools/saf and examples/ are copies of kit/
  sharedExports: {
    CLOSE_STATUSES: "the status words of two different logs (backlog rows, friction entries) that happen to share a name",
    countByStatus: "one counter per log, over that log's own statuses (backlog, friction, ideas)",
    DIFF_LIMITS: "the limits of two different diffs (the line diff and the review diff buffer)",
    readLock: "the measure lock and the merge lock are two files with their own readers",
    pidAlive: "the same check kept in the measure and merge-lock modules, which do not import each other",
  },
};

const EXPORT_RE = /^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;
const IMPORT_RE = /^import\s+(?:[\w$*{][^;"']*?\s+from\s*)?["'][^"']+["'];?/gm;
const NAMED_RE = /^import\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["'][^"']+["']/gm;

const text = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    throw new Error(`${file}: cannot be read (${e.code ?? "unknown error"})`);
  }
};
const posix = (root, file) => relative(root, file).split(sep).join("/");

function walk(dir, skip, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (skip.includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, skip, out);
    else if (e.name.endsWith(".mjs")) out.push(p);
  }
  return out;
}

/** Findings of rule 1: "name exported by a.mjs, b.mjs" for every name two or more modules declare and the allow table does not list. */
export function duplicateExports(root, table = HYGIENE) {
  const by = new Map();
  const dir = join(root, ...table.exportDir.split("/"));
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".mjs")) continue;
    for (const m of text(join(dir, e.name)).matchAll(EXPORT_RE)) by.set(m[1], [...new Set([...(by.get(m[1]) ?? []), `${table.exportDir}/${e.name}`])]);
  }
  return [...by].filter(([name, mods]) => mods.length > 1 && !(name in table.sharedExports)).map(([name, mods]) => `${name} is exported by ${mods.join(", ")}`);
}

/** Findings of rule 2: "file: import name is never used" for every named import that does not appear again as a word outside import statements. */
export function unusedImports(root, table = HYGIENE) {
  const found = [];
  for (const top of table.importRoots) {
    for (const file of walk(join(root, top), table.excludedFolders)) {
      const src = text(file);
      const body = src.replace(IMPORT_RE, "");
      for (const m of src.matchAll(NAMED_RE)) {
        for (const part of m[1].split(",")) {
          const bits = part.trim().split(/\s+as\s+/);
          const local = bits[bits.length - 1].trim();
          if (!local) continue;
          if (!new RegExp(`(?<![\\w$])${local.replace(/\$/g, "\\$")}(?![\\w$])`).test(body)) found.push(`${posix(root, file)}: import ${local} is never used`);
        }
      }
    }
  }
  return found;
}

test("HYG-AC-01 no name is exported by two engine modules unless the allow table says why; approvalLines is exported by approvals.mjs only", () => {
  assert.deepEqual(duplicateExports(REPO), []);
  const approvalLines = [];
  for (const f of readdirSync(join(REPO, HYGIENE.exportDir))) if (/^export\s+function\s+approvalLines\b/m.test(text(join(REPO, HYGIENE.exportDir, f)))) approvalLines.push(f);
  assert.deepEqual(approvalLines, ["approvals.mjs"]);
  for (const [name, why] of Object.entries(HYGIENE.sharedExports)) {
    assert.ok(why.trim(), `${name}: the allow table needs a reason`);
    const mods = readdirSync(join(REPO, HYGIENE.exportDir)).filter((f) => f.endsWith(".mjs") && [...text(join(REPO, HYGIENE.exportDir, f)).matchAll(EXPORT_RE)].some((m) => m[1] === name));
    assert.ok(mods.length >= 2, `${name}: in the allow table but exported by ${mods.length} module(s)`);
  }
});

test("HYG-AC-02 every named import of the source folders is used again in its file", () => {
  assert.deepEqual(unusedImports(REPO), []);
});

test("HYG-AC-03 the checks name a name exported twice and an unused import, and stay silent once the allow entry and the use are added", () => {
  const root = tmp("saf-hygiene-");
  after(cleanup);
  const lib = HYGIENE.exportDir;
  write(root, `${lib}/a.mjs`, "export const x = 1;\n");
  write(root, `${lib}/b.mjs`, "export function x() {}\n");
  write(root, "src/use.mjs", 'import { a, b as c } from "./m.mjs";\nimport d from "./d.mjs";\nexport const v = a;\n');
  const table = { ...HYGIENE, sharedExports: {} };
  assert.deepEqual(duplicateExports(root, table), [`x is exported by ${lib}/a.mjs, ${lib}/b.mjs`]);
  assert.deepEqual(unusedImports(root, table), ["src/use.mjs: import c is never used"]);
  write(root, "src/use.mjs", 'import { a, b as c } from "./m.mjs";\nexport const v = [a, c];\n');
  assert.deepEqual(duplicateExports(root, { ...table, sharedExports: { x: "kept on purpose" } }), []);
  assert.deepEqual(unusedImports(root, table), []);
});
