import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, lib, tmp, write } from "../helpers.mjs";

const { generate: gen, planSetup, refreshKitFiles, planLines } = await lib("generate.mjs");
const { packHash, readPack } = await lib("packs.mjs");
after(cleanup);

/** Setup as the report a run returns. */
const generate = (root, a) => gen(root, a).report;

const at = (root, rel) => join(root, ...rel.split("/"));
const skillText = (name, body = "Run {{cmd.taskVerify}} first.") => `---\nname: ${name}\ndescription: Does ${name} things\n---\n\n# ${name}\n\n${body}\n`;
const read = (root, rel) => readFileSync(at(root, rel), "utf8");
const manifestOf = (root) => JSON.parse(read(root, ".saf/manifest.json"));

/** A valid pack: two skills, one sub-file, a README and a run.sh (both refused). */
function pack(edit, name = "team-pack", skills = ["alpha", "beta"], body) {
  const root = tmp("saf-pack-src-");
  write(root, "saf-pack.json", { name, version: "1.2.0", description: "Our team skills", skills });
  for (const s of skills) write(root, `skills/${s}/SKILL.md`, skillText(s, body));
  write(root, `skills/${skills[0]}/notes/more.md`, "# more\n");
  write(root, "README.md", "# readme\n");
  write(root, "run.sh", "#!/bin/sh\necho hi\n");
  edit?.(root);
  return root;
}
const entry = (dir, path = dir) => ({ path, sha256: readPack(dir).hash });
const answers = (...external) => ({ stack: { packageManager: "npm" }, skills: { packs: [], external } });
const project = () => tmp("saf-pack-proj-");
/** Every file below a folder with its bytes, except the manifest and the settings the run itself rewrites. */
function tree(root, rel = "") {
  return Object.fromEntries(readdirSync(join(root, rel), { withFileTypes: true }).flatMap((e) => {
    const p = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? Object.entries(tree(root, p)) : [[p, readFileSync(join(root, p), "utf8")]];
  }));
}
const skillsTree = (root) => tree(root, ".claude/skills");
/** Makes a symbolic link, or returns false (a skip reason) where the OS refuses (Windows without the privilege). */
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

test("PACK-AC-04 setup installs a pack whose entry hash matches: files rendered with the project's commands, README and run.sh not copied, manifest records files and pack", () => {
  const src = pack();
  const root = project();
  const e = entry(src);
  const report = generate(root, answers(e));
  assert.deepEqual(report.warnings.filter((w) => /skill pack/.test(w)), []);
  const skill = read(root, ".claude/skills/alpha/SKILL.md");
  assert.match(skill, /Run npm run task:verify -- <id> first\./);
  assert.ok(!skill.includes("{{"));
  assert.equal(read(root, ".claude/skills/alpha/notes/more.md"), "# more\n");
  assert.ok(existsSync(at(root, ".claude/skills/beta/SKILL.md")));
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/run.sh")) && !existsSync(at(root, ".claude/skills/alpha/README.md")));
  assert.ok(!existsSync(at(root, "run.sh")) && !existsSync(at(root, "README.md")));
  const m = manifestOf(root);
  for (const f of ["alpha/SKILL.md", "alpha/notes/more.md", "beta/SKILL.md"]) assert.ok(m.files[`.claude/skills/${f}`], f);
  assert.deepEqual(m.packs, { "team-pack": { path: e.path, version: "1.2.0", sha256: e.sha256, skills: ["alpha", "beta"] } });
});

test("PACK-AC-04 a dry run plans the pack files and the manifest record and writes nothing; no entry means no packs key", () => {
  const src = pack();
  const root = project();
  const plan = planSetup(root, answers(entry(src)));
  assert.ok(plan.actions.some((a) => a.path === ".claude/skills/alpha/SKILL.md" && a.action === "create"));
  assert.match(plan.merges.manifest.text, /"packs"/);
  assert.ok(planLines(plan).some((l) => l.includes(".claude/skills/beta/SKILL.md")));
  assert.deepEqual(readdirSync(root), [], "nothing was written");
  const plain = project();
  generate(plain, answers());
  assert.equal(manifestOf(plain).packs, undefined);
});

test("PACK-AC-04 the installed text is the text that was hashed: CRLF and a leading byte-order mark give the same install as LF", () => {
  const lf = pack();
  const crlf = pack((r) => writeFileSync(at(r, "skills/alpha/SKILL.md"), `﻿${skillText("alpha").replace(/\n/g, "\r\n")}`));
  assert.equal(readPack(crlf).hash, readPack(lf).hash);
  const root = project();
  generate(root, answers(entry(crlf)));
  assert.ok(!read(root, ".claude/skills/alpha/SKILL.md").includes("\r") && !read(root, ".claude/skills/alpha/SKILL.md").startsWith("﻿"));
});

