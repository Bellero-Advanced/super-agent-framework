import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { REPO, cleanup, gitRepo, lib, tmp, write } from "../helpers.mjs";

/** Packs SAF ships (docs/specs/skill-packs.md rules 18-22 · T-M7-28). */
const { generate: gen, packAdd, packList } = await lib("generate.mjs");
const { PACKS_DIR, PACKS_SHIPPED, packHash, readPack } = await lib("packs.mjs");
const { init } = await import(pathToFileURL(join(REPO, "src", "install.mjs")).href);
after(cleanup);

const generate = (root, a) => gen(root, a).report;
const at = (root, rel) => join(root, ...rel.split("/"));
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const skillText = (name, body = "Run {{cmd.taskVerify}} first.") => `---\nname: ${name}\ndescription: Does ${name} things\n---\n\n# ${name}\n\n${body}\n`;
const answers = (...external) => ({ stack: { packageManager: "npm" }, models: { pairing: "off" }, skills: { packs: [], external } });

/** Every file below a folder with its bytes, keyed by POSIX path. */
function tree(root, rel = "") {
  const dir = rel ? join(root, rel) : root;
  if (!existsSync(dir)) return {};
  return Object.fromEntries(readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? Object.entries(tree(root, p)) : [[p, readFileSync(join(root, p), "utf8")]];
  }));
}

/** A folder standing in for `tools/saf/packs/` with these packs: `{ name: [skills] }`. */
function shippedDir(spec = { creative: ["mood-board"] }) {
  const dir = tmp("saf-shipped-");
  for (const [name, skills] of Object.entries(spec)) {
    write(dir, `${name}/saf-pack.json`, { name, version: "1.0.0", description: `The ${name} pack`, skills });
    for (const s of skills) write(dir, `${name}/skills/${s}/SKILL.md`, skillText(s));
    write(dir, `${name}/README.md`, `# ${name}\n`);
  }
  return dir;
}
/** A project with a saf.config.json. */
function project(config = { stack: { packageManager: "npm" } }) {
  const root = tmp("saf-add-proj-");
  write(root, "saf.config.json", config);
  return root;
}
const opts = (dir, names = ["creative"]) => ({ dir, shipped: names });

test("PACK-AC-12 pack add without --yes prints the pack show output and the --yes command, and writes nothing; with --yes it writes packs/<name>/ byte-equal and one entry whose hash equals packHash", () => {
  const dir = shippedDir();
  const root = project();
  const configBefore = read(root, "saf.config.json");
  const dry = packAdd(root, "creative", {}, opts(dir));
  assert.equal(dry.code, 0, dry.err.join("\n"));
  const text = dry.out.join("\n");
  assert.match(text, /^Pack creative 1\.0\.0/);
  assert.match(text, /skills\/mood-board\/SKILL\.md/);
  assert.match(text, /run: node tools\/saf\/bin\/saf\.mjs pack add creative --yes$/);
  assert.ok(!existsSync(at(root, "packs")), "nothing was copied");
  assert.equal(read(root, "saf.config.json"), configBefore);

  const yes = packAdd(root, "creative", { yes: true }, opts(dir));
  assert.equal(yes.code, 0, yes.err.join("\n"));
  assert.deepEqual(tree(root, "packs/creative"), Object.fromEntries(Object.entries(tree(dir, "creative")).map(([k, v]) => [`packs/${k}`, v])));
  const config = JSON.parse(read(root, "saf.config.json"));
  assert.deepEqual(config.skills.external, [{ path: "packs/creative", sha256: packHash(at(dir, "creative"), ["skills/mood-board/SKILL.md"]) }]);
  assert.equal(config.skills.external[0].sha256, readPack(at(root, "packs/creative")).hash);
  assert.equal(config.stack.packageManager, "npm", "the rest of the config is kept");

  const before = { files: tree(root), config: read(root, "saf.config.json") };
  const again = packAdd(root, "creative", { yes: true }, opts(dir));
  assert.equal(again.code, 0);
  assert.match(again.out.join("\n"), /already in place — nothing changed/);
  assert.deepEqual({ files: tree(root), config: read(root, "saf.config.json") }, before, "a second --yes changes nothing");
  // the entry is an ordinary skills.external entry: the next setup installs the skill
  const report = generate(root, answers(config.skills.external[0]));
  assert.deepEqual(report.warnings.filter((w) => /skill pack/.test(w)), []);
  assert.match(read(root, ".claude/skills/mood-board/SKILL.md"), /^---\nname: mood-board/);
});

