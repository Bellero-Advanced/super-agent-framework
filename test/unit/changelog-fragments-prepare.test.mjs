import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { chmodSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, git, gitRepo, lib, milestone, card, tmp, write } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
after(cleanup);

// REL-AC-20 and REL-AC-21 (rules 31 and 32): --prepare folds `changelog.d/*.md` into the new version section and deletes the
// files in the release commit; a failed release check puts every file back; G-milestone counts the folder as release files.
// Real git in temp repos with a bare temp remote; the registry and `gh` are fakes (no network).
const DIR = rel.RELEASE.fragments;
const HEAD_OF_LOG = "docs/plan/releases.md";
const FAIL = `node -e "console.log('check says no'); process.exit(1)"`;
const read = (root, file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null);
const FRAGMENTS = { "T-M1-02.md": "### Added\n\n- added by 02\n", "T-M1-01.md": "### Fixed\n\n- fixed by 01\n" };
const UNRELEASED = "### Fixed\n\n- fixed in unreleased\n\n";
const CHANGELOG = `# Changelog\n\n## Unreleased\n\n${UNRELEASED}## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n`;

function fixture({ checks = [], fragments = FRAGMENTS, unreleased = UNRELEASED, late = {} } = {}) {
  const remote = tmp("saf-fragp-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on", packages: ["."], versionFiles: ["VERSION"], checks } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: "demo-pkg", version: "0.4.0", description: "x" });
  write(root, "VERSION", "0.4.0\n");
  write(root, "CHANGELOG.md", `# Changelog\n\n## Unreleased\n\n${unreleased}## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n`);
  for (const [name, text] of Object.entries(fragments)) write(root, `${DIR}/${name}`, text);
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  for (const [name, text] of Object.entries(late)) write(root, `${DIR}/${name}`, text); // after the gate commit
  if (Object.keys(late).length) commitAll(root, "a fragment after the gate");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, remote, config: config.resolveConfig(raw) };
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
const go = (fn, f) => {
  const lines = [];
  return { code: fn(ctxOf(f), "M1", { out: (s) => lines.push(s) }), text: lines.join("\n"), lines };
};
const FILES = ["package.json", "VERSION", "CHANGELOG.md", HEAD_OF_LOG, `${DIR}/T-M1-01.md`, `${DIR}/T-M1-02.md`];
const snap = (f) => ({ files: FILES.map((x) => read(f.root, x)), staged: git(f.root, "diff", "--cached", "--name-only"), head: git(f.root, "rev-parse", "HEAD"), origin: git(f.remote, "rev-parse", "main") });

const FOLDED = "# Changelog\n\n## Unreleased\n\n## 0.5.0 — 2026-02-03\n\n### Added\n\n- added by 02\n\n### Fixed\n\n- fixed in unreleased\n- fixed by 01\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n";

test("REL-AC-20 --prepare folds the fragments in the order of rule 31, deletes both files in the release commit and adds a new empty Unreleased", () => {
  const f = fixture();
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 0, r.text);
  assert.equal(read(f.root, "CHANGELOG.md"), FOLDED);
  assert.equal(existsSync(join(f.root, DIR, "T-M1-01.md")), false);
  assert.equal(existsSync(join(f.root, DIR, "T-M1-02.md")), false);
  assert.equal(git(f.root, "log", "-1", "--format=%s"), "chore(release): v0.5.0 (M1)");
  assert.deepEqual(git(f.root, "show", "--name-status", "--format=", "HEAD").split("\n").sort(), [`D\t${DIR}/T-M1-01.md`, `D\t${DIR}/T-M1-02.md`, "M\tCHANGELOG.md", "M\tVERSION", "M\tpackage.json", `A\t${HEAD_OF_LOG}`].sort());
  assert.equal(git(f.root, "status", "--porcelain"), "", "nothing else is left dirty");
  assert.equal(git(f.remote, "rev-parse", "main"), git(f.root, "rev-parse", "HEAD"), "pushed");
  assert.match(r.text, new RegExp(`${DIR}/T-M1-01\\.md`), "the folded files are named in the output");
  assert.match(r.text, /fold|folded/i);
});

test("REL-AC-20 a failing release check puts both fragment files and CHANGELOG.md back byte-identical and stages nothing", () => {
  const f = fixture({ checks: [FAIL] });
  const before = snap(f);
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 1, r.text);
  assert.ok(r.lines.at(-1).startsWith(`✗ release check failed: ${FAIL} (exit 1) — every file is back as it was; nothing was committed or pushed`), r.lines.at(-1));
  assert.deepEqual(snap(f), before);
  assert.equal(read(f.root, "CHANGELOG.md"), CHANGELOG);
  assert.equal(read(f.root, `${DIR}/T-M1-02.md`), FRAGMENTS["T-M1-02.md"]);
  assert.equal(git(f.root, "status", "--porcelain"), "", "the worktree is clean again");
});

