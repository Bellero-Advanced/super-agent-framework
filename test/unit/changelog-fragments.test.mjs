import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, git, gitRepo, lib, milestone, card, tmp, write } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
after(cleanup);

// REL-AC-19 (rules 29 and 30): a card's changelog lines live in `changelog.d/<card id>.md`; G-version and `nextVersion` read them
// together with `## Unreleased`. Temp repos with a bare temp remote; the registry and `gh` are fakes (no network).
const DIR = rel.RELEASE.fragments;
const changelog = (unreleased) => `# Changelog\n\n## Unreleased\n\n${unreleased}## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n`;

/** A project at 0.4.0 with M1 closed; `fragments` = { "T-M1-01.md": text } committed before the gate commit. */
function fixture({ unreleased = "", fragments = {} } = {}) {
  const remote = tmp("saf-frag-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on", packages: ["."], versionFiles: [] } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: "demo-pkg", version: "0.4.0", description: "x" });
  write(root, "CHANGELOG.md", changelog(unreleased));
  for (const [name, text] of Object.entries(fragments)) write(root, `${DIR}/${name}`, text);
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, config: config.resolveConfig(raw) };
}
const greenGh = () => {
  let sha = "";
  return (args) => {
    if (args[1] === "list") sha = args[args.indexOf("--commit") + 1];
    const run = { status: "completed", conclusion: "success", headSha: sha };
    return args[1] === "list" ? { code: 0, out: JSON.stringify([{ databaseId: 77, ...run }]), err: "" } : { code: 0, out: JSON.stringify({ ...run, jobs: [{ name: "test", status: "completed", conclusion: "success" }] }), err: "" };
  };
};
const ctxOf = (f) => {
  const real = rel.commandRunner(f.root);
  const gh = greenGh();
  const run = (cmd, args) => (cmd === "npm" ? { code: 0, out: JSON.stringify(["0.3.0", "0.4.0"]), err: "" } : cmd === "gh" ? gh(args) : real(cmd, args));
  return { root: f.root, config: f.config, run, now: () => new Date("2026-02-03T10:00:00Z") };
};
const gVersion = (f) => rel.releaseGuards(ctxOf(f), "M1").find((g) => g.id === "G-version");

test("REL-AC-19 Unreleased empty and one fragment with ### Added: G-version says minor", () => {
  const g = gVersion(fixture({ fragments: { "T-M1-01.md": "### Added\n\n- a thing\n" } }));
  assert.equal(g.ok, true, g.reason);
  assert.match(g.reason, /v0\.4\.0 → v0\.5\.0 \(minor: Added\)/);
});

test("REL-AC-19 only ### Fixed fragments: patch", () => {
  const g = gVersion(fixture({ fragments: { "T-M1-01.md": "### Fixed\n\n- one\n", "T-M1-02.md": "### Fixed\n\n- two\n" } }));
  assert.equal(g.ok, true, g.reason);
  assert.match(g.reason, /v0\.4\.0 → v0\.4\.1 \(patch: Fixed\)/);
});

test("REL-AC-19 a ### Breaking fragment at 0.x: minor, and a Fixed Unreleased line does not lower it", () => {
  const g = gVersion(fixture({ unreleased: "### Fixed\n\n- a fix\n\n", fragments: { "T-M1-01.md": "### Breaking\n\n- gone\n" } }));
  assert.equal(g.ok, true, g.reason);
  assert.match(g.reason, /v0\.4\.0 → v0\.5\.0 \(minor: Breaking\)/);
});

test("REL-AC-19 an Unreleased section with a line and a Fixed-only fragment still reads the Unreleased heading (both sources count)", () => {
  const g = gVersion(fixture({ unreleased: "### Added\n\n- a thing\n\n", fragments: { "T-M1-01.md": "### Fixed\n\n- a fix\n" } }));
  assert.match(g.reason, /\(minor: Added\)/);
});

test("REL-AC-19 no fragment and Unreleased empty: nothing to release (as before)", () => {
  const g = gVersion(fixture());
  assert.equal(g.ok, false);
  assert.match(g.reason, /nothing to release/);
});

test("REL-AC-19 no fragment and a project without the folder: the version comes from Unreleased alone", () => {
  const g = gVersion(fixture({ unreleased: "### Fixed\n\n- a fix\n\n" }));
  assert.equal(g.ok, true, g.reason);
  assert.match(g.reason, /v0\.4\.1 \(patch: Fixed\)/);
});

