import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, git, gitRepo, lib, milestone, tmp, write } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
const { NOT_ASKED } = await lib("choices.mjs");
after(cleanup);

const CHANGELOG = "# Changelog\n\n## Unreleased\n\n### Added\n\n- a thing\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n";
const FILES = ["package.json", "VERSION", "CHANGELOG.md"];

/** A project with a bare origin, M1 closed, `checks` set; everything pushed. */
function fixture(checks) {
  const remote = tmp("saf-chk-remote-");
  git(remote, "init", "--bare", "-q");
  const root = gitRepo();
  const raw = { version: 1, stack: { packageManager: "none" }, policies: { release: { auto: "on", versionFiles: ["VERSION"], checks } } };
  write(root, "saf.config.json", raw);
  write(root, "package.json", { name: "demo-pkg", version: "0.4.0" });
  write(root, "VERSION", "0.4.0\n");
  write(root, "CHANGELOG.md", CHANGELOG);
  write(root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status: "done", cards: ["T-M1-01"] }));
  write(root, "docs/plan/tasks/M1/T-M1-01.md", card({ id: "T-M1-01" }));
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", status: "done" });
  const head = commitAll(root, "work");
  write(root, "docs/plan/evidence/M1.json", { id: "M1", kind: "milestone", verified: { head, gates: [{ id: "cards", pass: true }] } });
  commitAll(root, "close M1");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  return { root, remote, config: config.resolveConfig(raw) };
}
/** Real git; the registry is a fake (this suite never reaches npm). */
/** A `gh` fake that reports one finished, green run for the commit asked about (rule 28: --prepare reads CI of HEAD). */
const greenGh = () => {
  let sha = "";
  return (args) => {
    if (args[1] === "list") sha = args[args.indexOf("--commit") + 1];
    const run = { status: "completed", conclusion: "success", headSha: sha };
    return args[1] === "list" ? { code: 0, out: JSON.stringify([{ databaseId: 77, ...run }]), err: "" } : { code: 0, out: JSON.stringify({ ...run, jobs: [{ name: "test", status: "completed", conclusion: "success" }] }), err: "" };
  };
};
const runner = (root) => {
  const real = rel.commandRunner(root);
  const gh = greenGh();
  return (cmd, args) => (cmd === "npm" ? { code: 1, out: "", err: "npm error code E404" } : cmd === "gh" ? gh(args) : real(cmd, args));
};
const ctxOf = (f) => ({ root: f.root, config: f.config, run: runner(f.root), now: () => new Date("2026-02-03T10:00:00Z") });
const prepare = (ctx) => {
  const lines = [];
  return { code: rel.prepareRelease(ctx, "M1", { out: (s) => lines.push(s) }), text: lines.join("\n"), lines };
};
const bytes = (root) => FILES.map((f) => readFileSync(join(root, f), "utf8"));
const FAIL = `node -e "console.log('check says no'); process.exit(1)"`;
const PASS = `node -e "console.log('check ok')"`;

test("REL-AC-13 a failing release check stops --prepare: files back, nothing staged, HEAD and origin unchanged", () => {
  const f = fixture([PASS, FAIL, PASS]);
  const before = { files: bytes(f.root), head: git(f.root, "rev-parse", "HEAD"), origin: git(f.remote, "for-each-ref") };
  const r = prepare(ctxOf(f));
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, new RegExp(`\\$ ${PASS.replace(/[$()*+.?[\]\\^{|}]/g, "\\$&")}`));
  assert.ok(r.text.includes("check says no"), r.text);
  assert.ok(r.lines.at(-1).startsWith(`✗ release check failed: ${FAIL} (exit 1) — every file is back as it was; nothing was committed or pushed`), r.lines.at(-1));
  assert.deepEqual(bytes(f.root), before.files);
  assert.equal(git(f.root, "diff", "--cached", "--name-only"), "");
  assert.equal(git(f.root, "rev-parse", "HEAD"), before.head);
  assert.equal(git(f.remote, "for-each-ref"), before.origin);
  assert.equal(r.text.split("\n").filter((l) => l.startsWith("$ ")).length, 2, "the check after the failing one never runs");
});

