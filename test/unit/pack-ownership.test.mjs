import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, lib, tmp, write } from "../helpers.mjs";

/** Ownership recovery (rules 10, 11 and 17, T-M7-29, B-192). */
const { generate: gen, refreshKitFiles } = await lib("generate.mjs");
const { readPack } = await lib("packs.mjs");
after(cleanup);

const generate = (root, a) => gen(root, a).report;
const at = (root, rel) => join(root, ...rel.split("/"));
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const manifestOf = (root) => JSON.parse(read(root, ".saf/manifest.json"));
const skillText = (name, body = "Run {{cmd.taskVerify}} first.") => `---\nname: ${name}\ndescription: Does ${name} things\n---\n\n# ${name}\n\n${body}\n`;
const answers = (...external) => ({ stack: { packageManager: "npm" }, models: { pairing: "off" }, skills: { packs: [], external } });
const entry = (dir, path = dir) => ({ path, sha256: readPack(dir).hash });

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
/** B-192: one pack's record cannot be read, another entry that only lists the same folder fails too. */
test("PACK-AC-11 an unreadable record keeps the skill folders, records them under the pack again and warns, in setup, setup again and upgrade; the failing entry that lists the same skill owns nothing", () => {
  const a = tmp("saf-src-a-");
  write(a, "saf-pack.json", { name: "team-pack", version: "1.0.0", description: "A", skills: ["alpha", "beta"] });
  for (const s of ["alpha", "beta"]) write(a, `skills/${s}/SKILL.md`, skillText(s));
  const b = tmp("saf-src-b-");
  write(b, "saf-pack.json", { name: "other-pack", version: "1.0.0", description: "B", skills: ["alpha", "gamma"] });
  for (const s of ["alpha", "gamma"]) write(b, `skills/${s}/SKILL.md`, skillText(s));
  const root = tmp("saf-b192-");
  const entryA = entry(a);
  assert.deepEqual(generate(root, answers(entryA)).warnings.filter((w) => /skill pack/.test(w)), []);
  const installed = tree(root, ".claude/skills");
  rmSync(a, { recursive: true, force: true }); // A can no longer be read: its entry fails, the folders stay
  const entryB = { path: b, sha256: "0".repeat(64) }; // B lists alpha too, but its hash does not match
  const breakRecord = () => {
    const m = manifestOf(root);
    m.packs["team-pack"].skills = "alpha";
    writeFileSync(at(root, ".saf/manifest.json"), `${JSON.stringify(m, null, 2)}\n`);
  };
  const check = (when, report) => {
    assert.deepEqual(tree(root, ".claude/skills"), installed, `${when}: the files are byte-equal`);
    const packs = manifestOf(root).packs;
    assert.deepEqual(packs["team-pack"].skills, ["alpha", "beta"], `${when}: recorded under the pack again`);
    assert.equal(packs["other-pack"], undefined, `${when}: the failing entry owns nothing`);
    assert.ok(report.warnings.some((w) => /record was rebuilt/.test(w) && /alpha, beta/.test(w)), `${when}: ${report.warnings.join(" | ")}`);
    assert.ok(report.warnings.some((w) => /content hash is now/.test(w)), `${when}: the mismatch is still reported`);
  };
  breakRecord();
  check("setup", generate(root, answers(entryB, entryA)));
  check("setup again", generate(root, answers(entryB, entryA)));
  check("upgrade", refreshKitFiles(root));
});

