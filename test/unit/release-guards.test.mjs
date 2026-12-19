import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, git, gitRepo, lib, milestone, tmp, write } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
const { NOT_ASKED } = await lib("choices.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (cwd, ...args) => spawnSync(process.execPath, [BIN, "task", "release", ...args], { cwd, encoding: "utf8" });
const NAME = "demo-pkg";
const ADDED = "### Added\n\n- a thing\n";
const changelog = (unreleased) => `# Changelog\n\n## Unreleased\n\n${unreleased}\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n`;
const byId = (guards) => Object.fromEntries(guards.map((g) => [g.id, g]));

/** A project with a bare remote: milestone M1 closed with its gate evidence, one done card, auto on, everything pushed. */
function fixture({ auto = "on", unreleased = ADDED, status = "done", cardStatus = "done", gates = [{ id: "cards", pass: true }], version = "0.4.0" } = {}) {
  const remote = tmp("saf-rel-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto, versionFiles: ["VERSION"] } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: NAME, version });
  write(root, "VERSION", `${version}\n`);
  write(root, "CHANGELOG.md", changelog(unreleased));
  write(root, "src/code.js", "export {};\n");
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status, cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: cardStatus });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, remote, head, config: config.resolveConfig(raw) };
}

/** A `gh` fake that reports one finished, green run for the commit asked about (rule 28: --prepare reads CI of HEAD). */
const greenGh = () => {
  let sha = "";
  return (args) => {
    if (args[1] === "list") sha = args[args.indexOf("--commit") + 1];
    const run = { status: "completed", conclusion: "success", headSha: sha };
    return args[1] === "list" ? { code: 0, out: JSON.stringify([{ databaseId: 77, ...run }]), err: "" } : { code: 0, out: JSON.stringify({ ...run, jobs: [{ name: "test", status: "completed", conclusion: "success" }] }), err: "" };
  };
};
/** Real git in the fixture; the registry and `gh` are fakes. `run.calls` records every call. */
function runner(root, opts = {}) {
  const { versions = { [NAME]: ["0.3.0", "0.4.0"] } } = opts;
  const gh = "gh" in opts ? opts.gh : greenGh(); // no `gh` key: CI is green for HEAD; `gh: undefined` = gh is not installed
  const real = rel.commandRunner(root);
  const run = (cmd, args) => {
    run.calls.push([cmd, ...args]);
    if (cmd === "npm") {
      const v = versions[args[1]];
      if (args[0] !== "view" || v === undefined) return { code: 1, out: "", err: "npm error code E404" };
      return v === null ? { code: 1, out: "", err: "npm error code ENOTFOUND" } : { code: 0, out: JSON.stringify(v), err: "" };
    }
    if (cmd === "gh") return gh ? gh(args) : { code: 127, out: "", err: "gh: not found" };
    return real(cmd, args);
  };
  run.calls = [];
  return run;
}
const ctxOf = (f, opts) => ({ root: f.root, config: f.config, run: runner(f.root, opts), now: () => new Date("2026-02-03T10:00:00Z") });

/** Every file under `dir` with its hash — the byte-level picture of a folder. */
function snapshot(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const name = relative(dir, p).split("\\").join("/");
      if (skip.includes(name)) continue;
      if (e.isDirectory()) walk(p);
      else out.push(`${name}:${createHash("sha256").update(readFileSync(p)).digest("hex")}`);
    }
  };
  walk(dir);
  return out.sort();
}

