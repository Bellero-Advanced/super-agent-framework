import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, git, planRepo, tmp, write } from "../helpers.mjs";

after(cleanup);
const { RELEASE, RELEASE_LOG } = await import(new URL("../../kit/tools-saf/lib/release.mjs", import.meta.url).href);
const SCRIPT = join(REPO, "kit", "tools-saf", "bin", "handoff.mjs");
const LOG = (v, d, mid) => `- v${v} · ${d} · ${mid} · gate abcdef1 · from v0.0.1 · bump minor (Unreleased)\n`;
const run = (root) => spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
const lines = (root) => run(root).stdout.replace(/\r\n/g, "\n").trimEnd().split("\n");

/** A project with a bare origin and a log whose last line is v1.1.0 (M2) after an untagged v1.0.0; HEAD is the release commit. */
async function project() {
  const { root } = await planRepo();
  const origin = tmp("saf-origin-");
  git(origin, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", origin);
  write(root, RELEASE_LOG, `# Releases\n\n${LOG("1.0.0", "2026-01-01", "M1")}${LOG("1.1.0", "2026-02-02", "M2")}`);
  commitAll(root, RELEASE.subject("1.1.0", "M2"));
  git(root, "push", "-q", "origin", "HEAD");
  return root;
}

test("BRIDGE-AC-05 (1) a release in flight is named first, HEAD is the release commit", async () => {
  const out = lines(await project());
  assert.equal(out[0], "Release in flight: v1.1.0 (M2) — logged 2026-02-02, no local tag v1.1.0");
  assert.match(out[1], /^release commit [0-9a-f]+: HEAD is the release commit$/);
  assert.equal(out[2], "next: npm run task:release -- M2");
  assert.equal(out.length, 3);
  assert.ok(!out.join("\n").includes("Run task:next"));
  assert.ok(!out.join("\n").includes("v1.0.0"));
});

test("BRIDGE-AC-05 (2) commits after the release commit are counted", async () => {
  const root = await project();
  commitAll(root, "one");
  commitAll(root, "two");
  assert.match(lines(root)[1], /HEAD is 2 commits after the release commit$/);
});

test("BRIDGE-AC-05 (3) a local tag makes the output the same as before the log line", async () => {
  const { root } = await planRepo();
  const before = run(root).stdout;
  write(root, RELEASE_LOG, `${LOG("1.0.0", "2026-01-01", "M1")}${LOG("1.1.0", "2026-02-02", "M2")}`);
  commitAll(root, RELEASE.subject("1.1.0", "M2"));
  git(root, "tag", "v1.1.0");
  assert.equal(run(root).stdout, before);
});

test("BRIDGE-AC-05 (4) no release log leaves the output as it was", async () => {
  const { root } = await planRepo();
  const out = run(root);
  assert.equal(out.status, 0);
  assert.equal(out.stdout.trim(), "No active cards. Run task:next from main.");
});

test("BRIDGE-AC-05 (5) without the origin remote the same lines appear", async () => {
  const root = await project();
  const withOrigin = run(root).stdout;
  git(root, "remote", "remove", "origin");
  assert.equal(run(root).stdout, withOrigin);
});

test("BRIDGE-AC-05 a release commit missing from HEAD's history is said so", async () => {
  const { root } = await planRepo();
  write(root, RELEASE_LOG, LOG("1.1.0", "2026-02-02", "M2"));
  commitAll(root, "not the release");
  assert.equal(lines(root)[1], `the release commit "${RELEASE.subject("1.1.0", "M2")}" is not in HEAD's history`);
});
