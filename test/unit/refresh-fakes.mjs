import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO, fakeCtx, git, lib, planRepo, tmp, write } from "../helpers.mjs";

/** Fakes shared by the refresh tests: a card repository with an example, the fake upgrade runner, a copy of the real example. */
export const script = await import(pathToFileURL(join(REPO, "scripts", "refresh-copies.mjs")).href);
export const task = await lib("task.mjs");
const { planSetup } = await lib("generate.mjs");
export { REPO, fakeCtx, git, planRepo, tmp, write };

export const EX = "examples/todo-api";
export const OLD = "old bytes\n";
export const put = (root, rel, body) => write(root, rel, body);
export const read = (root, rel) => readFileSync(join(root, rel), "utf8");

/** Every compared pair holds the same file, so the check at the end of a refresh is green. */
export function equalCopies(root) {
  for (const [kit, copy] of script.TABLE.pairs) for (const d of [kit, copy]) put(root, `${d}/a.mjs`, "same\n");
  for (const d of ["kit/tools-saf", "tools/saf"]) put(root, `${d}/x.mjs`, "engine\n"); // the file the fake upgrade writes into the example engine
}

export function harness(root, change) {
  const calls = [];
  const lines = [];
  const spawn = (cmd, args) => {
    calls.push({ cmd, args });
    if (args[3] === join(root, EX)) change?.(join(root, EX));
    return 0;
  };
  const io = { out: (l) => lines.push(l), err: (l) => lines.push(l) };
  return { calls, lines, run: (argv = []) => script.refresh({ root, argv, spawn, ...io }) };
}

export const upgradeB = (ex) => {
  writeFileSync(join(ex, ".claude/settings.json"), "upgraded settings\n");
  writeFileSync(join(ex, "package.json"), "upgraded package\n");
  mkdirSync(join(ex, "tools/saf"), { recursive: true });
  writeFileSync(join(ex, "tools/saf/x.mjs"), "engine\n");
  mkdirSync(join(ex, "docs"), { recursive: true });
  writeFileSync(join(ex, "docs/new.md"), "new doc\n");
};

/** The files SAF owns in the example (spec rule 12): commands, a skill and the manifest. */
export const upgradeOwned = (ex) => {
  mkdirSync(join(ex, "tools/saf"), { recursive: true });
  writeFileSync(join(ex, "tools/saf/x.mjs"), "engine\n");
  writeFileSync(join(ex, ".claude/commands/saf.md"), "upgraded\n");
  writeFileSync(join(ex, ".saf/manifest.json"), '{"files":{"x":"y"}}\n');
  mkdirSync(join(ex, ".claude/skills/new"), { recursive: true });
  writeFileSync(join(ex, ".claude/skills/new/SKILL.md"), "new skill\n");
};

export function seedExample(root) {
  put(root, `${EX}/.claude/settings.json`, OLD);
  put(root, `${EX}/.claude/commands/saf.md`, OLD);
  put(root, `${EX}/.saf/manifest.json`, "{}\n");
  put(root, `${EX}/README.md`, "readme\n");
  put(root, `${EX}/package.json`, "old package\n");
  equalCopies(root);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "example");
}

export async function started(touch) {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch }] });
  seedExample(root);
  task.startCard(fakeCtx(root, config), "T-M1-01");
  return { root, config };
}

export const sha1 = (s) => createHash("sha1").update(s).digest("hex");
export const readJson = (root, rel) => JSON.parse(read(root, rel));
export const rendered = (root) => planSetup(join(root, EX), readJson(root, `${EX}/saf.config.json`));

/** A copy of the real example in a card repository: everything fresh, then CLAUDE.md and implementer older (unedited), designer edited. */
export async function exampleCopy() {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["scripts/**"] }] });
  cpSync(join(REPO, EX), join(root, EX), { recursive: true, filter: (src) => !/^(node_modules|tools)$/.test(relative(join(REPO, EX), src).split(/[\\/]/)[0]) });
  for (const dir of ["tools", "node_modules", ".git"]) rmSync(join(root, EX, dir), { recursive: true, force: true });
  const manifestPath = `${EX}/.saf/manifest.json`;
  const manifest = readJson(root, manifestPath);
  const want = new Map();
  for (const a of rendered(root).actions.filter((x) => x.path === "CLAUDE.md" || x.path.startsWith(".claude/agents/"))) {
    put(root, `${EX}/${a.path}`, a.content);
    manifest.files[a.path] = sha1(a.content);
    want.set(a.path, a.content);
  }
  for (const rel of ["CLAUDE.md", ".claude/agents/implementer.md"]) {
    put(root, `${EX}/${rel}`, `older ${rel}\n`);
    manifest.files[rel] = sha1(`older ${rel}\n`);
  }
  put(root, `${EX}/.claude/agents/designer.md`, "edited by the team\n");
  put(root, manifestPath, manifest);
  equalCopies(root);
  put(root, `${EX}/tools/saf/x.mjs`, "engine\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "example copy");
  task.startCard(fakeCtx(root, config), "T-M1-01");
  return { root, want };
}