/** The exact shapes of git call the dry run may make — all read-only; a refspec (`:`), a commit, a tag creation or a push matches none. */
const BRANCH = "[A-Za-z0-9][A-Za-z0-9._/-]*";
const READ_ONLY_GIT = [
  new RegExp(`^fetch --quiet origin refs/heads/${BRANCH}$`),
  /^--no-optional-locks status --porcelain$/,
  /^rev-parse (--abbrev-ref HEAD|HEAD|FETCH_HEAD\^\{commit\})$/, // FETCH_HEAD: the commit the fetch brought (a remote-tracking ref may be stale)
  /^show (HEAD|[0-9a-f]{40,64}):saf\.config\.json$/,
  /^diff --name-only --no-renames -z [0-9a-f]{7,64} HEAD --$/,
  /^log -1 --format=%s HEAD$/,
  /^describe --tags --abbrev=0 --match v\[0-9\]\*\.\[0-9\]\*\.\[0-9\]\* (HEAD|HEAD\^)$/, // rule 21: the previous release tag
  /^log --format=%s v\d+\.\d+\.\d+\.\.HEAD$/, // … and the subjects since it
  /^tag --list v\d+\.\d+\.\d+$/,
  /^ls-remote --tags origin refs\/tags\/v\d+\.\d+\.\d+$/,
];
/** The calls of `run.calls` that are not an allowed read-only shape (every `npm` must be `view`, every `gh` a `run list|view`). */
const offenders = (calls) =>
  calls.filter(([cmd, ...args]) => {
    if (cmd === "git") return !READ_ONLY_GIT.some((re) => re.test(args.join(" ")));
    if (cmd === "npm") return args[0] !== "view";
    if (cmd === "gh") return !(args[0] === "run" && ["list", "view"].includes(args[1]));
    return true;
  });
/** Local git state a write would change: every ref except the remote-tracking ones a fetch may move, and HEAD. */
const localRefs = (root) => [...git(root, "for-each-ref", "--format=%(refname) %(objectname)").split("\n").filter((l) => !l.startsWith("refs/remotes/origin/")), `HEAD ${git(root, "rev-parse", "HEAD")}`];

const pushAll = (root, msg) => {
  commitAll(root, msg);
  git(root, "push", "-q", "origin", "main");
};

test("REL-AC-01 auto off at HEAD: G-switch fails with the reason, exit 1, nothing written, nothing pushed", () => {
  const f = fixture({ auto: "off", unreleased: "" });
  const before = { tree: snapshot(f.root, [".git"]), remote: snapshot(f.remote) };
  const r = cli(f.root, "M1");
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /✗ G-switch — .*policies\.release\.auto is "off" at HEAD/);
  assert.deepEqual(snapshot(f.root, [".git"]), before.tree, "the worktree is byte-identical");
  assert.deepEqual(snapshot(f.remote), before.remote, "the remote is byte-identical");
  const g = byId(rel.releaseGuards(ctxOf(f), "M1", { step: "prepare" }));
  assert.equal(g["G-switch"].ok, false);
});

test("REL-AC-01 auto on at HEAD but off on origin/main: G-switch fails naming origin/main (the fetch is part of the guard)", () => {
  const f = fixture();
  const other = tmp("saf-rel-other-");
  git(other, "clone", "-q", f.remote, ".");
  const cfg = JSON.parse(readFileSync(join(other, "saf.config.json"), "utf8"));
  cfg.policies.release.auto = "off";
  write(other, "saf.config.json", cfg);
  commitAll(other, "switch off");
  git(other, "push", "-q", "origin", "main");
  const g = byId(rel.releaseGuards(ctxOf(f), "M1", { step: "prepare" }));
  assert.equal(g["G-switch"].ok, false);
  assert.match(g["G-switch"].reason, /origin\/main/);
  assert.match(g["G-switch"].reason, /"off"/);
  assert.equal(byId(rel.releaseGuards(ctxOf(fixture()), "M1", { step: "prepare" }))["G-switch"].ok, true, "on at both places passes");
});

