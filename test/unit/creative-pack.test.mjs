import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, tmp, write } from "../helpers.mjs";

const { generate } = await lib("generate.mjs");
const { resolveConfig, roleTable, validateConfig } = await lib("config.mjs");
const { loadPlan, sessionContext } = await lib("plan.mjs");
const { PACKS_SHIPPED, packHash, readPack } = await lib("packs.mjs");
const { mergeCard, startCard, verifyCard } = await lib("task.mjs");
after(cleanup);

const KIT = join(REPO, "kit", "tools-saf");
const PACK = join(KIT, "packs", "creative");
const BIN = join(KIT, "bin", "saf.mjs");
const ID = "T-M1-01";
const IMAGE = "art/hero.png";
const LEDGER = "art-ledger.jsonl";
const bytes = "image fixture\n";
const hash = createHash("sha256").update(bytes).digest("hex");
const row = (fields = {}) => ({
  path: IMAGE, sha256: hash, card: ID, brief: "docs/hero-brief.md",
  provider: "GPT image generation", at: "2026-12-19T00:00:00.000Z", ...fields,
});
const jsonl = (...rows) => rows.map((value) => JSON.stringify(value) + "\n").join("");
const settings = (budget) => ({ images: { dirs: ["art/**"], ledger: LEDGER, budget } });
const read = (root, path) => readFileSync(join(root, path), "utf8");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });

async function artCard({ budget = 3, files = {} } = {}) {
  const fixture = await planRepo({
    config: { workflow: settings(budget) },
    cards: [{ id: ID, touch: ["art/**", LEDGER] }], files,
  });
  const logs = [];
  const ctx = fakeCtx(fixture.root, fixture.config, { log: (line) => logs.push(line) });
  await startCard(ctx, ID);
  return { ...fixture, ctx, logs };
}

test("ART-AC-01 generate uses the built-in art-reviewer template and planner role", () => {
  const root = tmp();
  const answers = { version: 1, roles: { enabled: ["art-reviewer"] } };
  const role = roleTable(resolveConfig(answers)).find(({ name }) => name === "art-reviewer");
  assert.ok(role);
  assert.equal(role.tier, "planner");
  assert.equal(role.lane, "main");
  assert.equal(role.tools, "Read, Grep, Glob, Write, Bash");
  generate(root, answers);
  assert.match(read(root, ".claude/agents/art-reviewer.md"), /kind: art/);
});

test("ART-AC-02 task:page renders the art verdict, local image and five labels in English and Thai", async () => {
  const identifier = "artifact-" + "x".repeat(120);
  const brief = `---
card: ${ID}
kind: art
subject: build
verdict: pass
---

## Axes

| Axis | Result | Words |
|---|---|---|
| brief | pass | fits usage |
| reference | pass | matches silhouette |
| quality | pass | ${identifier} |
| consistency | pass | matches the set |
| rights | pass | sources recorded |

## Images

- ${IMAGE} — hero

## Findings

none
`;
  for (const [lang, labels] of [
    ["en", ["Art review", "Brief", "Reference", "Quality", "Consistency", "Rights", "Pass"]],
    ["th", ["รีวิวงานภาพ", "โจทย์", "ภาพอ้างอิง", "คุณภาพ", "ความสม่ำเสมอ", "สิทธิ์", "ผ่าน"]],
  ]) {
    const { root } = await planRepo({ cards: [{ id: ID }], config: { people: { docLanguage: lang } }, files: { [IMAGE]: bytes } });
    const rel = "docs/design/reviews/hero.md";
    write(root, rel, brief);
    const result = cli(root, "task", "page", rel);
    assert.equal(result.status, 0, result.stderr);
    const html = read(root, "docs/design/reviews/hero.html");
    assert.ok(html.includes(`<html lang="${lang}">`));
    for (const label of labels) assert.ok(html.includes(label), label);
    assert.match(html, /src="\.\.\/\.\.\/\.\.\/art\/hero\.png" alt="hero"/);
    assert.ok(html.includes(identifier), "keep the full evidence text");
    assert.match(html, /main\{[^}]*overflow-wrap:anywhere/);
    assert.match(html, /figure\{[^}]*max-width:100%/);
    assert.match(html, /td:nth-child\(2\)\{[^}]*white-space:nowrap/);
  }
});