test("PACK-AC-05 upgrade with changed pack content or a removed pack folder leaves installed files byte-identical and warns with the pack, the new hash, the changed file and the missing folder", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const installed = skillsTree(root);
  const m0 = manifestOf(root);
  writeFileSync(at(src, "skills/alpha/SKILL.md"), skillText("alpha", "Changed body."));
  const newHash = readPack(src).hash;
  const outside = tree(root);
  delete outside[".saf/manifest.json"];
  const r1 = refreshKitFiles(root);
  assert.deepEqual(skillsTree(root), installed);
  const w = r1.warnings.find((x) => x.includes("team-pack"));
  assert.ok(w, r1.warnings.join("\n"));
  assert.ok(w.includes(newHash) && w.includes("skills/alpha/SKILL.md"), w);
  assert.ok(!w.includes("skills/beta/SKILL.md"), "an unchanged file is not listed");
  const after1 = tree(root);
  delete after1[".saf/manifest.json"];
  assert.deepEqual(after1, outside, "nothing outside the skills folder changed");
  assert.deepEqual(manifestOf(root).packs, m0.packs, "the record of what is installed stays");
  rmSync(src, { recursive: true, force: true });
  const r2 = refreshKitFiles(root);
  assert.deepEqual(skillsTree(root), installed);
  assert.ok(r2.warnings.some((x) => x.includes(src) && /does not exist/.test(x)), r2.warnings.join("\n"));
  assert.deepEqual(r2.removed, []);
  assert.ok(manifestOf(root).files[".claude/skills/alpha/SKILL.md"]);
});

test("PACK-AC-05 a pack entry with a wrong hash is never installed on a first setup either, and setup still succeeds", () => {
  const src = pack();
  const root = project();
  const report = generate(root, answers({ path: src, sha256: "0".repeat(64) }));
  assert.ok(!existsSync(at(root, ".claude/skills/alpha")));
  assert.ok(report.warnings.some((w) => w.includes("team-pack") && w.includes(readPack(src).hash)));
});

test("PACK-AC-06 removing the entry and running setup again removes the unedited pack files, keeps the edited one and lists it", () => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  writeFileSync(at(root, ".claude/skills/alpha/notes/more.md"), "# my own notes\n");
  const report = generate(root, answers());
  assert.ok(!existsSync(at(root, ".claude/skills/alpha/SKILL.md")) && !existsSync(at(root, ".claude/skills/beta/SKILL.md")));
  assert.equal(read(root, ".claude/skills/alpha/notes/more.md"), "# my own notes\n");
  assert.ok(report.kept.includes(".claude/skills/alpha/notes/more.md"));
  assert.ok(report.warnings.some((w) => w.includes(".claude/skills/alpha/notes/more.md")));
  assert.ok(report.removed.includes(".claude/skills/alpha/SKILL.md"));
  assert.equal(manifestOf(root).packs, undefined);
});