test("REL-AC-01 the setting: default off, in the schema, not per machine, with a not-asked line in both languages", () => {
  const d = config.resolveConfig({}).policies.release;
  assert.deepEqual(d, { auto: "off", packages: ["."], versionFiles: [], ciWorkflow: "ci.yml" });
  assert.equal(config.validateConfig({ policies: { release: { auto: "on", extra: 1 } } }).length > 0, true, "no extra property");
  assert.equal(config.validateConfig({ policies: { release: { auto: "maybe" } } }).length > 0, true);
  assert.equal(config.validateConfig({ policies: { release: { auto: "on", packages: ["a"], versionFiles: [], ciWorkflow: "ci.yml" } } }).length, 0);
  assert.equal(config.validateConfig({ policies: { release: { packages: [] } } }).length > 0, true, "at least one package");
  assert.match(NOT_ASKED["policies.release.auto"].en, /^On lets SAF/);
  assert.ok(!config.LOCAL_KEYS.some((k) => k.startsWith("policies.release")));
  for (const k of ["auto", "packages", "versionFiles", "ciWorkflow"]) for (const lang of ["en", "th"]) assert.ok(NOT_ASKED[`policies.release.${k}`][lang].length > 0, `${k} ${lang}`);
  assert.match(NOT_ASKED["policies.release.auto"].en, /push.*tag.*publishing.*every.*guard.*off by default/i);
  assert.equal(config.ENGINE_SCRIPTS["task:release"], "task release");
  assert.equal(config.scriptCommand("npm", "task:release", "M1"), "npm run task:release -- M1");
});

test("REL-AC-02 nextVersion: Breaking / Added / only Fixed / empty at 0.x and at 1.x", () => {
  const log = (body) => rel.readChangelog(changelog(body));
  const breaking = "### Breaking\n\n- gone\n\n### Added\n\n- x\n";
  const cases = [
    [breaking, "0.4.2", "0.5.0"],
    [breaking, "1.4.2", "2.0.0"],
    [ADDED, "0.4.2", "0.5.0"],
    [ADDED, "1.4.2", "1.5.0"],
    ["### Fixed\n\n- bug\n", "0.4.2", "0.4.3"],
    ["### Fixed\n\n- bug\n", "1.4.2", "1.4.3"],
    ["### Fixed\n\n- bug\n\n### Changed\n\n- c\n", "1.4.2", "1.5.0"],
    ["### Breaking\n\n### Added\n\n- x\n", "1.4.2", "1.5.0"],
    ["", "0.4.2", null],
    ["### Added\n\n### Fixed\n", "1.4.2", null],
  ];
  for (const [body, current, want] of cases) assert.equal(rel.nextVersion(current, log(body)), want, `${current} ${JSON.stringify(body)}`);
  assert.equal(rel.nextVersion("not-a-version", log(ADDED)), null);
  assert.deepEqual(rel.releaseBump("1.0.0", log("### Fixed\n\n- bug\n")), { bump: "patch", reason: "Fixed" });
  const parsed = rel.readChangelog(changelog(`${ADDED}\r\n`).replace(/\n/g, "\r\n"));
  assert.deepEqual(parsed.unreleased, { Added: ["- a thing"] });
  assert.deepEqual(parsed.releases, ["0.4.0"]);
  assert.deepEqual(rel.readChangelog("# Changelog\n").unreleased, {});
});

test("REL-AC-02 the release log line is read back, and the log is where the plan says", () => {
  const line = rel.releaseLogLine({ version: "0.5.0", date: "2026-02-03", mid: "M1", head: "abcdef0123", from: "0.4.0", bump: "minor", reason: "Added" });
  assert.equal(line, "- v0.5.0 · 2026-02-03 · M1 · gate abcdef0 · from v0.4.0 · bump minor (Added)");
  assert.deepEqual(rel.readReleaseLog(`# Releases\n\n${line}\nnot an entry\n`), [{ version: "0.5.0", date: "2026-02-03", mid: "M1", head: "abcdef0", from: "0.4.0", bump: "minor", reason: "Added" }]);
  assert.equal(rel.RELEASE_LOG, "docs/plan/releases.md");
});

