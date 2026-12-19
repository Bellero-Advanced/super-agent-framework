#!/usr/bin/env node
// One command refreshes every engine copy of this repository (spec docs/specs/refresh-copies.md). Repository-only: not shipped.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EXTENSION_DIR, loadConfig } from "../kit/tools-saf/lib/config.mjs";
import { LIVING_FILES, planSetup } from "../kit/tools-saf/lib/generate.mjs";
import { globToRegExp, toGlob } from "../kit/tools-saf/lib/glob.mjs";
import { activeCards, loadPlan } from "../kit/tools-saf/lib/plan.mjs";
import { laneFolder, stateCheck } from "../kit/tools-saf/lib/task.mjs";

/** Data, not logic: the example, what the restore never touches, the folder pairs `--check` compares. */
export const TABLE = {
  example: "examples/todo-api",
  // example files SAF owns (rule 12): never restored, and every entry is in saf.config.json workflow.alwaysAllowed
  ownedGlobs: ["examples/todo-api/tools/saf/**", "examples/todo-api/.claude/commands/**", "examples/todo-api/.claude/skills/**", "examples/todo-api/.claude/agents/**", "examples/todo-api/CLAUDE.md", "examples/todo-api/.saf/manifest.json", "examples/todo-api/docs/plan/README.md", "examples/todo-api/docs/plan/tasks/_template.md", "examples/todo-api/docs/plan/briefs/_template.md", "examples/todo-api/.claude/rules/**"],
  rerender: { config: "saf.config.json", manifest: ".saf/manifest.json", only: (p) => p === "CLAUDE.md" || p.startsWith(".claude/agents/") || p.startsWith(".claude/rules/") || TABLE.planDocs.includes(p), write: "update", kept: ["keep-edited", "replace-edited"] },
  // rule 22: the example's plan docs the re-render also covers (its rules are the whole .claude/rules/ folder)
  planDocs: ["docs/plan/README.md", "docs/plan/tasks/_template.md", "docs/plan/briefs/_template.md"],
  // rules 16 and 24: the heading and the fence that frame the root Commands block
  commands: { heading: "## Commands", fence: "```bash", file: "CLAUDE.md" },
  // extension-points rule 1: the project's own folder in the example — the refresh neither restores nor removes anything there
  neverTouch: [`examples/todo-api/${EXTENSION_DIR}/`],
  skipDirs: ["node_modules"],
  pairs: [["kit/tools-saf", "tools/saf"], ["kit/claude/skills/saf-setup", ".claude/skills/saf-setup"], ["kit/tools-saf", "examples/todo-api/tools/saf"]],
  listMax: 20,
  fix: "npm run saf:refresh",
};

/** Rules 19-21: this repository's own generated files are re-rendered from kit/ even when edited; `keep` lists what never is (CLAUDE.md only has its Commands block synced, rule 16; the living files are the team's own). */
export const REFRESH_OWN = {
  config: "saf.config.json",
  manifest: ".saf/manifest.json",
  keep: ["CLAUDE.md", ...LIVING_FILES],
  actions: ["update", "replace-edited", "keep-edited"],
};

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const posix = (p) => p.split("\\").join("/");
const text = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

/** Every file under `dir` (posix paths relative to `dir`), skipping folders named in `skip`. */
export function listFiles(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory()) out.push(posix(relative(dir, join(d, e.name))));
      else if (!skip.includes(e.name)) walk(join(d, e.name));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** The arguments of one upgrade step — run as `process.execPath <args>`, never through a shell. */
export const upgradeArgs = (root, dir) => [join(root, "bin", "cli.mjs"), "upgrade", "--dir", dir];
export const defaultSpawn = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit", shell: false }).status ?? 1;

/** `--check`: same file list and same content (CRLF ignored) for every pair. Returns the problem lines. */
export function checkCopies(root) {
  const bad = [];
  for (const [kit, copy] of TABLE.pairs) {
    const [a, b] = [join(root, kit), join(root, copy)];
    const [fa, fb] = [listFiles(a), listFiles(b)];
    if (!existsSync(b)) bad.push(`${copy}/ is missing`);
    for (const f of fa) if (!fb.includes(f)) existsSync(b) && bad.push(`missing: ${copy}/${f}`);
    for (const f of fb) if (!fa.includes(f)) bad.push(`extra: ${copy}/${f}`);
    for (const f of fa) if (fb.includes(f) && text(join(a, f)) !== text(join(b, f))) bad.push(`differs: ${copy}/${f}`);
  }
  return bad;
}

/** Where the first bash block under the Commands heading sits in `lines`: { open, close } (line numbers of its fences), or null. */
function blockRange(lines) {
  const C = TABLE.commands;
  const from = lines.findIndex((l) => l === C.heading || l.startsWith(`${C.heading} `));
  const open = from < 0 ? -1 : lines.findIndex((l, i) => i > from && l.startsWith(C.fence));
  const close = open < 0 ? -1 : lines.findIndex((l, i) => i > open && l.startsWith("```"));
  return close > open && open > from && from >= 0 ? { open, close } : null;
}