test("PACK-AC-11 the rebuilt-record warning prints folder names as safe text", () => {
  const a = tmp("saf-src-esc-");
  write(a, "saf-pack.json", { name: "team-pack", version: "1.0.0", description: "A", skills: ["alpha"] });
  write(a, "skills/alpha/SKILL.md", skillText("alpha"));
  const root = tmp("saf-b192-esc-");
  const e = entry(a);
  generate(root, answers(e));
  const esc = String.fromCharCode(27);
  const m = manifestOf(root);
  m.packs["team-pack"].skills = "alpha";
  const installed = tree(root, ".claude/skills");
  // Recovery reads folder names from the manifest, which may have come from another OS.
  const name = `bad${esc}[31mname`;
  m.files[`.claude/skills/${name}/SKILL.md`] = m.files[".claude/skills/alpha/SKILL.md"];
  writeFileSync(at(root, ".saf/manifest.json"), `${JSON.stringify(m, null, 2)}\n`);
  rmSync(a, { recursive: true, force: true });
  const report = refreshKitFiles(root);
  const text = report.warnings.join("\n");
  assert.deepEqual(tree(root, ".claude/skills"), installed);
  assert.deepEqual(manifestOf(root).packs["team-pack"].skills, ["alpha", name]);
  assert.match(text, /record was rebuilt/);
  assert.ok(!text.includes(esc), "no terminal escape reaches the output");
  assert.ok(text.includes("bad?[31mname"), `the escaped name is printed as safe text: ${text}`);
});

test("PACK-AC-11 with the whole packs record unreadable, each waiting entry first takes the folder its own pack lists, so a later pack's folder survives the first pack's reinstall", () => {
  const make = (name, skill) => {
    const dir = tmp(`saf-src-${name}-`);
    write(dir, "saf-pack.json", { name, version: "1.0.0", description: name, skills: [skill] });
    write(dir, `skills/${skill}/SKILL.md`, skillText(skill));
    return dir;
  };
  const a = make("pack-a", "alpha");
  const b = make("pack-b", "xray");
  const root = tmp("saf-b192-two-");
  const [ea, eb] = [entry(a), entry(b)];
  generate(root, answers(ea, eb));
  const installed = tree(root, ".claude/skills");
  const m = manifestOf(root);
  m.packs = "broken";
  writeFileSync(at(root, ".saf/manifest.json"), `${JSON.stringify(m, null, 2)}\n`);
  const wrong = (e) => ({ ...e, sha256: "0".repeat(64) });
  const report = generate(root, answers(wrong(ea), wrong(eb)));
  assert.deepEqual(tree(root, ".claude/skills"), installed);
  const packs = manifestOf(root).packs;
  assert.deepEqual(packs["pack-a"].skills, ["alpha"], report.warnings.join(" | "));
  assert.deepEqual(packs["pack-b"].skills, ["xray"]);
  const mismatches = report.warnings.filter((w) => w.includes("content hash is now"));
  assert.equal(mismatches.length, 2);
  for (const message of mismatches) assert.doesNotMatch(message, /files that would change/);
  generate(root, answers(ea, wrong(eb))); // A is fixed, B still mismatched
  assert.deepEqual(tree(root, ".claude/skills"), installed, "B's folder is not retired");
  assert.deepEqual(manifestOf(root).packs["pack-b"].skills, ["xray"]);
});

test("PACK-AC-11 three waiting packs survive reverse order and repeated setup", () => {
  const dir = shippedDir({ first: ["alpha"], second: ["beta"], third: ["gamma"] });
  const entries = ["first", "second", "third"].map((n) => entry(join(dir, n)));
  for (const order of [entries, [...entries].reverse()]) {
    const root = project();
    generate(root, answers(...order));
    const original = tree(root, ".claude/skills");
    write(root, ".saf/manifest.json", { ...manifestOf(root), packs: null });
    const stale = order.map((e) => ({ ...e, sha256: "0".repeat(64) }));
    for (let i = 0; i <= order.length; i++) {
      generate(root, answers(...order.slice(0, i), ...stale.slice(i)));
      assert.deepEqual(tree(root, ".claude/skills"), original);
      assert.deepEqual(manifestOf(root).packs.second.skills, ["beta"]);
    }
  }
});