test("REL-AC-03 G-milestone names every cause: milestone open, a card open, a gate that failed, a code file changed since the gate", () => {
  const f = fixture({ status: "active", cardStatus: "in_progress", gates: [{ id: "project-checks", pass: false }] });
  write(f.root, "src/new.js", "export const x = 1;\n");
  pushAll(f.root, "code after the gate");
  const g = byId(rel.releaseGuards(ctxOf(f), "M1", { step: "prepare" }))["G-milestone"];
  assert.equal(g.ok, false);
  for (const cause of [/M1 .*not done/, /T-M1-01/, /project-checks/, /src\/new\.js/, /task:verify M1/]) assert.match(g.reason, cause);
  const open = byId(rel.releaseGuards(ctxOf(fixture({ status: "active" })), "M1", { step: "prepare" }))["G-milestone"];
  assert.match(open.reason, /M1 .*not done/);
  assert.doesNotMatch(open.reason, /T-M1-01|task:verify/);
  const none = byId(rel.releaseGuards(ctxOf(fixture()), "M2", { step: "prepare" }))["G-milestone"];
  assert.equal(none.ok, false);
  assert.match(none.reason, /M2/);
});

test("REL-AC-03 with only release files changed since the gate, G-milestone passes", () => {
  const f = fixture();
  write(f.root, "CHANGELOG.md", changelog(`${ADDED}\n- more\n`));
  write(f.root, "package.json", { name: NAME, version: "0.4.0", description: "x" });
  write(f.root, "VERSION", "0.4.0\n");
  write(f.root, "docs/plan/releases.md", "# Releases\n");
  write(f.root, "docs/plan/notes/x.md", "note\n");
  write(f.root, ".saf/plan.md", "mirror\n");
  pushAll(f.root, "release files");
  const g = byId(rel.releaseGuards(ctxOf(f), "M1", { step: "prepare" }))["G-milestone"];
  assert.equal(g.ok, true, g.reason);
  write(f.root, "README.md", "readme\n");
  pushAll(f.root, "a doc");
  assert.match(byId(rel.releaseGuards(ctxOf(f), "M1", { step: "prepare" }))["G-milestone"].reason, /README\.md/);
});

test("REL-AC-04 every guard passes, the plan lists the actions, exit 0, and neither the worktree nor the remote changes by a byte", () => {
  const f = fixture();
  const before = { tree: snapshot(f.root, [".git"]), remote: snapshot(f.remote), refs: localRefs(f.root) };
  const ctx = ctxOf(f);
  const lines = [];
  const exit = rel.runRelease(ctx, "M1", { out: (s) => lines.push(s) });
  const text = lines.join("\n");
  assert.equal(exit, 0, text);
  for (const id of ["G-switch", "G-branch", "G-milestone", "G-version", "G-ci"]) assert.match(text, new RegExp(`✓ ${id} `));
  assert.doesNotMatch(text, /✗/);
  assert.match(text, /v0\.4\.0 → v0\.5\.0 \(minor: Added\)/);
  for (const action of [/set version 0\.5\.0 in package\.json/, /set version 0\.5\.0 in VERSION/, /rename "## Unreleased" to "## 0\.5\.0 — 2026-02-03"/, /append to docs\/plan\/releases\.md: - v0\.5\.0 · 2026-02-03 · M1 · gate/, /chore\(release\): v0\.5\.0 \(M1\)/, /git push --no-follow-tags origin <the release commit>:refs\/heads\/main$/m, /git tag -a v0\.5\.0/, /git push --no-follow-tags origin refs\/tags\/v0\.5\.0/]) assert.match(text, action);
  assert.deepEqual(snapshot(f.root, [".git"]), before.tree, "the worktree is byte-identical");
  assert.deepEqual(snapshot(f.remote), before.remote, "the remote is byte-identical");
  assert.deepEqual(localRefs(f.root), before.refs, "no ref or HEAD of the local repository changed (a tag or a commit would show here)");
  assert.deepEqual(offenders(ctx.run.calls), [], "every call is an allowed read-only shape");
  assert.ok(ctx.run.calls.some((c) => c[0] === "git" && c[1] === "fetch") && ctx.run.calls.some((c) => c[0] === "npm"), "the guards did run");
  assert.deepEqual(ctx.run.calls.filter((c) => c[0] === "gh").map((c) => c.slice(1, 3)), [["run", "list"], ["run", "view"]], "the prepare step reads CI of HEAD (rule 28) with one run list and one run view, nothing else");
});

