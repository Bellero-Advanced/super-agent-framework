import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** saf:refresh re-renders this repository's own generated files (docs/specs/refresh-copies.md rules 19-21, COPIES-AC-16 and COPIES-AC-17). */
const script = await import(pathToFileURL(join(REPO, "scripts", "refresh-copies.mjs")).href);
const { planSetup } = await lib("generate.mjs");
const task = await lib("task.mjs");
after(cleanup);

const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const sha1 = (s) => createHash("sha1").update(s).digest("hex");
const AGENT = ".claude/agents/implementer.md";
const RULE = ".claude/rules/tests.md";
const INDEX = "docs/INDEX.md";
const HAND = "# my own index, written by hand\n";

/** A card repository with a fresh SAF install (this repository's config), the agent and the rule worn away, a hand edit in INDEX.md. */
async function layout() {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["scripts/**"] }] });
  const answers = JSON.parse(readFileSync(join(REPO, "saf.config.json"), "utf8"));
  write(root, "saf.config.json", answers);
  write(root, ".saf/manifest.json", { version: "0", files: {} });
  const plan = planSetup(root, answers);
  const manifest = { version: "0", files: {} };
  const want = {};
  for (const p of [AGENT, RULE]) {
    want[p] = plan.actions.find((a) => a.path === p).content;
    write(root, p, `worn ${p}, written by a script\n`);
  }
  manifest.files[AGENT] = sha1("some other bytes\n"); // the manifest counts the agent as edited
  manifest.files[RULE] = sha1(`worn ${RULE}, written by a script\n`); // and the rule as unedited
  manifest.files[INDEX] = sha1("what setup wrote\n");
  write(root, INDEX, HAND);
  write(root, ".saf/manifest.json", manifest);
  for (const [kit, copy] of script.TABLE.pairs) for (const d of [kit, copy]) write(root, `${d}/a.mjs`, "same\n"); // the folder pairs are equal: only the root files can differ
  commitAll(root, "install");
  task.startCard(fakeCtx(root, config), "T-M1-01");
  return { root, want };
}

/** Both upgrades are faked: the run touches only what the script itself writes. */
const run = (root, argv = []) => {
  const lines = [];
  const io = { out: (l) => lines.push(l), err: (l) => lines.push(l) };
  return script.refresh({ root, argv, spawn: () => 0, ...io }).then((code) => ({ code, lines }));
};

test("COPIES-AC-16 saf:refresh re-renders the agent and the rule even when the manifest counts one as edited, names them, and a second run re-renders nothing", async () => {
  const { root, want } = await layout();
  const first = await run(root);
  for (const p of [AGENT, RULE]) {
    assert.equal(read(root, p), want[p]);
    assert.ok(first.lines.includes(`  ${p}`), first.lines.join("\n"));
  }
  assert.ok(first.lines.includes("re-rendered: 2"), first.lines.join("\n"));
  const manifest = JSON.parse(read(root, ".saf/manifest.json")).files;
  assert.equal(manifest[AGENT], sha1(want[AGENT]));
  const second = await run(root);
  assert.ok(second.lines.includes("re-rendered: 0"), second.lines.join("\n"));
  assert.deepEqual(second.lines.filter((l) => l.startsWith("  .claude/")), []);
});

test("COPIES-AC-17 docs/INDEX.md keeps its hand edit; --check passes for it and names the stale agent file before the refresh", async () => {
  const { root } = await layout();
  const before = await run(root, ["--check"]);
  assert.equal(before.code, 1, before.lines.join("\n"));
  assert.ok(before.lines.some((l) => l.includes(AGENT)), before.lines.join("\n"));
  assert.ok(!before.lines.some((l) => l.includes(INDEX)), "the kept file is not named");
  await run(root);
  assert.equal(read(root, INDEX), HAND);
  const after = await run(root, ["--check"]);
  assert.ok(!after.lines.some((l) => l.includes(AGENT) || l.includes(INDEX)), after.lines.join("\n"));
});
