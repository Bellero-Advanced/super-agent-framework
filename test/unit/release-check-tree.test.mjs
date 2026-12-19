import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { card, cleanup, commitAll, git, gitRepo, lib, milestone, tmp, write } from "../helpers.mjs";

const rel = await lib("release.mjs");
const config = await lib("config.mjs");
after(cleanup);

const CHANGELOG = "# Changelog\n\n## Unreleased\n\n### Added\n\n- a thing\n\n## 0.4.0 — 2026-01-01\n\n### Added\n\n- first\n";

/** A project with a bare origin, M1 closed, `checks` set; everything pushed (same shape as release-checks.test.mjs). */
function fixture(checks) {
  const remote = tmp("saf-tree-remote-");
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
  return { root, config: config.resolveConfig(raw) };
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
const runner = (root) => {
  const real = rel.commandRunner(root);
  const gh = greenGh();
  return (cmd, args) => (cmd === "npm" ? { code: 1, out: "", err: "npm error code E404" } : cmd === "gh" ? gh(args) : real(cmd, args));
};
const ctxOf = (f, extra = {}) => ({ root: f.root, config: f.config, run: runner(f.root), now: () => new Date("2026-02-03T10:00:00Z"), ...extra });
const prepare = (ctx) => {
  const lines = [];
  return { code: rel.prepareRelease(ctx, "M1", { out: (s) => lines.push(s) }), text: lines.join("\n"), lines };
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

test("F-024 a timed-out release check leaves no child process running", () => {
  // `&& echo done` keeps a shell between the engine and the long-running node
  const f = fixture([`node -e "require('fs').writeFileSync('child.pid', String(process.pid)); setTimeout(()=>{},60000)" && echo done`]);
  f.config.workflow.commandTimeoutMs = 2000;
  let pid = 0;
  try {
    const r = prepare(ctxOf(f));
    assert.equal(r.code, 1, r.text);
    assert.ok(r.lines.at(-1).includes("(exit 124)"), r.text);
    pid = Number(readFileSync(join(f.root, "child.pid"), "utf8"));
    assert.ok(pid > 0, "the check wrote its pid");
    for (let i = 0; i < 30 && alive(pid); i++) sleep(100);
    assert.equal(alive(pid), false, `the check's child ${pid} is still running`);
  } finally {
    if (pid && alive(pid)) process.kill(pid, "SIGKILL");
  }
});

test("F-024 a timed-out check that writes to stderr shows that line in the printed tail", () => {
  const f = fixture([`node -e "console.error('stderr says hang'); setTimeout(()=>{},60000)"`]);
  f.config.workflow.commandTimeoutMs = 2000;
  const r = prepare(ctxOf(f));
  assert.equal(r.code, 1);
  assert.ok(r.text.includes("stderr says hang"), r.text);
  assert.ok(r.text.includes("<stopped: exceeded"), r.text);
  assert.ok(r.lines.at(-1).includes("(exit 124)"), r.text);
  assert.ok(!/ETIMEDOUT|saf-check-timeout/.test(r.text), "no internal marker is printed");
});

test("F-024 a failing check runs with ctx.env and its secret values are masked from that same env", () => {
  const VALUE = "ctx-env-secret-9876";
  const f = fixture([`node -e "console.log('seen=' + process.env.SAF_CTX_SECRET_TOKEN); process.exit(1)"`]);
  const r = prepare(ctxOf(f, { env: { ...process.env, SAF_CTX_SECRET_TOKEN: VALUE } }));
  assert.equal(r.code, 1);
  assert.ok(!r.text.includes(VALUE), r.text);
  assert.ok(r.text.includes("seen=<$SAF_CTX_SECRET_TOKEN>"), `the check saw the ctx.env value: ${r.text}`);
});

test("F-024 the marker checkrun.mjs prints is the one release.mjs reads", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "kit", "tools-saf", "lib", "checkrun.mjs"), "utf8");
  const marker = src.match(/CHECK_TIMEOUT_MARKER\s*=\s*"([^"]+)"/)?.[1];
  assert.ok(marker, "checkrun.mjs defines its marker");
  assert.equal(marker, rel.RELEASE.checkTimeoutMarker);
});