test("REL-AC-04 the read-only check itself rejects a tag, a commit, a fetch refspec, a push and a write behind a global option", () => {
  const bad = [["git", "tag", "v0.5.0"], ["git", "--no-optional-locks", "commit", "--allow-empty", "-m", "x"], ["git", "fetch", "--quiet", "origin", "main:main"], ["git", "push"], ["git", "tag", "--list", "v0.5.0", "-a"], ["npm", "publish"], ["gh", "release", "create"], ["sh", "-c", "x"]];
  assert.deepEqual(offenders(bad), bad);
  assert.deepEqual(offenders([["git", "fetch", "--quiet", "origin", "refs/heads/main"], ["git", "tag", "--list", "v0.5.0"], ["npm", "view", "x", "versions", "--json"], ["gh", "run", "list"]]), []);
  const f = fixture();
  const before = localRefs(f.root);
  git(f.root, "tag", "v0.5.0");
  assert.notDeepEqual(localRefs(f.root), before, "a created tag changes the ref snapshot");
});

test("REL-AC-04 G-branch: a dirty worktree, another branch, a card in progress or a HEAD behind origin each fail with the reason", () => {
  const dirty = fixture();
  write(dirty.root, "stray.txt", "x\n");
  assert.match(byId(rel.releaseGuards(ctxOf(dirty), "M1", { step: "prepare" }))["G-branch"].reason, /not clean/);
  const other = fixture();
  git(other.root, "checkout", "-q", "-b", "side");
  assert.match(byId(rel.releaseGuards(ctxOf(other), "M1", { step: "prepare" }))["G-branch"].reason, /branch is side, not main/);
  const busy = fixture({ cardStatus: "in_progress" });
  assert.match(byId(rel.releaseGuards(ctxOf(busy), "M1", { step: "prepare" }))["G-branch"].reason, /T-M1-01 is in progress/);
  const ahead = fixture();
  write(ahead.root, "docs/plan/x.md", "x\n");
  commitAll(ahead.root, "local only");
  assert.match(byId(rel.releaseGuards(ctxOf(ahead), "M1", { step: "prepare" }))["G-branch"].reason, /HEAD is not origin\/main/);
});