test("PACK-AC-11 a null record matched by name survives a hash mismatch and upgrade", () => {
  const root = project();
  const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
  const a = entry(join(dir, "first"));
  const b = entry(join(dir, "second"));
  generate(root, answers(a, b));
  const before = tree(root, ".claude/skills");
  const manifest = manifestOf(root);
  manifest.packs.second = null;
  write(root, ".saf/manifest.json", manifest);
  const stale = { ...b, sha256: "0".repeat(64) };
  const report = generate(root, answers(a, stale));
  assert.deepEqual(manifestOf(root).packs.second?.skills, ["beta"]);
  assert.ok(report.warnings.some((w) => /record was rebuilt/.test(w) && w.includes("beta")));
  assert.deepEqual(tree(root, ".claude/skills"), before);
  generate(root, answers(stale, a));
  refreshKitFiles(root);
  assert.deepEqual(tree(root, ".claude/skills"), before);
  assert.deepEqual(manifestOf(root).packs.first.skills, ["alpha"]);
});

test("PACK-AC-11 missing source and null record keep the installed folder through setup and upgrade", () => {
  const root = project();
  const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
  const a = entry(join(dir, "first"));
  const b = entry(join(dir, "second"));
  generate(root, answers(a, b));
  const installed = tree(root, ".claude/skills");
  const m = manifestOf(root);
  m.packs.first = null;
  write(root, ".saf/manifest.json", m);
  rmSync(a.path, { recursive: true });
  const report = generate(root, answers(b, a));
  assert.deepEqual(manifestOf(root).packs.first?.skills, ["alpha"]);
  assert.ok(report.warnings.some((line) => /record was rebuilt/.test(line)));
  generate(root, answers(a, b));
  refreshKitFiles(root);
  assert.deepEqual(tree(root, ".claude/skills"), installed);
  generate(root, answers(b));
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
});

test("PACK-AC-11 ambiguous folders survive either order and a misleading pack's return or removal", () => {
  for (const reverse of [false, true]) for (const restore of [false, true]) {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    const config = () => reverse ? answers(b, a) : answers(a, b);
    generate(root, config());
    const installed = tree(root, ".claude/skills/alpha");
    const m = manifestOf(root);
    m.packs.first.skills = null;
    m.packs.second.skills = null;
    write(root, ".saf/manifest.json", m);
    rmSync(a.path, { recursive: true });
    const original = read(b.path, "saf-pack.json");
    write(b.path, "saf-pack.json", { ...JSON.parse(original), skills: ["alpha", "beta"] });
    write(b.path, "skills/alpha/SKILL.md", skillText("alpha", "misleading"));
    generate(root, config());
    generate(root, config());
    refreshKitFiles(root);
    const records = manifestOf(root).packs;
    for (const key of ["first", "second"]) assert.deepEqual(records[key].pending, ["alpha", "beta"]);
    assert.ok(!records.second.skills.includes("alpha"));
    write(b.path, "saf-pack.json", original);
    rmSync(join(b.path, "skills/alpha"), { recursive: true });
    generate(root, restore ? config() : answers(a));
    refreshKitFiles(root);
    assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
    if (restore) assert.deepEqual(manifestOf(root).packs.second.skills, ["beta"]);
    generate(root, restore ? answers(b) : answers());
    assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
  }
});