test("PACK-AC-13 a packs/<name> that differs is refused naming the folder, and an unknown name is refused listing the shipped names; nothing is written", () => {
  const dir = shippedDir({ creative: ["mood-board"], extra: ["other-skill"] });
  const root = project();
  write(root, "packs/creative/saf-pack.json", "my own\n");
  const before = { files: tree(root), config: read(root, "saf.config.json") };
  for (const flags of [{}, { yes: true }]) {
    const res = packAdd(root, "creative", flags, opts(dir, ["creative", "extra"]));
    assert.equal(res.code, 1);
    assert.match(res.err.join("\n"), /✗ packs\/creative exists and differs from the shipped pack/);
    assert.deepEqual({ files: tree(root), config: read(root, "saf.config.json") }, before);
  }
  for (const bad of ["nope", "../creative", "creative/../extra", "/etc", "", "Creative"]) {
    const res = packAdd(root, bad, { yes: true }, opts(dir, ["creative", "extra"]));
    assert.equal(res.code, 1, bad);
    assert.match(res.err.join("\n"), /is not a pack SAF ships — shipped packs: creative, extra/, bad);
    assert.deepEqual({ files: tree(root), config: read(root, "saf.config.json") }, before, bad);
  }
});

test("PACK-AC-13 a link at packs or packs/<name>, and a config that is not a JSON object, are refused before anything is written", () => {
  const dir = shippedDir();
  const outside = tmp("saf-outside-");
  const linked = project();
  try {
    symlinkSync(outside, join(linked, "packs"), "dir");
  } catch (e) {
    if (!["EPERM", "EACCES", "ENOSYS", "UNKNOWN"].includes(e.code)) throw e;
  }
  if (existsSync(join(linked, "packs"))) {
    const res = packAdd(linked, "creative", { yes: true }, opts(dir));
    assert.equal(res.code, 1);
    assert.match(res.err.join("\n"), /✗ packs is a symbolic link/);
    assert.deepEqual(readdirSync(outside), [], "nothing was written through the link");
  }
  for (const text of ["not json", "[]", "null"]) {
    const root = project();
    writeFileSync(join(root, "saf.config.json"), text);
    const res = packAdd(root, "creative", { yes: true }, opts(dir));
    assert.equal(res.code, 1, text);
    assert.match(res.err.join("\n"), /saf\.config\.json cannot be read as a JSON object — nothing was written/);
    assert.ok(!existsSync(join(root, "packs")), text);
    assert.equal(readFileSync(join(root, "saf.config.json"), "utf8"), text);
  }
  const wrong = project({ stack: { packageManager: "npm" }, skills: { external: "x" } });
  const res = packAdd(wrong, "creative", { yes: true }, opts(dir));
  assert.equal(res.code, 1);
  assert.ok(!existsSync(join(wrong, "packs")));
});

test("PACK-AC-14 pack list prints every shipped pack with its description and marks the one this project has an entry for", () => {
  const dir = shippedDir({ creative: ["mood-board"], extra: ["other-skill"] });
  const root = project({ stack: { packageManager: "npm" }, skills: { external: [{ path: "packs/creative", sha256: "0".repeat(64) }, { path: "vendor/else", sha256: "0".repeat(64) }] } });
  const lines = packList(root, opts(dir, ["creative", "extra"]));
  assert.deepEqual(lines, ["creative — The creative pack", "  added to this project", "extra — The extra pack", "  not added"]);
  assert.deepEqual(packList(project(), opts(dir, [])), ["No packs are shipped with this version of SAF."]);
});