const lfLines = (md) => md.replace(/\r\n/g, "\n").split("\n");

/** Rule 16: the lines of the Commands block of `md`, runs of spaces collapsed, trailing spaces removed; null when it has no such block. One reader for the check and the sync. */
export function commandsBlock(md) {
  const lines = lfLines(md);
  const r = blockRange(lines);
  return r && lines.slice(r.open + 1, r.close).map((l) => l.replace(/ +/g, " ").trimEnd());
}

/** Rule 24: this repository's CLAUDE.md against its rendering → { path, next } (next = the file with the rendered block, null when it has no block) or null when equal or nothing to compare. */
function staleCommands(root) {
  const [cfg, file] = [join(root, REFRESH_OWN.config), join(root, TABLE.commands.file)];
  if (!existsSync(cfg) || !existsSync(file)) return null;
  const rendered = planSetup(root, JSON.parse(readFileSync(cfg, "utf8"))).actions.find((a) => a.path === TABLE.commands.file)?.content;
  const [actual, want] = [readFileSync(file, "utf8"), rendered && commandsBlock(rendered)];
  if (!want) return null;
  const have = commandsBlock(actual);
  if (have && JSON.stringify(have) === JSON.stringify(want)) return null;
  if (!have) return { path: TABLE.commands.file, next: null };
  const eol = actual.includes("\r\n") ? "\r\n" : "\n";
  const lines = actual.split("\n");
  const r = blockRange(lfLines(actual));
  const raw = lfLines(rendered);
  const rr = blockRange(raw);
  const body = raw.slice(rr.open + 1, rr.close).map((l) => (eol === "\r\n" ? `${l}\r` : l));
  return { path: TABLE.commands.file, next: [...lines.slice(0, r.open + 1), ...body, ...lines.slice(r.close)].join("\n") };
}

/** Rule 24: write the rendered Commands block into CLAUDE.md. Returns the lines to print (none when equal). */
function syncCommands(root) {
  let stale = null;
  try {
    stale = staleCommands(root);
  } catch (e) {
    return [`commands block sync failed: ${e.message}`];
  }
  if (!stale) return [];
  if (stale.next === null) return [`kept (no commands block): ${stale.path}`];
  writeFileSync(join(root, stale.path), stale.next);
  return [`commands block synced: ${stale.path}`];
}

const isKept = (rel) => REFRESH_OWN.keep.some((k) => (k.endsWith("/") ? rel.startsWith(k) && !rel.split("/").at(-1).startsWith("_") : rel === k));

/** Rules 19-21: the root files the manifest records that differ from their rendering → [{ path, content }]. Empty when the root has no config or manifest. */
function staleOwn(root) {
  const [cfg, man] = [join(root, REFRESH_OWN.config), join(root, REFRESH_OWN.manifest)];
  if (!existsSync(cfg) || !existsSync(man)) return [];
  const recorded = JSON.parse(readFileSync(man, "utf8")).files ?? {};
  return planSetup(root, JSON.parse(readFileSync(cfg, "utf8"))).actions.filter((a) => REFRESH_OWN.actions.includes(a.action) && a.content !== undefined && recorded[a.path] && !isKept(a.path)).map((a) => ({ path: a.path, content: a.content }));
}

