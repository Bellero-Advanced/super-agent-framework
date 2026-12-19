import assert from "node:assert/strict";
import childProcess, { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { existsSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, gitRepo, lib, planRepo, write } from "../helpers.mjs";

after(cleanup);
const { startCard, verifyCard } = await lib("task.mjs");
const { handoff, installProvider } = await lib("providers.mjs");
const id = "T-M1-01";
const read = (root, name) => readFileSync(join(root, name), "utf8");
const cli = (root, command, ...args) => spawnSync(process.execPath, [join(REPO, "bin/cli.mjs"), command, "--dir", root, ...args], { encoding: "utf8" });

test("BRIDGE-AC-01 init with the default, Claude, Codex or both", () => {
  for (const target of ["", "claude", "codex", "both"]) {
    const root = gitRepo();
    const result = cli(root, "init", ...(target ? ["--provider", target] : []));
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(root, "tools/saf/bin/handoff.mjs")));
    assert.ok(existsSync(join(root, ".claude/skills/saf-setup/SKILL.md")));
    const codex = ["both", "codex"].includes(target);
    assert.equal(existsSync(join(root, "AGENTS.md")), codex);
    if (codex) {
      assert.equal(read(root, "AGENTS.md"), read(REPO, "AGENTS.md"));
      assert.equal(read(root, ".agents/skills/saf/SKILL.md"), read(REPO, ".agents/skills/saf/SKILL.md"));
    }
  }
  const root = gitRepo();
  assert.notEqual(cli(root, "init", "--provider", "other").status, 0);
  assert.ok(!existsSync(join(root, "tools")));
});

test("BRIDGE-AC-02 upgrade preserves both user-owned instruction files", () => {
  const root = gitRepo();
  assert.equal(cli(root, "init").status, 0);
  write(root, "AGENTS.md", "custom");
  write(root, ".agents/skills/saf/SKILL.md", "custom skill");
  for (let i = 0; i < 2; i++) {
    const result = cli(root, "upgrade", "--provider", "both");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(root, "AGENTS.md"), "custom");
    assert.equal(read(root, ".agents/skills/saf/SKILL.md"), "custom skill");
  }
  if (process.platform !== "win32") {
    const other = gitRepo();
    symlinkSync(root, join(other, ".agents"));
    assert.throws(() => installProvider(other, "both"), /Unsafe/);
  }
});

async function fixture() {
  const { root, config } = await planRepo({ config: { workflow: { lanes: { code: 3, main: 1 } } }, cards: [{ id, touch: ["src/**"] }] });
  const ev = startCard(fakeCtx(root, config), id, { worktree: true });
  return { root, config, lane: join(root, ev.worktree) };
}

test("BRIDGE-AC-03 both directions see the same interrupted work without reading file contents", async () => {
  const { root, lane } = await fixture();
  write(lane, "src/unfinished.ts", "PRIVATE CONTENT");
  const [state] = handoff(root);
  assert.deepEqual(handoff(lane), [state]);
  assert.match(state.changes, /unfinished.ts/);
  assert.doesNotMatch(JSON.stringify(state), /PRIVATE CONTENT/);
  assert.deepEqual(state.touch, ["src/**"]);
  assert.ok(state.criteria.length);
  assert.match(state.next, /task:verify/);
});

test("BRIDGE-AC-03 identifies the lane when Git lists its short path", async (t) => {
  const { root, lane } = await fixture();
  const short = join(root, "SAFLAN~1").replaceAll("\\", "/");
  const native = realpathSync.native;
  const spawn = childProcess.spawnSync;
  t.mock.method(realpathSync, "native", (path) => path === short ? native(lane) : native(path));
  t.mock.method(childProcess, "spawnSync", (file, args, options) => {
    const result = spawn(file, args, options);
    if (file === "git" && args.includes("worktree") && args.includes("list")) {
      result.stdout = result.stdout.split("\0").map((entry) =>
        entry.startsWith("worktree ") && native(entry.slice(9)) === native(lane) ? `worktree ${short}` : entry).join("\0");
    }
    return result;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  write(lane, "src/unfinished.ts", "work in progress");
  assert.match(handoff(root)[0].changes ?? "", /unfinished.ts/);
});

test("BRIDGE-AC-03 keeps an alias that redirects the lane uninspected", async () => {
  const { root, lane } = await fixture();
  const alias = join(root, "redirected");
  symlinkSync(lane, alias, "junction");
  const evidence = `docs/plan/evidence/${id}.json`;
  write(root, evidence, { ...JSON.parse(read(root, evidence)), worktree: "redirected" });

  const [state] = handoff(root);
  assert.match(state.next, /Missing or unexpected worktree/);
  assert.equal(state.head, undefined);
});

test("BRIDGE-AC-04 stale and failed evidence never suggests a review pass", async () => {
  const { root, config, lane } = await fixture();
  write(lane, "src/complete.ts", "done");
  commitAll(lane, "build");
  const ev = await verifyCard(fakeCtx(lane, config), id);
  commitAll(lane, "evidence");
  assert.match(handoff(root)[0].next, /independent reviewer/);
  write(lane, "src/complete.ts", "changed");
  assert.match(handoff(root)[0].next, /task:verify/);
  commitAll(lane, "stale");
  assert.match(handoff(root)[0].next, /task:verify/);
  assert.ok(ev.verified.pass);
});

for (const axis of ["ux", "spec"]) {
  test(`BRIDGE-AC-04 a failed ${axis} round blocks review even on a clean verified lane`, async () => {
    const { root, config, lane } = await fixture();
    write(lane, "src/build.ts", "build");
    commitAll(lane, "build");
    await verifyCard(fakeCtx(lane, config), id);
    commitAll(lane, "evidence");
    assert.match(handoff(root)[0].next, /independent reviewer/);
    const { recordReview } = await lib("reviews.mjs");
    recordReview(fakeCtx(root, config), id, "fail", { axis, kinds: ["missing-test"], note: "missing case" });
    assert.match(handoff(root)[0].next, /task:verify/);
  });
}

test("BRIDGE-AC-04 a verified edit reverted before commit invalidates evidence", async () => {
  const { root, config, lane } = await fixture();
  write(lane, "src/work.ts", "before");
  commitAll(lane, "before");
  write(lane, "src/work.ts", "tested");
  await verifyCard(fakeCtx(lane, config), id);
  write(lane, "src/work.ts", "before");
  commitAll(lane, "evidence only");
  assert.match(handoff(root)[0].next, /task:verify/);
});