test("REL-AC-20 the fragments alone are enough: Unreleased empty, a CRLF CHANGELOG.md keeps its line ends", () => {
  const f = fixture({ unreleased: "", fragments: { "T-M1-01.md": "### Fixed\r\n\r\n- fixed by 01\r\n" } });
  write(f.root, "CHANGELOG.md", read(f.root, "CHANGELOG.md").replace(/\n/g, "\r\n"));
  commitAll(f.root, "crlf");
  git(f.root, "push", "-q", "origin", "main");
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 0, r.text);
  assert.equal(read(f.root, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n\n## 0.4.1 — 2026-02-03\n\n### Fixed\n\n- fixed by 01\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n".replace(/\n/g, "\r\n"));
});

test("REL-AC-20 sections: Breaking, Added, Changed, Fixed, then any other name alphabetically; Unreleased lines come before fragment lines", () => {
  const f = fixture({
    unreleased: "### Zeta\n\n- z unreleased\n\n### Changed\n\n- c unreleased\n\n",
    fragments: { "T-M1-01.md": "### Alpha\n\n- alpha\n\n### Fixed\n\n- fix\n\n### Zeta\n\n- z fragment\n", "T-M1-02.md": "### Breaking\n\n- break\n\n### Changed\n\n- c fragment\n" },
  });
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 0, r.text);
  const text = read(f.root, "CHANGELOG.md");
  const section = text.slice(text.indexOf("## 0.5.0"), text.indexOf("## 0.4.0"));
  assert.equal(section, "## 0.5.0 — 2026-02-03\n\n### Breaking\n\n- break\n\n### Changed\n\n- c unreleased\n- c fragment\n\n### Fixed\n\n- fix\n\n### Alpha\n\n- alpha\n\n### Zeta\n\n- z unreleased\n- z fragment\n\n");
  assert.match(git(f.root, "log", "-1", "--format=%s"), /v0\.5\.0/);
});

test("a project without fragments releases as before: no fold line, CHANGELOG.md only renamed", () => {
  const f = fixture({ fragments: {} });
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 0, r.text);
  assert.equal(read(f.root, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n\n## 0.4.1 — 2026-02-03\n\n### Fixed\n\n- fixed in unreleased\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n");
  assert.doesNotMatch(r.text, /fragment/i);
});

test("a malformed fragment: --prepare refuses at G-version and writes, stages, commits and pushes nothing", () => {
  const f = fixture({ fragments: { ...FRAGMENTS, "T-M1-03.md": "### Added\n\nloose\n" } });
  const before = snap(f);
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, new RegExp(`✗ G-version — .*${DIR}/T-M1-03\\.md line 3`));
  assert.deepEqual(snap(f), before);
});

test("REL-AC-21 a fragment file added after the gate head: the dry run says G-milestone ✓ and plans the fold", () => {
  const f = fixture({ late: { "T-M1-09.md": "### Added\n\n- late card\n" } });
  const r = go(rel.runRelease, f);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /✓ G-milestone — /);
  assert.match(r.text, /fold .*T-M1-09\.md/);
  assert.equal(snap(f).staged, "", "the dry run writes nothing");
});

test("REL-AC-21 a code file changed after the gate head still fails G-milestone, fragment or not", () => {
  const f = fixture({ late: { "T-M1-09.md": "### Added\n\n- late card\n" } });
  write(f.root, "src/code.js", "export {};\n");
  commitAll(f.root, "code");
  git(f.root, "push", "-q", "origin", "main");
  const r = go(rel.runRelease, f);
  assert.equal(r.code, 1);
  assert.match(r.text, /✗ G-milestone — src\/code\.js changed since the gate evidence/);
  assert.doesNotMatch(r.lines.find((l) => l.includes("G-milestone")), /changelog\.d/, "only the code file is named");
});

for (const path of ["sub/x.md", "x.txt"]) {
  test(`REL-AC-23 ${path} added after the gate fails G-milestone`, () => {
    const f = fixture({ late: { [path]: "not a direct fragment\n" } });
    const r = go(rel.runRelease, f);
    assert.equal(r.code, 1, r.text);
    assert.ok(r.lines.some((line) => line.startsWith(`✗ G-milestone — ${DIR}/${path} changed`)), r.text);
  });
}

