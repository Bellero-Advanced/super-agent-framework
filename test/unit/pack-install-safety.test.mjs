import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { cleanup, lib, tmp, write } from "../helpers.mjs";

/** Pack install safety, second round (docs/specs/skill-packs.md rules 14 and 17 · review backlog B-115 … B-136 · T-M6-12). */
const { generate: gen, planSetup, refreshKitFiles } = await lib("generate.mjs");
const { PACK, packHash, readPack, readChecked } = await lib("packs.mjs");
after(cleanup);

const generate = (root, a) => gen(root, a).report;
const at = (root, rel) => join(root, ...rel.split("/"));
const skillText = (name, body = "Run {{cmd.taskVerify}} first.") => `---\nname: ${name}\ndescription: Does ${name} things\n---\n\n# ${name}\n\n${body}\n`;
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const manifestOf = (root) => JSON.parse(read(root, ".saf/manifest.json"));
const entry = (dir, path = dir) => ({ path, sha256: readPack(dir).hash });
const answers = (...external) => ({ stack: { packageManager: "npm" }, models: { pairing: "off" }, skills: { packs: [], external } });
const project = () => tmp("saf-safety-proj-");

function pack(name = "team-pack", skills = ["alpha", "beta"], body) {
  const root = tmp("saf-safety-src-");
  write(root, "saf-pack.json", { name, version: "1.2.0", description: "Our team skills", skills });
  for (const s of skills) write(root, `skills/${s}/SKILL.md`, skillText(s, body));
  write(root, `skills/${skills[0]}/notes/more.md`, "# more\n");
  return root;
}
function tree(root, rel = "") {
  return Object.fromEntries(readdirSync(join(root, rel), { withFileTypes: true }).flatMap((e) => {
    const p = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? Object.entries(tree(root, p)) : [[p, readFileSync(join(root, p), "utf8")]];
  }));
}
const skillsTree = (root) => tree(root, ".claude/skills");
function link(target, path) {
  try {
    mkdirSync(join(path, ".."), { recursive: true });
    symlinkSync(target, path);
    return true;
  } catch (e) {
    if (["EPERM", "EACCES", "ENOSYS", "UNKNOWN"].includes(e.code)) return false;
    throw e;
  }
}
const warned = (report, re) => report.warnings.filter((w) => re.test(w));