test("REL-AC-04 G-version: version already on the registry, an unreachable registry, a tag that exists, packages that differ, an empty Unreleased", () => {
  const f = fixture();
  const guard = (opts, fx = f) => byId(rel.releaseGuards(ctxOf(fx, opts), "M1", { step: "prepare" }))["G-version"];
  assert.equal(guard({}).ok, true, guard({}).reason);
  assert.equal(guard({ versions: { [NAME]: undefined } }).ok, true, "a package that is not on the registry yet is free");
  assert.match(guard({ versions: { [NAME]: ["0.5.0"] } }).reason, new RegExp(`${NAME}.*0\\.5\\.0`));
  assert.match(guard({ versions: { [NAME]: null } }).reason, /registry/);
  git(f.root, "tag", "v0.5.0");
  assert.match(guard({}).reason, /tag v0\.5\.0 exists locally/);
  git(f.root, "tag", "-d", "v0.5.0");
  git(f.root, "tag", "v0.5.0");
  git(f.root, "push", "-q", "origin", "refs/tags/v0.5.0");
  git(f.root, "tag", "-d", "v0.5.0");
  assert.match(guard({}).reason, /tag v0\.5\.0 exists on origin/);
  const empty = fixture({ unreleased: "" });
  assert.match(guard({}, empty).reason, /Unreleased is empty/);
  const two = fixture();
  const cfg = JSON.parse(readFileSync(join(two.root, "saf.config.json"), "utf8"));
  cfg.policies.release.packages = [".", "pkg/b"];
  write(two.root, "saf.config.json", cfg);
  write(two.root, "pkg/b/package.json", { name: "demo-b", version: "0.3.0" });
  pushAll(two.root, "second package");
  const fx = { ...two, config: config.resolveConfig(cfg) };
  assert.match(guard({ versions: { [NAME]: ["0.4.0"], "demo-b": [] } }, fx).reason, /versions differ/);
  const bad = { ...two, config: config.resolveConfig({ ...cfg, policies: { release: { ...cfg.policies.release, packages: ["../x"] } } }) };
  assert.match(guard({}, bad).reason, /not a folder inside the project/);
});

/** The state after --prepare: version 0.5.0 everywhere, CHANGELOG renamed, optionally the log entry, the release commit pushed. */
function released(withLog) {
  const f = fixture();
  write(f.root, "package.json", { name: NAME, version: "0.5.0" });
  write(f.root, "VERSION", "0.5.0\n");
  write(f.root, "CHANGELOG.md", `# Changelog\n\n## Unreleased\n\n## 0.5.0 — 2026-02-03\n\n${ADDED}\n## 0.4.0 — 2026-01-01\n`);
  if (withLog) write(f.root, "docs/plan/releases.md", `# Releases\n\n${rel.releaseLogLine({ version: "0.5.0", date: "2026-02-03", mid: "M1", head: f.head, from: "0.4.0", bump: "minor", reason: "Added" })}\n`);
  pushAll(f.root, "chore(release): v0.5.0 (M1)");
  return { ...f, sha: git(f.root, "rev-parse", "HEAD") };
}
const jobs = (...c) => c.map((conclusion, i) => ({ name: `job${i}`, status: "completed", conclusion }));
// the field names are the ones `gh run list --help` and `gh run view --help` list (databaseId, status, conclusion, headSha, jobs)
const ghFor = (sha, list, view) => (args) => {
  if (args[0] === "run" && args[1] === "list") return args[args.indexOf("--commit") + 1] === sha && args.includes("ci.yml") ? { code: 0, out: JSON.stringify(list.map((r) => ({ headSha: sha, ...r }))), err: "" } : { code: 1, out: "", err: "wrong query" };
  return { code: 0, out: JSON.stringify({ status: "completed", conclusion: "success", headSha: sha, jobs: view }), err: "" };
};
const RUNS = [{ databaseId: 77, status: "completed", conclusion: "success" }];

test("REL-AC-04 the tag step: G-ci refuses a skipped job, a missing run and a missing gh; G-log needs the entry", () => {
  const f = released(false);
  const guards = (gh) => byId(rel.releaseGuards(ctxOf(f, { versions: { [NAME]: ["0.4.0"] }, gh }), "M1", { step: "tag" }));
  const skipped = guards(ghFor(f.sha, RUNS, jobs("success", "skipped")));
  assert.equal(skipped["G-ci"].ok, false);
  assert.match(skipped["G-ci"].reason, /job1/);
  assert.equal(guards(undefined)["G-ci"].ok, false, "gh missing fails the guard");
  assert.equal(guards(ghFor(f.sha, [], []))["G-ci"].ok, false, "no run of the workflow for HEAD");
  assert.equal(skipped["G-log"].ok, false);
  assert.match(skipped["G-log"].reason, /docs\/plan\/releases\.md/);
});

