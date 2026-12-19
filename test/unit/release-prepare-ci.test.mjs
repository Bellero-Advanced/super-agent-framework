import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, commitAll, git, gitRepo, lib, tmp, write, card, milestone } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
after(cleanup);

// REL-AC-18 (rule 28): the prepare step reads CI of HEAD like the tag step. Real git in temp repos with a bare temp
// remote; the registry and `gh` are fakes, so nothing here reaches the network or a real remote.
const FILES = ["package.json", "VERSION", "CHANGELOG.md", "docs/plan/releases.md"];
const read = (root, file) => { try { return readFileSync(join(root, file), "utf8"); } catch { return null; } };

function fixture() {
  const remote = tmp("saf-prep-ci-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on", packages: ["."], versionFiles: ["VERSION"] } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: "demo-pkg", version: "0.4.0", description: "x" });
  write(root, "VERSION", "0.4.0\n");
  write(root, "CHANGELOG.md", "# Changelog\n\n## Unreleased\n\n### Added\n\n- a thing\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n");
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, remote, config: config.resolveConfig(raw), sha: git(root, "rev-parse", "HEAD") };
}

const job = (name, conclusion, status = "completed") => ({ name, status, conclusion });
/** `gh` answering for `sha`: the newest run `run` (null = none) with the given jobs; `undefined` gh = not installed. */
const ghFor = (sha, run, jobs) => (args) => {
  if (args[1] === "list") return { code: 0, out: JSON.stringify(run ? [{ databaseId: 77, headSha: sha, ...run }] : []), err: "" };
  return { code: 0, out: JSON.stringify({ headSha: sha, status: "completed", conclusion: "success", jobs }), err: "" };
};
const ctxOf = (f, gh) => {
  const real = rel.commandRunner(f.root);
  const run = (cmd, args) => {
    run.calls.push([cmd, ...args]);
    if (cmd === "npm") return { code: 0, out: JSON.stringify(["0.3.0", "0.4.0"]), err: "" };
    if (cmd === "gh") return gh ? gh(args) : { code: 127, out: "", err: "gh: not found" };
    return real(cmd, args);
  };
  run.calls = [];
  return { root: f.root, config: f.config, run, now: () => new Date("2026-02-03T10:00:00Z") };
};
const lines = (fn, ctx) => {
  const l = [];
  return { code: fn(ctx, "M1", { out: (s) => l.push(s) }), text: l.join("\n") };
};
const snap = (f) => ({ files: FILES.map((x) => read(f.root, x)), staged: git(f.root, "diff", "--cached", "--name-only"), head: git(f.root, "rev-parse", "HEAD"), origin: git(f.remote, "rev-parse", "main") });

const RED = [
  ["a failed job", (sha) => ghFor(sha, { status: "completed", conclusion: "failure" }, [job("test (ubuntu-latest · node 22)", "success"), job("test (windows-latest · node 22)", "failure")]), /test \(windows-latest · node 22\)/],
  ["a run still in progress", (sha) => ghFor(sha, { status: "in_progress", conclusion: "" }, [job("test", "", "in_progress")]), /in_progress/],
  ["no run", (sha) => ghFor(sha, null, []), /no run of/],
  ["gh not found", () => undefined, /gh failed/],
];

for (const [label, make, reason] of RED) {
  test(`REL-AC-18 ${label}: the dry run prints ✗ G-ci and --prepare writes, stages, commits and pushes nothing`, () => {
    const f = fixture();
    const before = snap(f);
    const dry = lines(rel.runRelease, ctxOf(f, make(f.sha)));
    assert.equal(dry.code, 1, dry.text);
    assert.match(dry.text, /✗ G-ci — .*/);
    assert.match(dry.text, new RegExp(`✗ G-ci — .*${reason.source}`));
    const ctx = ctxOf(f, make(f.sha));
    const r = lines(rel.prepareRelease, ctx);
    assert.equal(r.code, 1, r.text);
    assert.match(r.text, new RegExp(`✗ G-ci — .*${reason.source}`));
    assert.deepEqual(snap(f), before, "files, index, HEAD and origin unchanged");
    assert.deepEqual(ctx.run.calls.filter((c) => c[0] === "git" && ["add", "commit", "push", "tag"].includes(c.find((a) => !a.startsWith("-")) ?? "")), [], "no git write call");
  });
}

test("REL-AC-18 every job green: G-ci passes in the dry run and --prepare commits and pushes", () => {
  const f = fixture();
  const gh = ghFor(f.sha, { status: "completed", conclusion: "success" }, [job("a", "success"), job("b", "success")]);
  const dry = lines(rel.runRelease, ctxOf(f, gh));
  assert.match(dry.text, /✓ G-ci — run 77 of ci\.yml for [0-9a-f]+ succeeded in all 2 jobs/);
  assert.doesNotMatch(dry.text, /✗/);
  const r = lines(rel.prepareRelease, ctxOf(f, gh));
  assert.equal(r.code, 0, r.text);
  assert.equal(git(f.root, "log", "-1", "--format=%s"), "chore(release): v0.5.0 (M1)");
  assert.equal(git(f.remote, "rev-parse", "main"), git(f.root, "rev-parse", "HEAD"));
});