test("PACK-AC-09 (a) a pack whose real folder is the project's .claude, or lies inside it, installs nothing and the warning names .claude", () => {
  const root = project();
  write(root, ".claude/saf-pack.json", { name: "team-pack", version: "1", description: "d", skills: ["alpha"] });
  write(root, ".claude/skills/alpha/SKILL.md", skillText("alpha"));
  const own = join(root, ".claude");
  const before = tree(root, ".claude");
  const report = generate(root, answers({ path: own, sha256: packHash(own, ["skills/alpha/SKILL.md"]) }));
  assert.ok(warned(report, /inside \.claude\/ .*not installed|not installed.*inside \.claude\//).length, report.warnings.join("\n"));
  assert.equal(manifestOf(root).packs, undefined);
  for (const [rel, text] of Object.entries(before)) assert.equal(read(root, rel), text, rel);
  const nested = project();
  write(nested, ".claude/vendor/p/saf-pack.json", { name: "team-pack", version: "1", description: "d", skills: ["alpha"] });
  write(nested, ".claude/vendor/p/skills/alpha/SKILL.md", skillText("alpha"));
  const deep = join(nested, ".claude", "vendor", "p");
  const second = generate(nested, answers({ path: deep, sha256: packHash(deep, ["skills/alpha/SKILL.md"]) }));
  assert.ok(warned(second, /inside \.claude\//).length, second.warnings.join("\n"));
  assert.ok(!existsSync(at(nested, ".claude/skills/alpha")));
});

test("PACK-AC-09 (b) a hand-written skill with no manifest entry is never replaced: the pack installs nothing, the warning names the hand-written skill", () => {
  const src = pack("team-pack", ["team-review"]);
  const root = project();
  write(root, ".claude/skills/team-review/SKILL.md", "my own words\n");
  const report = generate(root, answers(entry(src)));
  assert.ok(warned(report, /hand-written skill/).length, report.warnings.join("\n"));
  assert.equal(read(root, ".claude/skills/team-review/SKILL.md"), "my own words\n");
  assert.equal(manifestOf(root).packs, undefined);
  assert.ok(!existsSync(at(root, "docs/archive/pre-saf/.claude/skills/team-review/SKILL.md")), "nothing was moved aside");
});

test("PACK-AC-09 (c) upgrade never writes through a destination link whose text equals the manifest: the outside file stays and the warning names the link", (t) => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const outside = join(tmp("saf-safety-out-"), "SKILL.md");
  const dest = at(root, ".claude/skills/alpha/SKILL.md");
  writeFileSync(outside, readFileSync(dest));
  rmSync(dest);
  if (!link(outside, dest)) return t.skip("this OS refused to create a symbolic link");
  const sameText = readFileSync(outside, "utf8");
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  const cfgFile = at(root, "saf.config.json");
  const cfg = JSON.parse(readFileSync(cfgFile, "utf8"));
  cfg.skills.external = [entry(src)];
  writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  const report = refreshKitFiles(root);
  assert.equal(readFileSync(outside, "utf8"), sameText);
  assert.ok(warned(report, /\.claude\/skills\/alpha\/SKILL\.md is a symbolic link/).length, report.warnings.join("\n"));
  assert.ok(!report.removed.includes(".claude/skills/alpha/SKILL.md"));
  assert.match(read(root, ".claude/skills/beta/SKILL.md"), /Run npm run task:verify/, "the other files of the pack still install");
  assert.ok(manifestOf(root).files[".claude/skills/alpha/SKILL.md"], "the link's manifest entry stays");
});

test("PACK-AC-10 a pack named like a skill of an earlier pack and a pack named like an earlier pack get different warnings", () => {
  const first = pack("pack-one", ["alpha"]);
  const named = pack("alpha", ["gamma"]);
  const dup = pack("pack-one", ["delta"]);
  const root = project();
  const report = generate(root, answers(entry(first), entry(named), entry(dup)));
  const forSkill = warned(report, /already used by a skill of an earlier pack/);
  const forPack = warned(report, /already used by another pack/);
  assert.equal(forSkill.length, 1, report.warnings.join("\n"));
  assert.ok(forSkill[0].includes(named) || forSkill[0].includes('pack name "alpha"'), forSkill[0]);
  assert.equal(forPack.length, 1, report.warnings.join("\n"));
  assert.match(forPack[0], /pack name "pack-one"/);
  assert.deepEqual(Object.keys(manifestOf(root).packs), ["pack-one"]);
});

test("B-119 a skill named like an earlier pack's name is not a clash: only skill names clash with skill names", () => {
  const first = pack("alpha", ["one"]);
  const second = pack("pack-two", ["alpha"]);
  const root = project();
  const report = generate(root, answers(entry(first), entry(second)));
  assert.deepEqual(warned(report, /skill pack/), [], report.warnings.join("\n"));
  assert.deepEqual(Object.keys(manifestOf(root).packs).sort(), ["alpha", "pack-two"]);
});

test("B-115 an entry refused as a twin of an installed one carries nothing: no file the twin dropped and no record under the old pack name", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  assert.ok(existsSync(at(root, ".claude/skills/alpha/notes/more.md")));
  write(src, "saf-pack.json", { name: "team-pack-2", version: "2.0.0", description: "Renamed", skills: ["alpha", "beta"] });
  rmSync(at(src, "skills/alpha/notes/more.md"));
  const e = entry(src);
  const respelled = `${src}/../${basename(src)}`; // a different text for the same folder
  const report = generate(root, answers(e, { path: respelled, sha256: e.sha256 }));
  assert.ok(warned(report, /already used by another pack/).length, report.warnings.join("\n"));
  assert.deepEqual(Object.keys(manifestOf(root).packs), ["team-pack-2"]);
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/notes/more.md")), "the file the installed twin dropped is not kept");
  assert.equal(manifestOf(root).files[".claude/skills/alpha/notes/more.md"], undefined);
});

test("B-116 a respelled path in the entry still finds the pack's record: a mismatch keeps the installed files", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const installed = skillsTree(root);
  const stale = entry(src).sha256;
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  const report = generate(root, answers({ path: `${src}/../${basename(src)}`, sha256: stale }));
  assert.ok(warned(report, /content hash is now/).length, report.warnings.join("\n"));
  assert.deepEqual(skillsTree(root), installed);
  assert.deepEqual(report.removed, []);
  assert.deepEqual(Object.keys(manifestOf(root).packs), ["team-pack"], "the record stays too");
});

/** Run the same setup twice more: the pack files stay, nothing is removed and the manifest stops changing (rule 10 · "a second run changes nothing"). */
function assertSettled(root, answers_, installed) {
  const first = generate(root, answers_);
  assert.deepEqual(skillsTree(root), installed);
  assert.deepEqual(first.removed, []);
  const manifest = manifestOf(root);
  assert.ok(manifest.packs && typeof manifest.packs === "object" && !Array.isArray(manifest.packs), "a record of the pack is written");
  const skills = Object.values(manifest.packs).flatMap((r) => r.skills);
  assert.deepEqual([...skills].sort(), ["alpha", "beta"], "the record names the skill folders that stayed");
  const second = generate(root, answers_);
  assert.deepEqual(skillsTree(root), installed, "the second run deletes nothing");
  assert.deepEqual(second.removed, []);
  assert.deepEqual(manifestOf(root), manifest, "the manifest is stable");
  const upgraded = refreshKitFiles(root);
  assert.deepEqual(skillsTree(root), installed, "upgrade deletes nothing either");
  assert.deepEqual(upgraded.removed, []);
  assert.deepEqual(manifestOf(root).packs, manifest.packs);
}

test("B-116 a manifest whose packs value is not an object: a pack that cannot install keeps the files it installed before, now and on every later run", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const installed = skillsTree(root);
  const manifest = manifestOf(root);
  manifest.packs = "broken";
  writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  assertSettled(root, answers({ path: src, sha256: "0".repeat(64) }), installed);
});