test("REL-AC-13 passing release checks let --prepare commit and push; the dry run lists each check", () => {
  const f = fixture([PASS]);
  const ctx = ctxOf(f);
  const plan = rel.planRelease(ctx, "M1");
  assert.ok(plan.prepare.includes(`run release check: ${PASS}`));
  const last = plan.prepare.findLastIndex((l) => /^(set |rename |append to )/.test(l));
  assert.equal(plan.prepare.indexOf(`run release check: ${PASS}`), last + 1, "the check line follows the LAST file-change line");
  const r = prepare(ctx);
  assert.equal(r.code, 0, r.text);
  assert.equal(git(f.root, "log", "-1", "--format=%s"), "chore(release): v0.5.0 (M1)");
  assert.equal(git(f.remote, "rev-parse", "main"), git(f.root, "rev-parse", "HEAD"));
});

test("REL-AC-13 a check that sees the bumped files runs before the commit; a timeout stops the release too", () => {
  const seen = fixture([`node -e "process.exit(require('fs').readFileSync('VERSION','utf8').trim()==='0.5.0'?0:1)"`]);
  assert.equal(prepare(ctxOf(seen)).code, 0);
  const slow = fixture([`node -e "setTimeout(()=>{},60000)"`]);
  slow.config.workflow.commandTimeoutMs = 300;
  const r = prepare(ctxOf(slow));
  assert.equal(r.code, 1);
  assert.ok(r.lines.at(-1).includes("release check failed"), r.text);
  assert.equal(git(slow.root, "diff", "--name-only"), "");
});

test("REL-AC-13 a failing check that prints a secret env value or a URL credential never shows it; a timeout reads as exit 124", () => {
  const f = fixture([`node -e "console.log(process.env.SAF_TEST_SECRET_TOKEN + ' https://user:' + 'hunter2' + 'pass' + '@example.com/x'); process.exit(1)"`]);
  const VALUE = "s3cr3t-value-123456";
  process.env.SAF_TEST_SECRET_TOKEN = VALUE;
  let r;
  try {
    r = prepare(ctxOf(f));
  } finally {
    delete process.env.SAF_TEST_SECRET_TOKEN;
  }
  assert.equal(r.code, 1);
  assert.ok(!r.text.includes(VALUE) && !r.text.includes("hunter2pass"), r.text);
  assert.ok(r.text.includes("<$SAF_TEST_SECRET_TOKEN>"), r.text);
  const slow = fixture([`node -e "setTimeout(()=>{},60000)"`]);
  slow.config.workflow.commandTimeoutMs = 300;
  const t = prepare(ctxOf(slow));
  assert.ok(t.lines.at(-1).includes("(exit 124)") && t.text.includes("<stopped: exceeded"), t.text);
});

test("REL-AC-13 a checks value that is not a list of non-empty strings fails the guards with the reason", () => {
  const f = fixture(["ok"]);
  f.config.policies.release.checks = ["ok", ""];
  const r = prepare(ctxOf(f));
  assert.equal(r.code, 1);
  assert.ok(r.text.includes("policies.release.checks must be a list of non-empty command strings"), r.text);
  assert.equal(config.resolveConfig({ version: 1 }).policies.release.checks, undefined, "no default key: the guards read a missing list as none");
  assert.ok(NOT_ASKED["policies.release.checks"].en && NOT_ASKED["policies.release.checks"].th);
});

test("REL-AC-14 this repository lists every engine VERSION copy and runs the refresh check and npm test before a release", () => {
  const cfg = JSON.parse(readFileSync(join(REPO, "saf.config.json"), "utf8")).policies.release;
  const tracked = execFileSync("git", ["ls-files", "--", "*tools/saf/VERSION"], { cwd: REPO, encoding: "utf8" }).split(/\r?\n/).filter((p) => /(^|\/)tools\/saf\/VERSION$/.test(p));
  assert.ok(tracked.length >= 2, "the repository tracks its engine copies");
  for (const p of [...tracked, "kit/tools-saf/VERSION"]) assert.ok(cfg.versionFiles.includes(p), `${p} is in versionFiles`);
  for (const c of ["npm run saf:refresh -- --check", "npm test"]) assert.ok(cfg.checks.includes(c), `checks has ${c}`);
  for (const f of [["test", "package", "pack.test.mjs"], ["test", "e2e", "init.test.mjs"]]) {
    assert.doesNotMatch(readFileSync(join(REPO, ...f), "utf8"), /\b\d+\.\d+\.\d+\b/, `no literal version in ${f.join("/")}`);
  }
});