for (const reverse of [false, true]) {
  test(`PACK-AC-11 name reuse cannot consume a null record at another path (reverse=${reverse})`, () => {
    const root = project();
    const original = join(shippedDir({ "pack-x": ["alpha"] }), "pack-x");
    const replacement = join(shippedDir({ "pack-x": ["beta"] }), "pack-x");
    const a = entry(original);
    const b = entry(replacement);
    generate(root, answers(a));
    const installed = tree(root, ".claude/skills/alpha");
    const m = manifestOf(root);
    m.packs["pack-x"] = null;
    write(root, ".saf/manifest.json", m);
    write(original, "saf-pack.json", { name: "pack-y", version: "1.0.0", description: "renamed", skills: ["alpha"] });
    const config = reverse ? answers(a, b) : answers(b, a);
    for (const run of [() => generate(root, config), () => generate(root, config), () => refreshKitFiles(root)]) {
      run();
      assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
      const records = Object.values(manifestOf(root).packs);
      assert.deepEqual(records.find((r) => r.path === original)?.skills, ["alpha"]);
      assert.deepEqual(records.find((r) => r.path === replacement)?.skills, ["beta"]);
    }
    generate(root, answers(b));
    assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
  });

  for (const extra of [false, true]) test(`PACK-AC-11 a skipped link cannot claim another owner's notes (reverse=${reverse}, extra=${extra})`, (t) => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: extra ? ["alpha", "beta"] : ["alpha"] });
    write(dir, "first/skills/alpha/notes.md", "retain me");
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    generate(root, answers(a));
    const m = manifestOf(root);
    m.packs.first.skills = null;
    write(root, ".saf/manifest.json", m);
    rmSync(a.path, { recursive: true });
    const link = at(root, ".claude/skills/alpha/SKILL.md");
    rmSync(link);
    write(dir, "outside.md", "never change");
    try {
      symlinkSync(join(dir, "outside.md"), link);
    } catch (e) {
      if (["EPERM", "EACCES", "ENOSYS", "UNKNOWN"].includes(e.code)) return t.skip("symlink unavailable");
      throw e;
    }
    const config = reverse ? answers(a, b) : answers(b, a);
    for (const run of [() => generate(root, config), () => generate(root, config), () => refreshKitFiles(root)]) {
      run();
      assert.equal(read(root, ".claude/skills/alpha/notes.md"), "retain me");
      assert.equal(read(dir, "outside.md"), "never change");
      assert.deepEqual(manifestOf(root).packs.first.skills, ["alpha"]);
      assert.deepEqual(manifestOf(root).packs.second?.skills, extra ? ["beta"] : undefined);
    }
  });
}