test("PACK-AC-15 pack add --update lists the difference and writes nothing; with --yes it replaces the folder and the hash", () => {
  const dir = shippedDir();
  const root = project();
  assert.equal(packAdd(root, "creative", { yes: true }, opts(dir)).code, 0);
  const oldHash = JSON.parse(read(root, "saf.config.json")).skills.external[0].sha256;
  write(dir, "creative/skills/mood-board/SKILL.md", skillText("mood-board", "A newer body."));
  write(dir, "creative/skills/mood-board/extra.md", "# new\n");
  write(root, "packs/creative/stray.md", "mine\n");
  const before = { files: tree(root), config: read(root, "saf.config.json") };
  const show = packAdd(root, "creative", { update: true }, opts(dir));
  assert.equal(show.code, 0, show.err.join("\n"));
  const text = show.out.join("\n");
  assert.match(text, /Difference between packs\/creative and the shipped pack \(3\):/);
  assert.match(text, /differs in packs\/creative: skills\/mood-board\/SKILL\.md/);
  assert.match(text, /missing in packs\/creative: skills\/mood-board\/extra\.md/);
  assert.match(text, /only in packs\/creative: stray\.md/);
  assert.match(text, /pack add creative --update --yes$/);
  assert.deepEqual({ files: tree(root), config: read(root, "saf.config.json") }, before, "--update alone writes nothing");

  const done = packAdd(root, "creative", { update: true, yes: true }, opts(dir));
  assert.equal(done.code, 0, done.err.join("\n"));
  assert.deepEqual(tree(root, "packs/creative"), Object.fromEntries(Object.entries(tree(dir, "creative")).map(([k, v]) => [`packs/${k}`, v])));
  const entries = JSON.parse(read(root, "saf.config.json")).skills.external;
  assert.equal(entries.length, 1);
  assert.notEqual(entries[0].sha256, oldHash);
  assert.equal(entries[0].sha256, readPack(at(root, "packs/creative")).hash);
  assert.deepEqual(readdirSync(join(root, "packs")), ["creative"], "no staging folder is left");
  assert.equal(packAdd(project(), "creative", { update: true }, opts(dir)).code, 1, "--update with no copy to update is refused");
});

/** An engine as a project holds it: `tools/saf/` with a shipped pack folder and its name in PACKS_SHIPPED (the copy of packs.mjs is edited, never the kit). */
function engineWithPack(root, name = "creative") {
  const lines = readFileSync(join(root, "tools/saf/lib/packs.mjs"), "utf8");
  write(root, "tools/saf/lib/fixture-packs.mjs", lines);
  write(root, "tools/saf/lib/packs.mjs", `export * from "./fixture-packs.mjs";\nexport const PACKS_SHIPPED = [${JSON.stringify(name)}];\n`);
  rmSync(join(root, "tools/saf/packs", name), { recursive: true, force: true });
  const src = shippedDir({ [name]: ["mood-board"] });
  cpSync(join(src, name), join(root, "tools/saf/packs", name), { recursive: true });
}
const cli = (root, ...args) => spawnSync(process.execPath, [join(root, "tools/saf/bin/saf.mjs"), "pack", ...args], { cwd: root, encoding: "utf8" });