test("REL-AC-23 direct fragments preview reordering and fold canonical and custom headings", () => {
  const f = fixture({
    unreleased: "### field Notes\n- original note  \n\n### FIELD NOTES\n- second note\n\n### field Notes\n- third note\n\n### fIXed\n- original fix\n\n",
    fragments: {},
    late: { "maintenance.MD": "### added\n- new item\n\n### FIELD NOTES\n- additional note\n" },
  });
  const preview = go(rel.runRelease, f);
  assert.equal(preview.code, 0, preview.text);
  assert.match(preview.text, /fold .*maintenance\.MD/u);
  assert.match(preview.text, /reorder sections.*blank lines and comments.*may be discarded/);
  assert.equal(git(f.root, "status", "--porcelain"), "");
  const prepared = go(rel.prepareRelease, f);
  assert.equal(prepared.code, 0, prepared.text);
  assert.match(read(f.root, "CHANGELOG.md"), /### Added\n\n- new item\n\n### Fixed\n\n- original fix\n\n### field Notes\n\n- original note  \n- second note\n- third note\n- additional note\n/);
});

test("REL-AC-24 a real commit hook refusal restores CRLF bytes and leaves nothing staged", () => {
  const f = fixture({ fragments: { "T-M1-01.md": "### Fixed\r\n\r\n- a fix\r\n" }, checks: ['node -e "console.log(12345)"'] });
  const changelog = join(f.root, "CHANGELOG.md");
  write(f.root, "CHANGELOG.md", readFileSync(changelog, "utf8").replace(/\n/g, "\r\n"));
  commitAll(f.root, "CRLF changelog");
  // Record the CRLF change in the allowed changelog and ensure the fixture's branch still matches origin.
  git(f.root, "push", "-q", "origin", "main");
  const hookPath = ".git/hooks/pre-commit";
  write(f.root, hookPath, "#!/bin/sh\necho refusing-fixture-commit >&2\nexit 1\n");
  git(f.root, "config", "core.hooksPath", ".git/hooks");
  chmodSync(join(f.root, hookPath), 0o755);
  const fragment = join(f.root, DIR, "T-M1-01.md");
  const before = snap(f);
  const bytes = [readFileSync(changelog), readFileSync(fragment)];
  const r = go(rel.prepareRelease, f);
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /git commit failed .*refusing-fixture-commit/);
  assert.ok(r.lines.some((line) => line.startsWith('$ node -e "console.log(12345)"')), r.text);
  assert.deepEqual([readFileSync(changelog), readFileSync(fragment)], bytes);
  assert.deepEqual(snap(f), before);
  assert.equal(git(f.root, "status", "--porcelain"), "");
});

for (const includeFragments of [true, false]) {
  for (const operation of ["edit", "delete"]) {
    test(`REL-AC-23 prepare preserves a concurrent changelog ${operation} with ${includeFragments ? "fragments" : "no fragments"}`, () => {
      const f = fixture({ fragments: includeFragments ? FRAGMENTS : {} });
      const before = snap(f);
      const path = join(f.root, "CHANGELOG.md");
      const edited = CHANGELOG.replace("fixed in unreleased", "edited during CI");
      const ctx = ctxOf(f);
      let changed = false;
      const run = ctx.run;
      ctx.run = (cmd, args) => {
        if (!changed && cmd === "gh" && args[0] === "run") {
          if (operation === "edit") write(f.root, "CHANGELOG.md", edited);
          else unlinkSync(path);
          changed = true;
        }
        return run(cmd, args);
      };
      const lines = [];
      assert.equal(rel.prepareRelease(ctx, "M1", { out: (line) => lines.push(line) }), 1, lines.join("\n"));
      assert.ok(changed);
      assert.ok(lines.some((line) => line.startsWith("✗ G-version — CHANGELOG.md")), lines.join("\n"));
      const after = snap(f);
      before.files[FILES.indexOf("CHANGELOG.md")] = operation === "edit" ? edited : null;
      assert.deepEqual(after, before, "only the injected edit or deletion remains");
      assert.equal(git(f.root, "status", "--porcelain").trim(), operation === "edit" ? "M CHANGELOG.md" : "D CHANGELOG.md");
    });
  }
}

for (const readNumber of [1, 2]) {
  test(`REL-AC-23 failed changelog read ${readNumber} reports G-version without changing release files`, (t) => {
    const f = fixture();
    const before = snap(f);
    const path = join(f.root, "CHANGELOG.md");
    let reads = 0;
    const read = fs.readFileSync;
    const mock = t.mock.method(fs, "readFileSync", (file, ...args) => {
      if (file === path && ++reads === readNumber) throw Object.assign(new Error("fixture denies changelog read"), { code: "EACCES" });
      return read(file, ...args);
    });
    syncBuiltinESMExports();
    try {
      const r = go(rel.prepareRelease, f);
      assert.equal(r.code, 1, r.text);
      assert.match(r.text, /✗ G-version — CHANGELOG\.md.*fixture denies changelog read/);
      assert.equal(reads, readNumber);
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
    assert.deepEqual(snap(f), before);
    assert.equal(git(f.root, "status", "--porcelain"), "");
  });
}