test("PACK-AC-08 (a) a path reached through a symlinked folder whose real path is inside .claude/skills/ installs nothing and warns", (t) => {
  const root = project();
  const real = join(root, ".claude", "skills", "mine");
  write(real, "saf-pack.json", { name: "team-pack", version: "1", description: "d", skills: ["alpha"] });
  write(real, "skills/alpha/SKILL.md", skillText("alpha"));
  const through = tmp("saf-pack-link-");
  const viaLink = join(through, "folder");
  if (!link(real, viaLink)) return t.skip("this OS refused to create a symbolic link");
  const hash = packHash(real, ["skills/alpha/SKILL.md"]);
  const report = generate(root, answers({ path: viaLink, sha256: hash }));
  assert.ok(report.warnings.some((w) => /inside \.claude\/skills\//.test(w) && w.includes("not installed")), report.warnings.join("\n"));
  assert.ok(!existsSync(at(root, ".claude/skills/alpha")));
  assert.equal(manifestOf(root).packs, undefined);
});

test("PACK-AC-08 (b) two entries listing the same skill: the first installs, the second installs nothing and warns with the clash", () => {
  const first = pack(undefined, "pack-one", ["team-review"]);
  const second = pack(undefined, "pack-two", ["team-review"]);
  const root = project();
  const report = generate(root, answers(entry(first), entry(second)));
  assert.ok(existsSync(at(root, ".claude/skills/team-review/SKILL.md")));
  assert.ok(report.warnings.some((w) => /clashes with a skill of another pack/.test(w) && w.includes(second)), report.warnings.join("\n"));
  assert.deepEqual(Object.keys(manifestOf(root).packs), ["pack-one"]);
});

test("PACK-AC-08 (d) the first entry is mismatched on a re-run and the second lists the same skill: the second installs nothing and warns, the first pack stays as it was", () => {
  const first = pack(undefined, "pack-one", ["team-review"]);
  const second = pack(undefined, "pack-two", ["team-review"], "other body");
  const root = project();
  const e1 = entry(first);
  generate(root, answers(e1));
  const before = skillsTree(root);
  const recorded = manifestOf(root);
  write(first, "skills/team-review/SKILL.md", skillText("team-review", "changed after the hash"));
  const report = generate(root, answers(e1, entry(second)));
  assert.deepEqual(skillsTree(root), before);
  assert.ok(report.warnings.some((w) => /clashes with a skill of another pack/.test(w) && w.includes(second)), report.warnings.join("\n"));
  const now = manifestOf(root);
  assert.deepEqual(now.packs, recorded.packs);
  assert.deepEqual(Object.fromEntries(Object.entries(now.files).filter(([k]) => k.startsWith(".claude/skills/"))), Object.fromEntries(Object.entries(recorded.files).filter(([k]) => k.startsWith(".claude/skills/"))));
});

test("PACK-AC-08 (e) a re-run with a changed, re-hashed pack listed twice: the manifest shas match the disk", () => {
  const src = pack(undefined, "pack-one", ["team-review"]);
  const root = project();
  generate(root, answers(entry(src)));
  write(src, "skills/team-review/SKILL.md", skillText("team-review", "new body"));
  const e = entry(src);
  generate(root, answers(e, { ...e }));
  const m = manifestOf(root);
  assert.equal(m.packs["pack-one"].sha256, e.sha256);
  assert.match(read(root, ".claude/skills/team-review/SKILL.md"), /new body/);
  for (const [rel, h] of Object.entries(m.files)) if (rel.startsWith(".claude/skills/")) assert.equal(createHash("sha1").update(readFileSync(at(root, rel), "utf8")).digest("hex"), h, rel);
});

test("PACK-AC-08 (c) a pack file replaced by a symbolic link after install: installed files stay byte-identical and the warning names the link", (t) => {
  const src = pack();
  const root = project();
  generate(root, answers(entry(src)));
  const installed = skillsTree(root);
  const copy = join(tmp("saf-pack-copy-"), "SKILL.md");
  writeFileSync(copy, readFileSync(at(src, "skills/alpha/SKILL.md")));
  rmSync(at(src, "skills/alpha/SKILL.md"));
  if (!link(copy, at(src, "skills/alpha/SKILL.md"))) return t.skip("this OS refused to create a symbolic link");
  const report = refreshKitFiles(root);
  assert.deepEqual(skillsTree(root), installed);
  assert.ok(report.warnings.some((w) => /symbolic link/.test(w) && w.includes("skills/alpha/SKILL.md")), report.warnings.join("\n"));
  assert.deepEqual(report.removed, []);
});

test("PACK-AC-08 a .claude/skills/<skill> folder that is a link to somewhere else gets no pack file: the entry installs nothing and the target stays empty", (t) => {
  const src = pack();
  const root = project();
  const elsewhere = tmp("saf-pack-away-");
  if (!link(elsewhere, at(root, ".claude/skills/alpha"))) return t.skip("this OS refused to create a symbolic link");
  const report = generate(root, answers(entry(src)));
  assert.deepEqual(readdirSync(elsewhere), []);
  assert.ok(report.warnings.some((w) => /leave \.claude\/skills\/<skill>\//.test(w)), report.warnings.join("\n"));
  assert.ok(!existsSync(at(root, ".claude/skills/beta/SKILL.md")), "no file of the pack is installed");
});

test("PACK-AC-04 packs.mjs opens each file once without following a link and checks the handle; the schema and defaults carry skills.external", async () => {
  const source = readFileSync(join(REPO, "kit", "tools-saf", "lib", "packs.mjs"), "utf8");
  for (const word of ["O_NOFOLLOW", "fstatSync", "realpathSync"]) assert.ok(source.includes(word), word);
  const schema = JSON.parse(readFileSync(join(REPO, "kit", "tools-saf", "schema", "saf.config.schema.json"), "utf8"));
  assert.ok(schema.properties.skills.properties.external);
  const { validateConfig, resolveConfig } = await lib("config.mjs");
  assert.deepEqual(resolveConfig({}).skills.external, []);
  assert.deepEqual(validateConfig({ skills: { external: [{ path: "p", sha256: "a".repeat(64) }] } }), []);
  for (const bad of [[{ path: "", sha256: "a".repeat(64) }], [{ path: "p", sha256: "A".repeat(64) }], [{ path: "p", sha256: "a".repeat(64), extra: 1 }], [{ path: "p" }]]) {
    assert.ok(validateConfig({ skills: { external: bad } }).length > 0, JSON.stringify(bad));
  }
});