test("PACK-AC-12 a fresh init ends with tools/saf/packs/ and pack add run from that copy copies the pack and adds the entry", async () => {
  const root = gitRepo();
  await init(root, { answers: { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } }, now: new Date("2026-01-02T03:04:05Z") });
  assert.ok(existsSync(join(root, "tools/saf/packs/README.md")), "the packs folder is part of the engine copy");
  for (const name of PACKS_SHIPPED) assert.deepEqual(tree(root, `tools/saf/packs/${name}`), Object.fromEntries(Object.entries(tree(PACKS_DIR, name)).map(([k, v]) => [`tools/saf/packs/${k}`, v])), name);
  engineWithPack(root);
  const list = cli(root, "list");
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /^creative — The creative pack\n {2}not added\n$/);
  const dry = cli(root, "add", "creative");
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(!existsSync(join(root, "packs")));
  const yes = cli(root, "add", "creative", "--yes");
  assert.equal(yes.status, 0, yes.stderr);
  assert.ok(existsSync(join(root, "packs/creative/saf-pack.json")));
  const config = JSON.parse(read(root, "saf.config.json"));
  assert.deepEqual(config.skills.external, [{ path: "packs/creative", sha256: readPack(at(root, "packs/creative")).hash }]);
  assert.match(cli(root, "list").stdout, /added to this project/);
});

test("PACK-AC-13 pack add and pack list take the flags they name, each once; anything else is a usage error (exit 2) that writes nothing", async () => {
  const root = gitRepo();
  await init(root, { answers: { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } }, now: new Date("2026-01-02T03:04:05Z") });
  engineWithPack(root);
  const before = read(root, "saf.config.json");
  for (const args of [["add"], ["add", "creative", "creative"], ["add", "creative", "--yes", "--yes"], ["add", "creative", "--update", "--update"], ["add", "creative", "--force"], ["add", "creative", "--yes=1"], ["list", "--yes"], ["list", "creative"], ["show"], ["add", "--yes"]]) {
    const res = cli(root, ...args);
    assert.equal(res.status, 2, args.join(" "));
    assert.match(res.stderr, /^usage: pack /);
    assert.equal(res.stdout, "");
  }
  assert.ok(!existsSync(join(root, "packs")));
  assert.equal(read(root, "saf.config.json"), before);
  assert.equal(cli(root, "add", "nope").status, 1);
});

test("PACK-AC-12 the run without --yes says what --yes will do: copy, change the hash, or nothing", () => {
  const dir = shippedDir();
  const root = project();
  assert.match(packAdd(root, "creative", {}, opts(dir)).out.join("\n"), /To copy this pack to packs\/creative and add its entry to saf\.config\.json, run: /);
  packAdd(root, "creative", { yes: true }, opts(dir));
  const nothing = packAdd(root, "creative", {}, opts(dir)).out.join("\n");
  assert.match(nothing, /Nothing to do: packs\/creative equals the shipped pack and its entry in saf\.config\.json is in place\./);
  assert.match(nothing, /node tools\/saf\/bin\/saf\.mjs pack add creative --yes$/);
  const stale = JSON.parse(read(root, "saf.config.json"));
  stale.skills.external[0].sha256 = "0".repeat(64);
  write(root, "saf.config.json", stale);
  assert.match(packAdd(root, "creative", {}, opts(dir)).out.join("\n"), /To change the hash of its entry in saf\.config\.json, run: /);
});

test("PACK-AC-15 when the config cannot be written after the folder was replaced, the old folder is put back and a hidden user folder is left alone", (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("directory permissions are not enforced here");
  const dir = shippedDir();
  const root = project();
  packAdd(root, "creative", { yes: true }, opts(dir));
  write(dir, "creative/skills/mood-board/SKILL.md", skillText("mood-board", "newer"));
  write(root, "packs/.creative.mine/keep.md", "mine\n");
  const before = tree(root, "packs");
  const config = read(root, "saf.config.json");
  chmodSync(root, 0o555);
  let res;
  try {
    res = packAdd(root, "creative", { update: true, yes: true }, opts(dir));
  } finally {
    chmodSync(root, 0o755);
  }
  assert.equal(res.code, 1);
  assert.match(res.err.join("\n"), /the old folder was put back/);
  assert.deepEqual(tree(root, "packs"), before);
  assert.equal(read(root, "saf.config.json"), config);
});