test("ART-AC-03 verify requires the current hash even when another row has this image path", async () => {
  const { root, ctx, logs } = await artCard();
  write(root, IMAGE, bytes);
  for (const records of [[], [row({ sha256: "0".repeat(64) })]]) {
    if (records.length) write(root, LEDGER, jsonl(...records));
    logs.length = 0;
    assert.equal((await verifyCard(ctx, ID)).status, "failed");
    assert.ok(logs.some((line) => line.includes(IMAGE)), logs.join("\n"));
  }
  write(root, LEDGER, jsonl(row({ sha256: "0".repeat(64) }), row()));
  assert.equal((await verifyCard(ctx, ID)).status, "done");
});

test("ART-AC-03 malformed ledger line names its line number", async () => {
  const { root, ctx, logs } = await artCard();
  write(root, IMAGE, bytes);
  write(root, LEDGER, jsonl(row()) + "{invalid\n");
  assert.equal((await verifyCard(ctx, ID)).status, "failed");
  assert.match(logs.join("\n"), /art-ledger\.jsonl:2/);
});

test("ART-AC-03 deleted images need no ledger row", async () => {
  const { root, ctx } = await artCard({ files: { [IMAGE]: bytes } });
  rmSync(join(root, IMAGE));
  assert.equal((await verifyCard(ctx, ID)).status, "done");
});

test("ART-AC-04 verify stops the third image at a budget of two, counting only this milestone", async () => {
  const earlier = jsonl(row({ card: "T-M1-02", path: "art/one.png" }), row({ card: "T-M2-01", path: "art/other.png" }));
  const { root, ctx, logs } = await artCard({ budget: 2, files: { [LEDGER]: earlier } });
  write(root, IMAGE, bytes);
  write(root, LEDGER, earlier + jsonl(row({ card: "T-M1-03", path: "art/two.png" }), row()));
  assert.equal((await verifyCard(ctx, ID)).status, "failed");
  assert.match(logs.join("\n"), /image budget of M1 reached \(2\)/);
  write(root, LEDGER, earlier + jsonl(row()));
  assert.equal((await verifyCard(ctx, ID)).status, "done");
});

test("ART-AC-04 a card with no added image proceeds above budget", async () => {
  const { ctx } = await artCard({ budget: 0, files: { [LEDGER]: jsonl(row()) } });
  assert.equal((await verifyCard(ctx, ID)).status, "done");
});

test("ART-AC-03 verify recomputes the image hash after criteria commands", async () => {
  const { root, ctx, logs } = await artCard();
  write(root, IMAGE, bytes);
  write(root, LEDGER, jsonl(row()));
  const run = ctx.run;
  ctx.run = (command) => {
    write(root, IMAGE, "changed by a criterion");
    return run(command);
  };
  assert.equal((await verifyCard(ctx, ID)).status, "failed");
  assert.ok(logs.some((line) => line.includes(IMAGE)), logs.join("\n"));
});

test("ART-AC-04 prior ledger rows cannot be removed to make room for a new image", async () => {
  const earlier = jsonl(row({ card: "T-M1-02", path: "art/old.png" }));
  const { root, ctx, logs } = await artCard({ budget: 1, files: { [LEDGER]: earlier } });
  write(root, IMAGE, bytes);
  write(root, LEDGER, jsonl(row()));
  assert.equal((await verifyCard(ctx, ID)).status, "failed");
  assert.match(logs.join("\n"), /art-ledger\.jsonl.*append-only/);
});

for (const budget of [1, 2]) {
  test(`ART-AC-04 parallel ledger lines are unioned at merge with budget ${budget}`, async () => {
    const other = "T-M1-02";
    const otherImage = "art/banner.png";
    const { root, config } = await planRepo({
      config: { workflow: { ...settings(budget), sharedAppend: [LEDGER] } },
      cards: [{ id: ID, touch: [IMAGE, LEDGER] }, { id: other, touch: [otherImage, LEDGER] }],
    });
    const ctx = fakeCtx(root, config);
    for (const [id, path] of [[ID, IMAGE], [other, otherImage]]) {
      const { worktree } = startCard(ctx, id, { worktree: true });
      const lane = join(root, worktree);
      write(lane, path, bytes);
      write(lane, LEDGER, jsonl(row({ card: id, path })));
      assert.equal((await verifyCard(fakeCtx(lane, config), id)).status, "done");
      commitAll(lane, "image and ledger");
    }
    await mergeCard(ctx, ID, { checks: [] });
    if (budget === 1) {
      const before = git(root, "rev-parse", "HEAD");
      await assert.rejects(mergeCard(ctx, other, { checks: [] }), /image budget of M1 reached \(1\)/);
      assert.equal(git(root, "rev-parse", "HEAD"), before);
      assert.ok(!existsSync(join(root, otherImage)));
      assert.equal(read(root, LEDGER), jsonl(row()));
    } else {
      await mergeCard(ctx, other, { checks: [] });
      assert.equal(read(root, LEDGER), jsonl(row(), row({ card: other, path: otherImage })));
    }
    assert.equal(git(root, "status", "--porcelain"), "");
  });
}