test("REL-AC-04 the tag step: with a green run, the log entry and the release commit every guard passes; another commit on top does not", () => {
  const f = released(true);
  const guards = () => byId(rel.releaseGuards(ctxOf(f, { versions: { [NAME]: ["0.4.0"] }, gh: ghFor(f.sha, RUNS, jobs("success", "success")) }), "M1", { step: "tag" }));
  const all = guards();
  for (const id of ["G-switch", "G-branch", "G-milestone", "G-version", "G-ci", "G-log"]) assert.equal(all[id].ok, true, `${id}: ${all[id].reason}`);
  assert.equal(rel.chooseStep(ctxOf(f), "M1"), "tag", "a release commit at HEAD means the next step is the tag");
  write(f.root, "docs/plan/y.md", "y\n");
  pushAll(f.root, "another commit");
  assert.match(guards()["G-branch"].reason, /not the release commit/);
});

test("REL-AC-04 at the tag step the dry run prints only the --tag actions and what --prepare already did", () => {
  const f = released(true);
  const ctx = ctxOf(f, { versions: { [NAME]: ["0.4.0"] }, gh: ghFor(f.sha, RUNS, jobs("success")) });
  const lines = [];
  assert.equal(rel.runRelease(ctx, "M1", { out: (x) => lines.push(x) }), 0, lines.join("\n"));
  const text = lines.join("\n");
  assert.match(text, /next step: --tag/);
  assert.match(text, /--prepare already done: - v0\.5\.0 · 2026-02-03 · M1 · gate .* · from v0\.4\.0 · bump minor \(Added\)/);
  assert.match(text, /git tag -a v0\.5\.0/);
  assert.match(text, /git push --no-follow-tags origin refs\/tags\/v0\.5\.0/);
  assert.doesNotMatch(text, /--prepare would|set version|rename "## Unreleased"|append to|bump none/);
  assert.deepEqual(rel.readReleaseLog(lines.filter((l) => l.startsWith("--prepare already done: ")).map((l) => l.slice("--prepare already done: ".length)).join("\n")).length, 1, "the printed entry is a valid release-log line");
  const bare = released(false);
  const out = [];
  rel.runRelease(ctxOf(bare, { versions: { [NAME]: ["0.4.0"] }, gh: ghFor(bare.sha, RUNS, jobs("success")) }), "M1", { out: (x) => out.push(x) });
  assert.match(out.join("\n"), /--prepare already done: chore\(release\): v0\.5\.0 \(M1\) \(no entry in docs\/plan\/releases\.md\)/);
});

test("REL-AC-04 a package name that could read as an npm option never reaches npm; names are checked", () => {
  for (const name of ["-x", "--userconfig", "-g", "a b", "a;b", "A", ""]) assert.equal(rel.RELEASE.packageName.test(name), false, name);
  for (const name of [NAME, "@scope/pkg", "a.b_c~d"]) assert.equal(rel.RELEASE.packageName.test(name), true, name);
  for (const bad of ["--userconfig", "-x"]) {
    const f = fixture();
    write(f.root, "package.json", { name: bad, version: "0.4.0" });
    pushAll(f.root, "bad name");
    const ctx = ctxOf(f);
    const g = byId(rel.releaseGuards(ctx, "M1", { step: "prepare" }))["G-version"];
    assert.equal(g.ok, false);
    assert.match(g.reason, /no usable name/);
    assert.deepEqual(ctx.run.calls.filter((c) => c[0] === "npm"), [], "npm is never called with it");
  }
});

