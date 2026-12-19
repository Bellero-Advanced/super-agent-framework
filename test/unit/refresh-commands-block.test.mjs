import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup } from "../helpers.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { lib } from "../helpers.mjs";
import { REPO, equalCopies, fakeCtx, git, harness, planRepo, put, read, task } from "./refresh-fakes.mjs";

const { planSetup } = await lib("generate.mjs");
after(cleanup);

/** The fake upgrade of the example keeps its engine copy equal to kit/, so the final check is green. */
const upgradeEngine = (ex) => {
  mkdirSync(join(ex, "tools/saf"), { recursive: true });
  writeFileSync(join(ex, "tools/saf/x.mjs"), "engine\n");
};

/** A card repository with this repository's config and CLAUDE.md, the given CLAUDE.md text, and a started card. */
async function rootRepo(claude) {
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["scripts/**"] }] });
  put(root, "saf.config.json", readFileSync(join(REPO, "saf.config.json"), "utf8"));
  put(root, "CLAUDE.md", claude);
  equalCopies(root);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "root");
  task.startCard(fakeCtx(root, config), "T-M1-01");
  return root;
}

test("COPIES-AC-20 refresh syncs the Commands block of CLAUDE.md line by line, touches nothing else, and --check names the file before", async () => {
  const lines = readFileSync(join(REPO, "CLAUDE.md"), "utf8").split("\n");
  const at = lines.findIndex((l) => l.startsWith("npm run task:culprit"));
  const spaced = lines.findIndex((l) => l.startsWith("npm run task:probe"));
  assert.ok(at > 0 && spaced > 0);
  lines.splice(at, 1);
  lines[spaced - (spaced > at ? 1 : 0)] = lines[spaced - (spaced > at ? 1 : 0)].replace("npm run", "npm  run");
  lines.push("a hand-written line", "");
  const input = lines.join("\n");
  const root = await rootRepo(input);
  const config = JSON.parse(readFileSync(join(root, "saf.config.json"), "utf8"));
  const real = planSetup(root, config).actions.find((a) => a.path === "CLAUDE.md").content; // the rendering in this repository's layout
  const before = harness(root, upgradeEngine);
  assert.equal(await before.run(["--check"]), 1);
  assert.match(before.lines.join("\n"), /CLAUDE\.md/);
  const h = harness(root, upgradeEngine);
  assert.equal(await h.run(), 0, h.lines.join("\n"));
  assert.ok(h.lines.includes("commands block synced: CLAUDE.md"), h.lines.join("\n"));
  const out = read(root, "CLAUDE.md");
  const span = (md) => {
    const from = md.indexOf("```bash", md.indexOf("## Commands"));
    return [from, md.indexOf("```", from + 3)];
  };
  const [[from, to], [ofrom, oto]] = [span(real), span(out)];
  assert.equal(out.slice(ofrom, oto), real.slice(from, to), "the block equals the rendered one byte for byte");
  const [ifrom, ito] = span(input);
  assert.equal(out.slice(0, ofrom), input.slice(0, ifrom), "the lines before the block are byte-equal");
  assert.equal(out.slice(oto), input.slice(ito), "the lines after the block are byte-equal, the hand-written one included");
  const again = harness(root, upgradeEngine);
  assert.equal(await again.run(), 0, again.lines.join("\n"));
  assert.ok(!again.lines.some((l) => l.includes("commands block")), again.lines.join("\n"));
  assert.equal(await harness(root, upgradeEngine).run(["--check"]), 0);
});

test("COPIES-AC-20 a CLAUDE.md with no Commands heading stays byte-equal and prints the kept line", async () => {
  const body = "# Project\n\nno commands here\n";
  const root = await rootRepo(body);
  const h = harness(root, upgradeEngine);
  assert.equal(await h.run(), 0, h.lines.join("\n"));
  assert.equal(read(root, "CLAUDE.md"), body);
  assert.ok(h.lines.includes("kept (no commands block): CLAUDE.md"), h.lines.join("\n"));
});