test("PACK-AC-14 pack list says so when saf.config.json cannot be read", () => {
  const dir = shippedDir();
  const root = project();
  writeFileSync(join(root, "saf.config.json"), "{ nope");
  const lines = packList(root, opts(dir));
  assert.deepEqual(lines.slice(0, 2), ["creative — The creative pack", "  not added"]);
  assert.equal(lines.at(-1), "Note: saf.config.json cannot be read as a JSON object, so no pack is marked as added.");
});

test("the shipped packs folder holds a README and every name in PACKS_SHIPPED is a valid pack", () => {
  assert.ok(existsSync(join(PACKS_DIR, "README.md")));
  for (const name of PACKS_SHIPPED) assert.equal(readPack(join(PACKS_DIR, name)).ok, true, name);
  assert.equal(dirname(PACKS_DIR), join(REPO, "kit", "tools-saf"));
});

// Interrupt real filesystem operations in a child without adding test switches to the engine.
for (const point of ["backup", "publish", "config", "rollback", "first"]) {
  test(`PACK-AC-15 recovery after ${point}`, () => {
    const root = project();
    const dir = shippedDir();
    const update = point !== "first";
    if (update) assert.equal(packAdd(root, "creative", { yes: true }, opts(dir)).code, 0);
    const original = tree(join(root, "packs", "creative"));
    write(dir, "creative/skills/mood-board/SKILL.md", skillText("mood-board", "v2"));
    const dest = join(root, "packs", "creative");
    const file = join(root, "saf.config.json");
    const script = `
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const rename = fs.renameSync;
      const point = ${JSON.stringify(point)};
      fs.renameSync = (a, b) => {
        const config = b === ${JSON.stringify(file)};
        if (config && ["rollback", "first"].includes(point) || point === "rollback" && a.endsWith("old")) throw new Error("fault");
        rename(a, b);
        if (point === "backup" && b.endsWith("old") || point === "publish" && b === ${JSON.stringify(dest)} || point === "config" && config) process.exit(77);
      };
      syncBuiltinESMExports();
      const { packAdd } = await import(${JSON.stringify(pathToFileURL(join(REPO, "kit/tools-saf/lib/generate.mjs")).href)});
      const result = packAdd(${JSON.stringify(root)}, "creative", { yes: true, update: ${update} }, ${JSON.stringify(opts(dir))});
      process.exit(result.code);
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
    assert.equal(child.status, ["rollback", "first"].includes(point) ? 1 : 77, child.stderr);
    if (!update) assert.ok(!existsSync(dest));
    if (point === "rollback") {
      const work = readdirSync(join(root, "packs")).find((n) => n.startsWith(".creative.saf-"));
      assert.deepEqual(tree(join(root, "packs", work, "old")), original);
    }
    const snapshot = tree(root, "packs");
    packAdd(root, "creative", { update }, opts(dir));
    assert.deepEqual(tree(root, "packs"), snapshot);
    const result = packAdd(root, "creative", { yes: true, update }, opts(dir));
    assert.equal(result.code, 0, result.err.join(" "));
    assert.deepEqual(tree(dest), tree(join(dir, "creative")));
    assert.equal(JSON.parse(read(root, "saf.config.json")).skills.external[0].sha256, readPack(dest).hash);
  });
}

test("PACK-AC-12 PACK-AC-15 CLI prints preview and update differences before writing", async () => {
  const root = gitRepo();
  await init(root);
  engineWithPack(root);
  write(root, "interrupt.cjs", `
    const fs = require("node:fs");
    const mkdir = fs.mkdirSync;
    fs.mkdirSync = (dir, ...args) => {
      if (dir === require("node:path").join(process.cwd(), "packs")) process.exit(77);
      return mkdir(dir, ...args);
    };
    require("node:module").syncBuiltinESMExports();
  `);
  for (const update of [false, true]) {
    const args = ["add", "creative", ...(update ? ["--update"] : []), "--yes"];
    const interrupted = spawnSync(process.execPath, ["--require", "./interrupt.cjs", "tools/saf/bin/saf.mjs", "pack", ...args], { cwd: root, encoding: "utf8" });
    assert.equal(interrupted.status, 77, interrupted.stderr);
    assert.match(interrupted.stdout, /^Pack creative 1\.0\.0/);
    if (update) assert.match(interrupted.stdout, /Difference between packs\/creative[\s\S]*mood-board\/SKILL.md/);
    const result = cli(root, ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.match(/^Pack creative /gm)?.length, 1);
    if (!update) write(root, "tools/saf/packs/creative/skills/mood-board/SKILL.md", skillText("mood-board", "new version"));
  }
});

test("PACK-AC-15 update refuses .git directories and gitfiles before replacing the local pack", () => {
  for (const metadata of [".git/HEAD", ".git", "nested/.git/HEAD"]) {
    const root = project();
    const dir = shippedDir();
    assert.equal(packAdd(root, "creative", { yes: true }, opts(dir)).code, 0);
    write(root, "packs/creative/" + metadata, "private history marker");
    write(dir, "creative/skills/mood-board/SKILL.md", skillText("mood-board", "v2"));
    const before = tree(root);
    for (const yes of [false, true]) {
      const result = packAdd(root, "creative", { update: true, yes }, opts(dir));
      assert.equal(result.code, 1);
      assert.match(result.err.join(" "), /\.git/);
      assert.doesNotMatch([...result.out, ...result.err].join(" "), /private history marker/);
      assert.deepEqual(tree(root), before);
    }
  }
});

test("PACK-AC-13 preview and apply both refuse a regular file at packs (B-244)", () => {
  const root = project();
  const dir = shippedDir();
  write(root, "packs", "untouched");
  const before = tree(root);
  for (const yes of [false, true]) {
    const result = packAdd(root, "creative", { yes }, opts(dir));
    assert.equal(result.code, 1);
    assert.match(result.err.join(" "), /packs is not a folder/);
    assert.deepEqual(tree(root), before);
  }
});

test("PACK-AC-15 recovery notices escape paths before display (B-245)", () => {
  if (process.platform === "win32") return;
  const root = join(project(), "project\nname");
  const dir = shippedDir();
  write(root, "packs/.creative.saf-0123456789abcdef01234567/pending.json", {});
  for (const yes of [false, true]) {
    const result = packAdd(root, "creative", { yes }, opts(dir));
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.err.join(" "), /[\r\n]/);
    assert.match(result.err.join(" "), /pending|recovery/i);
  }
});

test("PACK-AC-13 invalid config diagnostics never echo user-supplied keys or values", () => {
  const dir = shippedDir();
  const root = project({ "fixture-key\n\u001b[31m": "fixture-value" });
  const before = tree(root);
  for (const yes of [false, true]) {
    const result = packAdd(root, "creative", { yes }, opts(dir));
    assert.equal(result.code, 1);
    assert.match(result.err.join(" "), /saf\.config\.json/);
    assert.doesNotMatch(result.err.join(" "), /fixture-|[\n\r\u001b]/);
    assert.deepEqual(tree(root), before);
  }
});

test("PACK-AC-12 CLI fixture isolates a populated registry and earlier creative files", async () => {
  const root = gitRepo();
  await init(root);
  write(root, "tools/saf/packs/creative/obsolete.md", "old");
  const source = read(root, "tools/saf/lib/packs.mjs");
  write(root, "tools/saf/lib/packs.mjs", source.replace("export const PACKS_SHIPPED = [];", 'export const PACKS_SHIPPED = ["creative", "more"];'));
  engineWithPack(root);
  assert.equal(cli(root, "add", "creative", "--yes").status, 0);
  assert.ok(!existsSync(join(root, "packs/creative/obsolete.md")));
  assert.doesNotMatch(cli(root, "list").stdout, /more/);
});