test("B-136 a packs record whose skills value is not a list never throws and keeps the installed files, now and on every later run", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const installed = skillsTree(root);
  const manifest = manifestOf(root);
  manifest.packs["team-pack"].skills = "alpha";
  writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  let report;
  assert.doesNotThrow(() => {
    report = generate(root, answers({ path: src, sha256: "0".repeat(64) }));
  });
  assert.ok(warned(report, /content hash is now/).length);
  assertSettled(root, answers({ path: src, sha256: "0".repeat(64) }), installed);
  assert.deepEqual(Object.keys(manifestOf(root).packs), ["team-pack"], "the record keeps its key");
});

/** Setup twice and `upgrade` once with the same answers; returns what each run reported and checks the manifest stops changing after the first. */
function runsOf(root, answers_) {
  const first = generate(root, answers_);
  const m1 = manifestOf(root);
  const second = generate(root, answers_);
  const m2 = manifestOf(root);
  const up = refreshKitFiles(root);
  return { first, second, up, m1, m2, m3: manifestOf(root) };
}

test("B-116 an unreadable record of pack A, listed before a valid pack B: A's record holds only A's skills, B installs, and a removed entry's files are retired (rule 11)", () => {
  const a = pack("team-a", ["alpha"]);
  const b = pack("team-b", ["gamma"]);
  const c = pack("team-c", ["delta"]);
  const root = project();
  generate(root, answers(entry(a), entry(b), entry(c)));
  const manifest = manifestOf(root);
  manifest.packs["team-a"].skills = "alpha"; // hand-edited: not a list
  writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
  const stale = entry(a).sha256;
  writeFileSync(at(a, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body.")); // A: hash mismatch, but readable
  const eB = entry(b);
  const run = runsOf(root, answers({ path: a, sha256: stale }, eB)); // C's entry is gone
  for (const [name, report] of [["first", run.first], ["second", run.second], ["upgrade", run.up]]) {
    assert.deepEqual(warned(report, /clashes with/), [], `${name} run: B is not refused as a clash — ${report.warnings.join("\n")}`);
  }
  assert.ok(run.first.removed.includes(".claude/skills/delta/SKILL.md"), "the removed entry's unedited files are retired");
  assert.ok(!existsSync(at(root, ".claude/skills/delta/SKILL.md")) && !existsSync(at(root, ".claude/skills/delta/notes/more.md")), "and stay gone");
  assert.match(read(root, ".claude/skills/gamma/SKILL.md"), /Run npm run task:verify/);
  assert.match(read(root, ".claude/skills/alpha/SKILL.md"), /Run npm run task:verify/, "A's installed files stay byte-identical");
  for (const m of [run.m1, run.m2, run.m3]) {
    assert.deepEqual(m.packs["team-a"].skills, ["alpha"], "A's record holds only A's skills");
    assert.deepEqual(m.packs["team-b"], { path: eB.path, version: "1.2.0", sha256: eB.sha256, skills: ["gamma"] }, "B keeps its own record");
    assert.deepEqual(Object.keys(m.packs).sort(), ["team-a", "team-b"]);
  }
  assert.deepEqual(run.m2, run.m1, "a second run changes nothing");
  assert.deepEqual(run.m3.packs, run.m1.packs);
  assert.deepEqual(run.second.removed, []);
});

test("B-116 an unreadable manifest record: the skill folders no entry owns stay while A's record is rebuilt, and go once A installs again or A's entry is removed (rules 10, 11)", () => {
  for (const how of ["installs again", "entry removed"]) {
    const a = pack("team-a", ["alpha"]);
    const c = pack("team-c", ["delta"]);
    const root = project();
    generate(root, answers(entry(a), entry(c)));
    const manifest = manifestOf(root);
    manifest.packs = "broken"; // no valid record: nobody can say whose delta is
    writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
    writeFileSync(at(a, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
    const stale = { path: a, sha256: "0".repeat(64) };
    const run = runsOf(root, answers(stale)); // C's entry is gone
    assert.ok(warned(run.first, /record .*was rebuilt/).length, run.first.warnings.join("\n"));
    for (const m of [run.m1, run.m2, run.m3]) assert.deepEqual(Object.values(m.packs).flatMap((r) => r.skills).sort(), ["alpha", "delta"], "the rebuilt record owns the folders nobody else owns");
    assert.ok(existsSync(at(root, ".claude/skills/delta/SKILL.md")), "C's files stay while A's record is rebuilt");
    assert.deepEqual(run.second.removed, []);
    assert.deepEqual(run.m2, run.m1);
    const later = how === "installs again" ? answers(entry(a)) : answers();
    const report = generate(root, later);
    assert.ok(report.removed.includes(".claude/skills/delta/SKILL.md"), `${how}: delta is retired`);
    assert.ok(!existsSync(at(root, ".claude/skills/delta/SKILL.md")));
    if (how === "installs again") assert.match(read(root, ".claude/skills/alpha/SKILL.md"), /Changed body/);
    else assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")), "A's own files go with its entry");
  }
});

test("B-116 a readable pack with an unreadable record whose mismatched new content drops a skill: the dropped skill's files stay over setup twice and upgrade", () => {
  const a = pack("team-a", ["alpha", "beta"]);
  const root = project();
  generate(root, answers(entry(a)));
  const installed = skillsTree(root);
  const stale = entry(a).sha256;
  const manifest = manifestOf(root);
  manifest.packs["team-a"].skills = "alpha,beta";
  writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
  write(a, "saf-pack.json", { name: "team-a", version: "2.0.0", description: "Our team skills", skills: ["alpha"] });
  rmSync(at(a, "skills/beta"), { recursive: true });
  const run = runsOf(root, answers({ path: a, sha256: stale }));
  assert.ok(warned(run.first, /record .*was rebuilt/).length, run.first.warnings.join("\n"));
  assert.deepEqual(skillsTree(root), installed, "alpha and beta are byte-identical");
  for (const m of [run.m1, run.m2, run.m3]) assert.deepEqual(m.packs["team-a"].skills, ["alpha", "beta"]);
  assert.deepEqual(run.m2, run.m1);
  assert.deepEqual(run.first.removed.concat(run.second.removed, run.up.removed), []);
});

test("B-116 the record rebuilt for a pack whose folder is gone gets a key no later pack can have, and names only folders no other entry lists", () => {
  const dir = tmp("saf-safety-x-");
  const a = join(dir, "team-x"); // the folder is named like B's pack
  write(a, "saf-pack.json", { name: "team-a", version: "1.0.0", description: "Our team skills", skills: ["alpha"] });
  write(a, "skills/alpha/SKILL.md", skillText("alpha"));
  const b = pack("team-x", ["gamma"]);
  const root = project();
  generate(root, answers(entry(a), entry(b)));
  const manifest = manifestOf(root);
  manifest.packs = "broken";
  writeFileSync(at(root, ".saf/manifest.json"), JSON.stringify(manifest));
  rmSync(a, { recursive: true });
  const eB = entry(b);
  const run = runsOf(root, answers({ path: a, sha256: "0".repeat(64) }, eB));
  assert.ok(warned(run.first, /record .*was rebuilt/).length, run.first.warnings.join("\n"));
  for (const m of [run.m1, run.m2, run.m3]) {
    assert.deepEqual(m.packs["team-x"], { path: eB.path, version: "1.2.0", sha256: eB.sha256, skills: ["gamma"] }, "B's record is B's");
    const mine = Object.entries(m.packs).filter(([k]) => k !== "team-x");
    assert.equal(mine.length, 1);
    assert.ok(mine[0][0].includes(":"), "the key is not a name a pack can have");
    assert.deepEqual(mine[0][1].skills, ["alpha"]);
  }
  assert.deepEqual(run.m2, run.m1);
  assert.deepEqual(run.second.removed, []);
  assert.ok(existsSync(at(root, ".claude/skills/alpha/SKILL.md")) && existsSync(at(root, ".claude/skills/gamma/SKILL.md")));
});

test("B-116 kept files keep a record even when the record's key is used by another pack this run", () => {
  const one = pack("pack-x", ["s-one"]);
  const root = project();
  generate(root, answers(entry(one)));
  const installed = skillsTree(root);
  const two = pack("pack-x", ["s-two"]); // a new pack named like the old record
  write(one, "saf-pack.json", { name: "pack-y", version: "2.0.0", description: "Renamed", skills: ["s-one"] });
  writeFileSync(at(one, "skills/s-one/SKILL.md"), skillText("s-one", "Changed body.")); // stale hash from here on
  const eTwo = entry(two);
  const run = runsOf(root, answers(eTwo, { path: one, sha256: "0".repeat(64) }));
  for (const m of [run.m1, run.m2, run.m3]) {
    assert.deepEqual(Object.values(m.packs).flatMap((r) => r.skills).sort(), ["s-one", "s-two"]);
    assert.equal(m.packs["pack-x"].path, eTwo.path);
  }
  assert.deepEqual(run.m2, run.m1);
  for (const [rel, text] of Object.entries(installed)) assert.equal(read(root, rel), text, `${rel} is still there`);
  assert.deepEqual(run.second.removed, []);
});

test("B-120 a dangling symbolic link at .claude/skills/<skill> counts as hand-written: the dry run and the real run both refuse the pack and nothing is written through it", (t) => {
  const src = pack("team-pack", ["alpha"]);
  const root = project();
  const gone = join(tmp("saf-safety-gone-"), "missing");
  if (!link(gone, at(root, ".claude/skills/alpha"))) return t.skip("this OS refused to create a symbolic link");
  const dry = planSetup(root, answers(entry(src)));
  assert.ok(dry.report.warnings.some((w) => /hand-written skill/.test(w)), dry.report.warnings.join("\n"));
  assert.ok(!dry.actions.some((a) => a.path.startsWith(".claude/skills/alpha/")));
  const report = generate(root, answers(entry(src)));
  assert.ok(warned(report, /hand-written skill/).length, report.warnings.join("\n"));
  assert.ok(!existsSync(gone), "nothing was created behind the link");
  assert.equal(manifestOf(root).packs, undefined);
});

test("B-122 the mismatch warning lists project paths only", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const stale = entry(src).sha256;
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  rmSync(at(src, "skills/alpha/notes/more.md"));
  const report = generate(root, answers({ path: src, sha256: stale }));
  const w = warned(report, /content hash is now/)[0];
  assert.ok(w.includes(".claude/skills/alpha/SKILL.md") && w.includes(".claude/skills/alpha/notes/more.md"), w);
  assert.doesNotMatch(w, /(^|[ ,])skills\/alpha/, "no pack-relative path");
});

test("B-124 readChecked refuses a named pipe before opening it (an open would wait for a writer forever)", { timeout: 10000 }, (t) => {
  if (process.platform === "win32") return t.skip("no named pipes here");
  const dir = tmp("saf-safety-fifo-");
  try {
    execFileSync("mkfifo", [join(dir, "pipe.md")]);
  } catch {
    return t.skip("mkfifo is not available");
  }
  const got = readChecked(dir, "pipe.md", 1000);
  assert.match(got.problem, /pipe\.md is neither a file nor a folder/);
});

test("B-124 readChecked compares the length after the read: a file whose size lies is too big", (t) => {
  if (!existsSync("/proc/self/status")) return t.skip("no /proc here");
  const got = readChecked("/proc/self", "status", 10); // fstat says 0 bytes, the read returns more
  assert.deepEqual(got, { tooBig: true });
});

test("B-124 readChecked reads a regular file within the limit and flags one over it by its size", () => {
  const dir = tmp("saf-safety-read-");
  write(dir, "a.md", "hello\n");
  assert.equal(readChecked(dir, "a.md", 100).buf.toString(), "hello\n");
  assert.deepEqual(readChecked(dir, "a.md", 3), { tooBig: true });
});

test("B-116 the manifest problem for a bad pack or skill name says why: too long, bad first character, other characters", () => {
  const problemOf = (name, skills = ["alpha"]) => {
    const dir = tmp("saf-safety-name-");
    write(dir, "saf-pack.json", { name, version: "1", description: "d", skills });
    write(dir, "skills/alpha/SKILL.md", skillText("alpha"));
    return readPack(dir).problems.join("\n");
  };
  assert.match(problemOf("a".repeat(PACK.nameChars + 1)), new RegExp(`"name" is longer than ${PACK.nameChars} characters`));
  assert.match(problemOf("-team"), /"name" must start with a lower-case letter or a digit/);
  assert.match(problemOf("team_pack"), /"name" may only hold lower-case letters, digits and "-"/);
  assert.match(problemOf("team-pack", ["alpha_x"]), /"skills" must be a non-empty list.*\(a name may only hold lower-case letters/);
  assert.equal(problemOf("a".repeat(PACK.nameChars)), "", "a name at the limit is fine");
});