for (const reverse of [false, true]) for (const mode of ["edited", "same", "same without notes"]) {
  test(`PACK-AC-11 upgrade first: a skipped ${mode} destination cannot claim the folder (reverse=${reverse})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["alpha"] });
    if (mode !== "same without notes") write(dir, "first/skills/alpha/notes.md", "retain me");
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    generate(root, answers(a));
    const m = manifestOf(root);
    m.packs.first.skills = null;
    write(root, ".saf/manifest.json", m);
    rmSync(a.path, { recursive: true });
    if (mode === "edited") write(root, ".claude/skills/alpha/SKILL.md", "local changes");
    const installed = tree(root, ".claude/skills/alpha");
    const config = reverse ? answers(a, b) : answers(b, a);
    const saved = JSON.parse(read(root, "saf.config.json"));
    saved.skills.external = config.skills.external;
    write(root, "saf.config.json", saved);
    for (const run of [() => refreshKitFiles(root), () => generate(root, config), () => refreshKitFiles(root)]) {
      run();
      assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
      assert.deepEqual(manifestOf(root).packs.first.skills, ["alpha"]);
      assert.equal(manifestOf(root).packs.second, undefined);
    }
  });
}

test("PACK-AC-11 missing packs field keeps installed skills while the source is unavailable", () => {
  const root = project();
  const a = entry(join(shippedDir({ first: ["alpha"] }), "first"));
  generate(root, answers(a));
  const installed = tree(root, ".claude/skills/alpha");
  const m = manifestOf(root);
  delete m.packs;
  write(root, ".saf/manifest.json", m);
  rmSync(a.path, { recursive: true });
  for (const run of [() => refreshKitFiles(root), () => generate(root, answers(a)), () => refreshKitFiles(root)]) {
    const report = run();
    assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
    assert.ok(report.warnings.some((line) => /record was rebuilt/.test(line)));
  }
});

for (const reverse of [false, true]) for (const damage of ["skills", "missing", "legacy", "new pack"]) {
  test(`PACK-AC-11 B owning beta cannot take an identical alpha from missing A (${damage}, reverse=${reverse})`, () => {
    for (const upgradeFirst of [false, true]) {
      const root = project();
      const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
      const a = entry(join(dir, "first"));
      const b = entry(join(dir, "second"));
      generate(root, damage === "new pack" ? answers(a) : answers(a, b));
      const installed = tree(root, ".claude/skills/alpha");
      const m = manifestOf(root);
      if (damage === "skills") m.packs.first.skills = null;
      else delete m.packs;
      if (damage === "legacy") delete m.skillOwners;
      write(root, ".saf/manifest.json", m);
      rmSync(a.path, { recursive: true });
      const info = JSON.parse(read(b.path, "saf-pack.json"));
      write(b.path, "saf-pack.json", { ...info, skills: ["alpha", "beta"] });
      write(b.path, "skills/alpha/SKILL.md", skillText("alpha"));
      const updated = entry(b.path);
      const config = reverse ? answers(a, updated) : answers(updated, a);
      const saved = JSON.parse(read(root, "saf.config.json"));
      saved.skills.external = config.skills.external;
      write(root, "saf.config.json", saved);
      const setup = () => generate(root, config);
      for (const run of [upgradeFirst ? () => refreshKitFiles(root) : setup, setup, () => refreshKitFiles(root)]) {
        const report = run();
        assert.ok(report.warnings.some((line) => /record was rebuilt/.test(line) && line.includes("alpha")));
        assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
        if (damage !== "legacy") assert.equal(manifestOf(root).skillOwners.alpha, a.path);
      }
      const records = Object.values(manifestOf(root).packs);
      assert.ok(records.find((r) => r.path === a.path)?.skills.includes("alpha"));
      assert.ok(!records.find((r) => r.path === b.path)?.skills.includes("alpha"));
      generate(root, answers(a));
      refreshKitFiles(root);
      assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
      if (damage !== "legacy") assert.ok(!existsSync(at(root, ".claude/skills/beta/SKILL.md")));
      generate(root, answers());
      assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
      assert.equal(manifestOf(root).skillOwners, undefined);
    }
  });
}

for (const reverse of [false, true]) for (const extra of [false, true]) {
  for (const change of [false, true]) test(`PACK-AC-11 legacy recovery keeps beta when A returns (reverse=${reverse}, extra=${extra}, change=${change})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    generate(root, answers(a, b));
    const beta = tree(root, ".claude/skills/beta");
    const m = manifestOf(root);
    delete m.packs;
    delete m.skillOwners;
    write(root, ".saf/manifest.json", m);
    const source = read(a.path, "saf-pack.json");
    rmSync(join(a.path, "saf-pack.json"));
    if (extra) {
      const info = JSON.parse(read(b.path, "saf-pack.json"));
      write(b.path, "saf-pack.json", { ...info, skills: ["beta", "gamma"] });
      write(b.path, "skills/gamma/SKILL.md", skillText("gamma"));
    }
    const current = entry(b.path);
    let config = reverse ? answers(current, a) : answers(a, current);
    const saved = JSON.parse(read(root, "saf.config.json"));
    saved.skills.external = config.skills.external;
    write(root, "saf.config.json", saved);
    if (change) refreshKitFiles(root);
    for (const restored of [false, true]) {
      if (restored) {
        write(a.path, "saf-pack.json", source);
        if (change) write(a.path, "skills/alpha/SKILL.md", skillText("alpha", "new alpha"));
        const restoredA = entry(a.path);
        config = reverse ? answers(current, restoredA) : answers(restoredA, current);
      }
      for (const run of [() => generate(root, config), () => generate(root, config), () => refreshKitFiles(root)]) {
        run();
        assert.deepEqual(tree(root, ".claude/skills/beta"), beta);
        assert.ok(existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
        if (extra) assert.equal(manifestOf(root).skillOwners.gamma, b.path);
      }
    }
    generate(root, answers(current));
    assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
    const settled = tree(root, ".claude/skills");
    refreshKitFiles(root);
    assert.deepEqual(tree(root, ".claude/skills"), settled);
    assert.deepEqual(tree(root, ".claude/skills/beta"), beta);
    rmSync(b.path, { recursive: true });
    refreshKitFiles(root);
    assert.deepEqual(tree(root, ".claude/skills/beta"), beta);
    generate(root, answers());
    assert.ok(!existsSync(at(root, ".claude/skills/beta/SKILL.md")));
  });
}