const BAD = [
  ["a line outside a list", "### Added\n\n- fine\nloose text\n", 4, /outside a list/],
  ["text before any heading", "intro\n\n### Added\n\n- a\n", 1, /outside a list/],
  ["a heading of another level", "## Added\n\n- a\n", 1, /heading/],
  ["a section with no line", "### Added\n\n### Fixed\n\n- a\n", 1, /no list line/],
];
for (const [label, text, line, reason] of BAD) {
  test(`REL-AC-19 ${label}: G-version fails naming the fragment file and the line`, () => {
    const f = fixture({ unreleased: "### Added\n\n- a thing\n\n", fragments: { "T-M1-07.md": text } });
    const g = gVersion(f);
    assert.equal(g.ok, false);
    assert.ok(g.reason.includes(`${DIR}/T-M1-07.md line ${line}`), g.reason);
    assert.match(g.reason, reason);
  });
}

test("REL-AC-19 readFragments returns each fragment's sections and lines in file-name order; non-.md files are ignored", () => {
  const root = tmp("saf-frag-read-");
  write(root, `${DIR}/T-M1-02.md`, "### Added\r\n\r\n- two\r\n  continued\r\n");
  write(root, `${DIR}/T-M1-01.md`, "### Fixed\n\n- one\n\n### Added\n\n- uno\n");
  write(root, `${DIR}/notes.txt`, "not a fragment");
  const r = rel.readFragments(root);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.fragments.map((x) => x.file), [`${DIR}/T-M1-01.md`, `${DIR}/T-M1-02.md`]);
  assert.deepEqual(r.fragments[0].sections, { Fixed: ["- one"], Added: ["- uno"] });
  assert.deepEqual(r.fragments[1].sections, { Added: ["- two", "  continued"] });
  assert.deepEqual(rel.readFragments(join(root, "nowhere")), { fragments: [], problems: [] });
});

test("REL-AC-19 nextVersion over Unreleased and fragments together", () => {
  const parsed = rel.readChangelog(changelog(""));
  const merged = rel.withFragments(parsed, rel.readFragments(fixture({ fragments: { "T-M1-01.md": "### Added\n\n- a\n" } }).root).fragments);
  assert.equal(rel.nextVersion("0.4.0", merged), "0.5.0");
  assert.equal(rel.nextVersion("0.4.0", rel.withFragments(parsed, [])), null);
});

for (const [label, text, line, reason] of [
  ["empty", "", 1, /empty fragment/],
  ["blank", " \r\n\t\r\n", 1, /empty fragment/],
  ["bare heading", "### Fixed\n- first\n###\n", 3, /missing a section name/],
]) {
  test(`REL-AC-22 ${label} direct fragment fails preview with file and line`, () => {
    const file = `${DIR}/maintenance.md`;
    const f = fixture({ fragments: { "maintenance.md": text } });
    const lines = [];
    assert.equal(rel.runRelease(ctxOf(f), "M1", { out: (line) => lines.push(line) }), 1);
    const finding = lines.find((line) => line.startsWith("✗ G-version"));
    assert.ok(finding?.includes(`${file} line ${line}`), lines.join("\n"));
    assert.match(finding, reason);
    assert.equal(git(f.root, "status", "--porcelain"), "");
  });
}

test("REL-AC-22 unreadable direct fragment fails preview and prepare with its cause before any changes", (t) => {
  const file = `${DIR}/maintenance.md`;
  const f = fixture({ fragments: { "maintenance.md": "### Fixed\n- a fix\n" } });
  const head = git(f.root, "rev-parse", "HEAD");
  const read = fs.readFileSync;
  const mock = t.mock.method(fs, "readFileSync", (path, ...args) => {
    if (path === join(f.root, file)) throw Object.assign(new Error("fixture denies reading"), { code: "EACCES" });
    return read(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    for (const run of [rel.runRelease, rel.prepareRelease]) {
      const lines = [];
      assert.equal(run(ctxOf(f), "M1", { out: (line) => lines.push(line) }), 1);
      const finding = lines.find((line) => line.startsWith("✗ G-version"));
      assert.ok(finding?.includes(file), lines.join("\n"));
      assert.match(finding, /fixture denies reading/);
    }
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(git(f.root, "status", "--porcelain"), "");
  assert.equal(git(f.root, "rev-parse", "HEAD"), head);
});