test("REL-AC-03 names printed by G-milestone have no control characters, whatever the file name, card status or gate says", () => {
  const f = fixture({ cardStatus: "done\u001b[31m\nboom" });
  const ctx = ctxOf(f);
  const run = (cmd, args) => (cmd === "git" && args[0] === "diff" ? { code: 0, out: "src/evil\u001b[31m\nname.js\0", err: "" } : ctx.run(cmd, args));
  const g = byId(rel.releaseGuards({ ...ctx, run }, "M1", { step: "prepare" }))["G-milestone"];
  assert.equal(g.ok, false);
  assert.doesNotMatch(g.reason, /[\u0000-\u001f\u007f]/);
  assert.match(g.reason, /src\/evil .*\[31m name\.js/);
  assert.match(g.reason, /T-M1-01 is not done \(done .*\[31m boom\)/);
});

const CONTROL = /[\u0000-\u001f\u007f]/;

test("REL-AC-04 nothing the dry run prints holds a control character: a heading, a config path or a release-log field with ESC is cleaned", () => {
  const f = fixture({ unreleased: "### Added\u001b[31m\n\n- a thing\n" });
  assert.doesNotMatch(rel.releaseBump("0.4.0", rel.readChangelog(changelog("### Added\u001b[31m\n\n- x\n"))).reason, CONTROL, "the reason that T-M3-10 writes into the log is clean");
  const lines = [];
  rel.runRelease(ctxOf(f), "M1", { out: (x) => lines.push(x) });
  assert.ok(lines.some((l) => /\(minor: Added/.test(l)), lines.join("\n"));
  for (const l of lines) assert.doesNotMatch(l, CONTROL, JSON.stringify(l));
  // a version file path with a control character is not accepted, and the message that names it is clean
  const g = f.config.policies.release;
  const badPath = { ...f, config: { ...f.config, policies: { ...f.config.policies, release: { ...g, versionFiles: ["VERSION\u001b[31m"] } } } };
  const out = [];
  rel.runRelease(ctxOf(badPath), "M1", { out: (x) => out.push(x) });
  assert.match(out.join("\n"), /not a folder inside the project/);
  for (const l of out) assert.doesNotMatch(l, CONTROL, JSON.stringify(l));
  // the release-log entry that "--prepare already done" prints
  const done = released(true);
  write(done.root, "docs/plan/releases.md", `# Releases\n\n- v0.5.0 · 2026-02-03 · M1 · gate ab\u001b[1mcd · from v0.4.\u001b[0m0 · bump minor (Added\u001b[31m)\n`);
  const tagLines = [];
  rel.runRelease(ctxOf(done, { versions: { [NAME]: ["0.4.0"] }, gh: ghFor(done.sha, RUNS, jobs("success")) }), "M1", { out: (x) => tagLines.push(x) });
  assert.ok(tagLines.some((l) => l.startsWith("--prepare already done: ")), tagLines.join("\n"));
  for (const l of tagLines) assert.doesNotMatch(l, CONTROL, JSON.stringify(l));
});

test("REL-AC-04 compareVersions orders x.y.z numerically and answers null (not an exception) for anything else; a bad registry version fails closed", () => {
  assert.ok(rel.compareVersions("1.2.3", "1.2.10") < 0 && rel.compareVersions("2.0.0", "1.9.9") > 0 && rel.compareVersions("1.0.0", "1.0.0") === 0);
  for (const bad of ["x", "1.0", "1.0.0-rc.1", undefined, null]) {
    assert.equal(rel.compareVersions(bad, "1.0.0"), null, String(bad));
    assert.equal(rel.compareVersions("1.0.0", bad), null, String(bad));
  }
});

test("REL-AC-04 usage: no milestone, an unknown option, a bad id or two ids exit 2; --prepare with --tag together exits 2 and writes nothing", () => {
  const f = fixture();
  for (const args of [[], ["--bogus", "M1"], ["nope"], ["M1", "M2"]]) assert.equal(cli(f.root, ...args).status, 2, args.join(" "));
  const both = cli(f.root, "M1", "--prepare", "--tag");
  assert.equal(both.status, 2);
  assert.match(both.stderr, /give one of --prepare and --tag/);
  assert.deepEqual(snapshot(f.root, [".git"]).filter((x) => x.startsWith(".saf")), [], "nothing was written");
});