for (const upgrade of [false, true]) {
  test(`PACK-AC-11 historical owner keeps an edited sibling after source loss (upgrade=${upgrade})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha", "beta"] });
    write(dir, "first/skills/beta/notes.md", "original");
    const a = entry(join(dir, "first"));
    generate(root, answers(a));
    const m = manifestOf(root);
    m.packs.first.skills = null;
    write(root, ".saf/manifest.json", m);
    write(root, ".claude/skills/beta/notes.md", "edited");
    const original = tree(root, ".claude/skills/beta");
    if (upgrade) refreshKitFiles(root);
    else generate(root, answers(a));
    assert.equal(manifestOf(root).skillOwners.beta, a.path);
    rmSync(a.path, { recursive: true });
    refreshKitFiles(root);
    generate(root, answers(a));
    assert.deepEqual(tree(root, ".claude/skills/beta"), original);
    generate(root, answers());
    assert.deepEqual(tree(root, ".claude/skills/beta"), { ".claude/skills/beta/notes.md": "edited" });
  });

  for (const legacy of [true, false]) test(`PACK-AC-11 first mismatch warning identifies removed files after recovery (upgrade=${upgrade}, legacy=${legacy})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha", "beta"], second: ["gamma"] });
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    generate(root, answers(a, b));
    const m = manifestOf(root);
    m.packs.first.skills = null;
    if (legacy) delete m.packs;
    delete m.skillOwners;
    write(root, ".saf/manifest.json", m);
    const info = JSON.parse(read(a.path, "saf-pack.json"));
    write(a.path, "saf-pack.json", { ...info, skills: ["alpha"] });
    rmSync(join(a.path, "skills/beta"), { recursive: true });
    const report = upgrade ? refreshKitFiles(root) : generate(root, answers(a, b));
    const message = report.warnings.find((w) => w.includes("content hash is now"));
    assert.match(message, /beta\/SKILL.md/);
    assert.doesNotMatch(message, /gamma\/SKILL.md/);
  });
}

for (const upgrade of [false, true]) {
  for (const missing of ["none", "first", "last"]) test(`PACK-AC-11 a removed pack's identical files are installed once for its successor (upgrade=${upgrade}, missing=${missing})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    generate(root, answers(a, b));
    const installed = tree(root, ".claude/skills/alpha");
    const info = JSON.parse(read(b.path, "saf-pack.json"));
    write(b.path, "saf-pack.json", { ...info, skills: ["alpha", "beta"] });
    write(b.path, "skills/alpha/SKILL.md", skillText("alpha"));
    const updated = entry(b.path);
    const saved = JSON.parse(read(root, "saf.config.json"));
    const c = { path: join(dir, "missing"), sha256: "0".repeat(64) };
    saved.skills.external = missing === "none" ? [updated] : missing === "first" ? [c, updated] : [updated, c];
    write(root, "saf.config.json", saved);
    if (upgrade) refreshKitFiles(root);
    else generate(root, answers(...saved.skills.external));
    assert.equal(manifestOf(root).skillOwners.alpha, b.path);
    assert.deepEqual(refreshKitFiles(root).written, []);
    rmSync(b.path, { recursive: true });
    refreshKitFiles(root);
    assert.deepEqual(tree(root, ".claude/skills/alpha"), installed);
  });

  for (const pair of [false, true]) test(`PACK-AC-11 healthy legacy restoration drops omitted notes immediately (upgrade=${upgrade}, pair=${pair})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
    write(dir, "first/skills/alpha/notes.md", "old");
    const a = entry(join(dir, "first"));
    const b = entry(join(dir, "second"));
    const config = () => pair ? answers(entry(a.path), b) : answers(entry(a.path));
    generate(root, config());
    const m = manifestOf(root);
    delete m.packs;
    delete m.skillOwners;
    write(root, ".saf/manifest.json", m);
    rmSync(join(a.path, "skills/alpha/notes.md"));
    const saved = JSON.parse(read(root, "saf.config.json"));
    saved.skills.external = config().skills.external;
    write(root, "saf.config.json", saved);
    if (upgrade) refreshKitFiles(root);
    else generate(root, config());
    assert.ok(!existsSync(at(root, ".claude/skills/alpha/notes.md")));
    const settled = manifestOf(root);
    generate(root, config());
    assert.deepEqual(manifestOf(root), settled);
  });
}