test("ART-AC-05 the session summary and task:report show this milestone's images used and budget", async () => {
  const { root, config } = await planRepo({
    config: { workflow: settings(3) },
    cards: [{ id: ID }],
    files: { [LEDGER]: jsonl(row(), row({ card: "T-M2-01" })) },
  });
  assert.match(sessionContext(loadPlan(root, config)), /images: 1\/3/);
  const result = cli(root, "task", "report", "M1");
  assert.equal(result.status, 0, result.stderr);
  assert.match(read(root, "docs/plan/reports/M1.md"), /images: 1\/3/);
});

test("ART-AC-05 workflow.images accepts a complete setting and rejects an invalid budget or missing ledger", () => {
  assert.deepEqual(validateConfig({ version: 1, workflow: settings(0) }), []);
  assert.match(validateConfig({ version: 1, workflow: settings(-1) }).join("\n"), /images\.budget/);
  assert.match(validateConfig({ version: 1, workflow: { images: { dirs: ["art/**"], budget: 2 } } }).join("\n"), /ledger/);
});

test("ART-AC-06 creative is a shipped pack with three markdown skills and a matching hash", () => {
  assert.ok(PACKS_SHIPPED.includes("creative"));
  const pack = readPack(PACK);
  assert.ok(pack.ok, pack.problems.join("\n"));
  assert.deepEqual(pack.skills.map(({ name }) => name).sort(), ["art-brief", "art-ledger", "art-review"]);
  assert.ok(pack.files.every(({ path }) => path.endsWith(".md")));
  assert.equal(pack.hash, packHash(PACK, pack.files));
});

test("ART-AC-07 the templates and creative skills explain the review and key-free file handoff", () => {
  const producer = read(KIT, "templates/agents/art-producer.md");
  const reviewerFile = join(KIT, "templates", "agents", "art-reviewer.md");
  assert.ok(existsSync(reviewerFile));
  const reviewer = readFileSync(reviewerFile, "utf8");
  const brief = read(PACK, "skills/art-brief/SKILL.md");
  const ledger = read(PACK, "skills/art-ledger/SKILL.md");
  const review = read(PACK, "skills/art-review/SKILL.md");
  assert.match(producer, /reference images[^.]*\b(win|outrank)\b/i);
  assert.match(brief, /reference images[^.]*\b(first|outrank)\b/i);
  assert.match(producer, /task:approve[^\n]*--files/);
  for (const instructions of [producer, brief]) {
    for (const word of [/Codex/, /Claude Code/, /GPT session/, /references?/, /same card/, /file returns/, /never[^.]*API keys/i]) {
      assert.match(instructions.replace(/\s+/g, " "), word);
    }
  }
  for (const text of [producer, ledger]) {
    assert.match(text, /ledger/i);
    assert.match(text, /budget/i);
  }
  assert.match(ledger, /workflow\.sharedAppend/);
  for (const text of [producer, reviewer, review]) {
    assert.match(text.replace(/\s+/g, " "), /pass(?:es)?[^.]*before[^.]*owner/i);
  }
});

test("ART-AC-07 a read-only Codex reviewer hands the full Markdown to the main session", () => {
  const reviewer = read(KIT, "templates/agents/art-reviewer.md");
  const skill = read(PACK, "skills/art-review/SKILL.md");
  const docs = read(REPO, "docs/packs.md");
  for (const source of [reviewer, skill, docs]) {
    const text = source.replace(/\s+/g, " ");
    assert.match(text, /Codex[^.]*read-only/i);
    assert.match(text, /return[^.]*complete[^.]*Markdown/i);
    assert.match(text, /main session saves[^.]*unchanged[^.]*and renders/i);
    assert.match(text, /Claude Code[^.]*writes are allowed[^.]*review/i);
    assert.match(text, /review `\.md`[^.]*generated `\.html`[^.]*`touch`/i);
  }
});