/** Rule 19: write the stale root files and record their hashes. Returns the lines to print (rule 20). */
function rerenderOwn(root) {
  let stale = [];
  try {
    stale = staleOwn(root);
  } catch (e) {
    return [`re-render of this repository's files failed: ${e.message}`];
  }
  if (stale.length) {
    const man = join(root, REFRESH_OWN.manifest);
    const manifest = JSON.parse(readFileSync(man, "utf8"));
    for (const s of stale) {
      mkdirSync(dirname(join(root, s.path)), { recursive: true });
      writeFileSync(join(root, s.path), s.content);
      manifest.files[s.path] = createHash("sha1").update(s.content).digest("hex");
    }
    writeFileSync(man, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return [`re-rendered: ${stale.length}`, ...stale.map((s) => `  ${s.path}`)];
}

function reportCheck(root, out, err) {
  const bad = checkCopies(root);
  try {
    for (const s of staleOwn(root)) bad.push(`stale: ${s.path} differs from its rendering`);
  } catch (e) {
    bad.push(`stale: cannot render this repository's files — ${e.message}`);
  }
  try {
    const c = staleCommands(root);
    if (c?.next) bad.push(`stale: ${c.path} Commands block differs from its rendering`);
  } catch (e) {
    bad.push(`stale: cannot render the Commands block — ${e.message}`);
  }
  if (!bad.length) return out(`check: ${TABLE.pairs.length} copies equal kit/`), 0;
  err([`check: copies differ from kit/ (${bad.length})`, ...bad.slice(0, TABLE.listMax).map((l) => `  ${l}`), ...(bad.length > TABLE.listMax ? [`  … and ${bad.length - TABLE.listMax} more`] : []), `fix: ${TABLE.fix}`].join("\n"));
  return 1;
}

/**
 * Rule 13: write the planned content of the example's own CLAUDE.md and agents when they are generated and unedited (`update`),
 * record the hash setup records (sha1 of the content), print the edited ones. Throws when `planSetup` does. Returns the lines to print.
 */
function rerenderExample(ex) {
  const R = TABLE.rerender;
  if (!existsSync(join(ex, R.config))) return [];
  const plan = planSetup(ex, JSON.parse(readFileSync(join(ex, R.config), "utf8")));
  const mine = plan.actions.filter((a) => R.only(a.path));
  const todo = mine.filter((a) => a.action === R.write);
  if (todo.length) {
    const manifestPath = join(ex, R.manifest);
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { files: {} };
    for (const a of todo) {
      mkdirSync(dirname(join(ex, a.path)), { recursive: true });
      writeFileSync(join(ex, a.path), a.content);
      manifest.files[a.path] = createHash("sha1").update(a.content).digest("hex");
    }
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return [`example re-rendered: ${todo.length}`, ...mine.filter((a) => R.kept.includes(a.action)).map((a) => `kept (edited): ${a.path}`)];
}

const BY_HAND = () => ` · outside a card, refresh by hand: node bin/cli.mjs upgrade --dir .  then  node bin/cli.mjs upgrade --dir ${TABLE.example}`;

/** The card in progress here: the lane's card in a lane worktree, the one main-folder card in the main folder. Throws the refusal text. */
function cardHere(root) {
  const config = loadConfig(root, {});
  const { issues } = stateCheck({ root, config });
  if (issues.length) throw new Error(["the plan has problems — fix them first:", ...issues.map((i) => `  ✗ ${i}`)].join("\n"));
  const plan = loadPlan(root, config);
  const lane = laneFolder(root, plan);
  if (lane) return plan.cards.get(lane.card);
  const open = activeCards(plan);
  const mine = open.filter((c) => !plan.evidence.get(c.id)?.lane);
  if (mine.length === 1) return mine[0];
  if (mine.length) throw new Error(`more than one main-folder card in progress (${mine.map((c) => c.id).join(" · ")}) — cannot tell which files to keep${BY_HAND()}`);
  if (open.length) throw new Error(`only lane cards are in progress — run the refresh in their worktree: ${open.map((c) => `${c.id} (${plan.evidence.get(c.id)?.worktree ?? "-"})`).join(" · ")}${BY_HAND()}`);
  throw new Error(`no card in progress in this folder${BY_HAND()}`);
}

export async function refresh({ root = REPO, argv = [], spawn = defaultSpawn, out = console.log, err = console.error } = {}) {
  const unknown = argv.filter((a) => a !== "--check");
  if (unknown.length) return err(`unknown argument ${unknown.join(" ")} — the only one is --check`), 2;
  if (argv.length) return reportCheck(root, out, err);
  let card;
  try {
    card = cardHere(root);
  } catch (e) {
    return err(e.message), 2;
  }
  out(`card: ${card.id}`);
  for (const l of rerenderOwn(root)) out(l);
  for (const l of syncCommands(root)) out(l);
  const ex = join(root, TABLE.example);
  const keep = [...card.touch, ...TABLE.ownedGlobs].map((g) => globToRegExp(toGlob(g)));
  const before = new Map(listFiles(ex, TABLE.skipDirs).map((f) => [f, readFileSync(join(ex, f))]));
  let failed = null;
  for (const [step, dir] of [["a", root], ["b", ex]]) {
    const code = spawn(process.execPath, upgradeArgs(root, dir));
    out(`step ${step}: upgrade ${posix(relative(root, dir)) || "."} — ${code === 0 ? "ok" : `failed (exit ${code})`}`);
    if (code !== 0) {
      failed = step;
      break;
    }
  }
  if (failed === "a") return err("step a failed — stopped"), 1;
  if (!failed) {
    try {
      for (const l of rerenderExample(ex)) out(l);
    } catch (e) {
      failed = "re-render";
      err(`step re-render: ${e.message}`);
    }
  }
  const restored = [];
  for (const f of [...new Set([...before.keys(), ...listFiles(ex, TABLE.skipDirs)])].sort()) {
    const [abs, rel, was] = [join(ex, f), `${TABLE.example}/${f}`, before.get(f) ?? null];
    const now = existsSync(abs) ? readFileSync(abs) : null;
    if (TABLE.neverTouch.some((p) => rel.startsWith(p)) || keep.some((re) => re.test(rel)) || (was && now ? was.equals(now) : !was && !now)) continue;
    if (was) {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, was);
    } else {
      rmSync(abs, { force: true });
      for (let d = dirname(abs); d !== ex && existsSync(d) && !readdirSync(d).length; d = dirname(d)) rmdirSync(d);
    }
    restored.push(rel);
  }
  for (const l of [restored.length ? `restored: ${restored.length}` : "nothing to restore", ...restored.map((r) => `  ${r}`)]) out(l);
  return failed ? (err(`step ${failed} failed — stopped`), 1) : reportCheck(root, out, err);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await refresh({ argv: process.argv.slice(2) });