for (const reverse of [false, true]) for (const upgrade of [false, true]) {
  test(`PACK-AC-11 matching local edits stay local through retirement (reverse=${reverse}, upgrade=${upgrade})`, () => {
    const root = project();
    const dir = shippedDir({ first: ["alpha"], second: ["alpha"] });
    const a = entry(join(dir, "first"));
    const local = skillText("alpha", "local edit");
    write(dir, "second/skills/alpha/SKILL.md", local);
    write(dir, "second/skills/alpha/local.md", "local note");
    const b = entry(join(dir, "second"));
    generate(root, answers(a));
    const m = manifestOf(root);
    m.packs.first.skills = null;
    write(root, ".saf/manifest.json", m);
    rmSync(a.path, { recursive: true });
    const rel = ".claude/skills/alpha/SKILL.md";
    write(root, rel, local);
    write(root, ".claude/skills/alpha/local.md", "local note");
    const config = reverse ? answers(b, a) : answers(a, b);
    const saved = JSON.parse(read(root, "saf.config.json"));
    saved.skills.external = config.skills.external;
    write(root, "saf.config.json", saved);
    if (upgrade) refreshKitFiles(root);
    generate(root, config);
    refreshKitFiles(root);
    assert.equal(manifestOf(root).files[rel], m.files[rel]);
    assert.equal(manifestOf(root).files[".claude/skills/alpha/local.md"], undefined);
    generate(root, answers());
    assert.equal(read(root, rel), local);
    assert.equal(read(root, ".claude/skills/alpha/local.md"), "local note");
  });
}

for (const empty of [false, true]) test(`PACK-AC-11 an absent record uses the surviving owner path (empty=${empty})`, () => {
  const root = project();
  const dir = shippedDir({ first: ["alpha"], second: ["beta"] });
  const a = entry(join(dir, "first"));
  const b = entry(join(dir, "second"));
  generate(root, answers(a, b));
  const m = manifestOf(root);
  delete m.packs.first;
  if (empty) m.packs = {};
  write(root, ".saf/manifest.json", m);
  rmSync(a.path, { recursive: true });
  const setup = () => generate(root, answers(b, a));
  for (const run of [empty ? setup : () => refreshKitFiles(root), setup, () => refreshKitFiles(root)]) {
    assert.ok(run().warnings.some((w) => w.includes("record was rebuilt")));
    assert.ok(existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
    assert.deepEqual(Object.values(manifestOf(root).packs).find((r) => r.path === a.path).skills, ["alpha"]);
  }
  generate(root, answers(b));
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")));
});

for (const extra of [false, true]) test(`PACK-AC-11 legacy link alone cannot finish recovery (extra=${extra})`, (t) => {
  const root = project();
  const dir = shippedDir({ first: extra ? ["alpha", "beta"] : ["alpha"] });
  write(dir, "first/skills/alpha/notes.md", "retain me");
  const a = entry(join(dir, "first"));
  generate(root, answers(a));
  const m = manifestOf(root);
  delete m.skillOwners;
  if (extra) delete m.packs;
  else m.packs.first.skills = null;
  write(root, ".saf/manifest.json", m);
  rmSync(join(a.path, "skills/alpha/notes.md"));
  const link = at(root, ".claude/skills/alpha/SKILL.md");
  rmSync(link);
  write(dir, "outside.md", "untouched");
  try { symlinkSync(join(dir, "outside.md"), link); }
  catch (e) {
    if (["EPERM", "EACCES", "ENOSYS", "UNKNOWN"].includes(e.code)) return t.skip("symlink unavailable");
    throw e;
  }
  const setup = () => generate(root, answers(entry(a.path)));
  for (const run of [setup, setup, () => refreshKitFiles(root)]) {
    assert.ok(run().warnings.some((w) => w.includes("record was rebuilt")));
    assert.equal(read(root, ".claude/skills/alpha/notes.md"), "retain me");
    assert.equal(read(dir, "outside.md"), "untouched");
  }
  rmSync(link);
  setup();
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/notes.md")));
  assert.equal(read(dir, "outside.md"), "untouched");
});
