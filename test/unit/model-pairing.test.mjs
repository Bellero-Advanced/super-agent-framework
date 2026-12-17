import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, gitRepo, lib, planRepo, write } from "../helpers.mjs";

/** Builder and reviewer pairing by risk (docs/specs/model-pairing.md, scenarios PAIR-AC-01 … PAIR-AC-07; folded B-009 and B-182). */
const task = await lib("task.mjs");
const rv = await lib("reviews.mjs");
const lint = await lib("lint.mjs");
const { QUESTIONS } = await lib("choices.mjs");
const { NEW_SETUP_PAIRING, PAIRING, resolveConfig, pairingAgents, validateConfig } = await lib("config.mjs");
const { RISK_LEVELS, loadPlan } = await lib("plan.mjs");
const { generate, refreshKitFiles } = await lib("generate.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
after(cleanup);

const read = (...p) => readFileSync(join(REPO, ...p), "utf8").replace(/\r\n/g, "\n");
const evidence = (root, id) => JSON.parse(readFileSync(join(root, task.evidencePath(id)), "utf8"));
/** A card file with the frontmatter lines `extra` (`risk: high`, `live: true`, …). */
const cardFile = (id, extra = [], touch = ["src/**"]) =>
  `---\nid: ${id}\nmilestone: M1\ntitle: card ${id}\nsize: M\nrole: implementer\n${extra.join("\n")}${extra.length ? "\n" : ""}touch:\n${touch.map((t) => `  - ${JSON.stringify(t)}`).join("\n")}\ndont_touch: []\nscenarios: []\n---\n\n# ${id}\n\n## Done when\n\n- \`true\`\n`;
const project = (cards, config = {}) =>
  planRepo({ config, cards: cards.map((c) => ({ id: c.id })), files: Object.fromEntries(cards.map((c) => [`docs/plan/tasks/M1/${c.id}.md`, cardFile(c.id, c.extra, c.touch)])) });
const passedCard = async (ctx, id, file) => {
  task.startCard(ctx, id);
  write(ctx.root, file, `${id}\n`);
  assert.equal((await task.verifyCard(ctx, id)).status, "done");
};
const logCtx = (root, config) => {
  const logged = [];
  return { ctx: fakeCtx(root, config, { log: (l) => logged.push(l) }), logged };
};

test("PAIR-AC-01 a card with risk: urgent is a plan issue naming risk and RISK_LEVELS; normal and high read", async () => {
  const { root, config } = await project([{ id: "T-M1-01", extra: ["risk: urgent"] }, { id: "T-M1-02", extra: ["risk: high"] }, { id: "T-M1-03", touch: ["lib/**"] }]);
  const plan = loadPlan(root, config);
  const mine = plan.issues.filter((i) => i.includes("T-M1-01"));
  assert.equal(mine.length, 1, plan.issues.join("\n"));
  assert.match(mine[0], /risk must be one of normal, high \(RISK_LEVELS\), not "urgent"/);
  assert.deepEqual(RISK_LEVELS, ["normal", "high"]);
  assert.deepEqual(task.stateCheck({ root, config }).issues.filter((i) => i.includes("risk")).length, 1);
  assert.equal(plan.issues.filter((i) => i.includes("T-M1-02") || i.includes("T-M1-03")).length, 0);
  assert.deepEqual([plan.cards.get("T-M1-01").risk, plan.cards.get("T-M1-02").risk, plan.cards.get("T-M1-03").risk], ["normal", "high", "normal"]);
});

test("PAIR-AC-02 generate with models.pairing on writes the strong agents of the code builders and the reviewer; off, or a disabled role, writes none", () => {
  const answers = (pairing, enabled) => ({ project: { name: "Demo", type: "api" }, stack: { packageManager: "npm", commands: { test: "npm test" } }, models: { ...(pairing ? { pairing } : {}) }, roles: { enabled } });
  const root = gitRepo();
  const { config } = generate(root, answers("on", ["db-guardian"]), { now: new Date("2026-01-02T00:00:00Z") });
  const front = (name) => Object.fromEntries(read_(root, `.claude/agents/${name}.md`).split("---")[1].trim().split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
  const impl = front("implementer-strong");
  assert.equal(impl.name, "implementer-strong");
  assert.equal(impl.model, config.models.planner);
  assert.equal(impl.effort, PAIRING.builderEffort);
  assert.match(impl.description, /^"Stronger implementer — the planner model at \S+ effort;/);
  const rev = front("spec-reviewer-strong");
  assert.equal(rev.model, config.models.planner);
  assert.equal(rev.effort, PAIRING.reviewerEffort);
  assert.match(read_(root, ".claude/agents/spec-reviewer-strong.md"), /tools: Read, Grep, Glob/, "the reviewer stays read only");
  assert.ok(existsSync(join(root, ".claude/agents/qa-runner-strong.md")) && existsSync(join(root, ".claude/agents/db-guardian-strong.md")), "every code-lane builder");
  assert.ok(!existsSync(join(root, ".claude/agents/designer-strong.md")), "a main-lane role gets none");
  assert.deepEqual(pairingAgents(config).map((a) => a.name).sort(), ["db-guardian-strong", "implementer-strong", "qa-runner-strong", "spec-reviewer-strong"]);
  assert.match(read_(root, ".claude/commands/saf.md"), /risk: high` takes the `-strong` builder/);
  const off = gitRepo();
  const made = generate(off, answers("off", []), { now: new Date("2026-01-02T00:00:00Z") });
  assert.ok(!existsSync(join(off, ".claude/agents/implementer-strong.md")) && !existsSync(join(off, ".claude/agents/spec-reviewer-strong.md")), "off: none");
  assert.deepEqual(pairingAgents(made.config), []);
  assert.doesNotMatch(read_(off, ".claude/commands/saf.md"), /-strong/);
  assert.ok(validateConfig({ version: 1, models: { pairing: "maybe" } }).length, "another value is refused");
  assert.ok(validateConfig({ version: 1, roles: { enabled: [], custom: [{ name: "implementer-strong", description: "x", tier: "builder" }] }, models: { pairing: "on" } }).some((e) => e.includes("implementer-strong")), "a custom role may not take a strong name");
});
const read_ = (root, rel) => readFileSync(join(root, rel), "utf8");

test("PAIR-AC-03 task:start of a risk: high card names both strong agents in its agent line and the evidence; a normal card keeps its agent", async () => {
  const { root, config } = await project([{ id: "T-M1-01", extra: ["risk: high"] }, { id: "T-M1-02", touch: ["lib/**"] }], { models: { pairing: "on" } });
  const ctx = fakeCtx(root, config);
  const ev = task.startCard(ctx, "T-M1-01");
  assert.equal(ev.started.agent, "implementer-strong");
  assert.equal(ev.started.reviewer, "spec-reviewer-strong");
  assert.deepEqual(evidence(root, "T-M1-01").started.agent, "implementer-strong");
  assert.equal(evidence(root, "T-M1-01").started.reviewer, "spec-reviewer-strong");
  const plan = loadPlan(root, config);
  const lines = task.effortLines(config, plan.cards.get("T-M1-01"), ev);
  assert.match(lines[0], new RegExp(`^ {2}agent implementer-strong · effort ${PAIRING.builderEffort} · size M`));
  assert.ok(lines.some((l) => l.includes("implementer-strong") && l.includes("spec-reviewer-strong") && l.includes("risk high")), lines.join("\n"));
  });

test("PAIR-AC-03 a normal card, and a risk: high card with pairing off, record no strong agent", async () => {
  for (const [models, extra] of [[{ pairing: "on" }, []], [{}, ["risk: high"]]]) {
    const { root, config } = await project([{ id: "T-M1-01", extra }], { models });
    const ev = task.startCard(fakeCtx(root, config), "T-M1-01");
    assert.equal(ev.started.agent, undefined);
    assert.equal(ev.started.reviewer, undefined);
    const lines = task.effortLines(config, loadPlan(root, config).cards.get("T-M1-01"), ev);
    assert.match(lines[0], /^ {2}agent implementer · effort high · size M/);
    assert.equal(lines.length, 1);
  }
});

test("PAIR-AC-04 after PAIRING.escalateAfter failed rounds the fail message and task:start --restart name implementer-strong and a new reviewer; at the stop limit the card is held as before", async () => {
  const { root, config } = await project([{ id: "T-M1-01" }], { models: { pairing: "on" } });
  const { ctx, logged } = logCtx(root, config);
  await passedCard(ctx, "T-M1-01", "src/a.ts");
  // before any failed round the started card names no strong agent
  assert.equal(evidence(root, "T-M1-01").started.agent, undefined);
  assert.equal(logged.filter((l) => l.includes("implementer-strong")).length, 0, "no failed round: nothing is said");
  assert.ok(PAIRING.escalateAfter >= 1 && PAIRING.escalateAfter < rv.REVIEW_STOP.fails, "the escalation comes before the hold");
  for (let n = 1; n < PAIRING.escalateAfter; n++) {
    rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
    await task.verifyCard(ctx, "T-M1-01");
    assert.equal(logged.filter((l) => l.includes("implementer-strong")).length, 0, "below the limit nothing is said");
  }
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
  const line = logged.find((l) => l.includes("implementer-strong"));
  assert.ok(line && line.includes(`${PAIRING.escalateAfter} failed review round(s)`) && line.includes("the reviewer must be a new agent"), logged.join("\n"));
  const plan = loadPlan(root, config);
  const lines = task.effortLines(config, plan.cards.get("T-M1-01"), task.startCard(ctx, "T-M1-01", { restart: true }));
  assert.match(lines[0], /^ {2}agent implementer-strong · effort /);
  assert.ok(lines.some((l) => l.includes("the reviewer must be a new agent")), lines.join("\n"));
  assert.equal(evidence(root, "T-M1-01").started.agent, "implementer-strong");
  assert.equal(evidence(root, "T-M1-01").started.failedRounds, PAIRING.escalateAfter);
  assert.equal(evidence(root, "T-M1-01").started.reviewer, undefined, "a normal card names no strong reviewer in evidence");
  // the stop rule is unchanged: at its limit the held text comes and the escalation line does not
  await task.verifyCard(ctx, "T-M1-01");
  logged.length = 0;
  for (let n = PAIRING.escalateAfter; n < rv.REVIEW_STOP.fails; n++) {
    rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
    if (n + 1 < rv.REVIEW_STOP.fails) await task.verifyCard(ctx, "T-M1-01");
  }
  assert.ok(logged.some((l) => l.includes("is held")), logged.join("\n"));
  assert.ok(!logged.some((l) => l.includes("implementer-strong")), "a held card gets the held text only");
  assert.throws(() => rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] }), /is held/);
});

test("PAIR-AC-04 with pairing off the fail message and the restart name no strong agent", async () => {
  const { root, config } = await project([{ id: "T-M1-01" }]);
  const { ctx, logged } = logCtx(root, config);
  await passedCard(ctx, "T-M1-01", "src/a.ts");
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
  assert.deepEqual(logged.filter((l) => l.includes("pairing") || l.includes("strong")), []);
  const ev = task.startCard(ctx, "T-M1-01", { restart: true });
  assert.equal(ev.started.agent, undefined);
  assert.equal(ev.started.failedRounds, undefined);
});

test("B-009 a pass on the commit of the last failed round, with no verify since, is refused; a new verify allows it", async () => {
  const { root, config } = await project([{ id: "T-M1-01" }]);
  const ctx = fakeCtx(root, config);
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  write(lane, "src/a.ts", "1\n");
  await task.verifyCard(fakeCtx(lane, config), "T-M1-01");
  commitAll(lane, "T-M1-01 work");
  rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
  assert.throws(() => rv.recordReview(ctx, "T-M1-01", "pass"), /round 1 failed on this commit .* no .* ran since/);
  assert.equal(rv.readReviews(root, "T-M1-01").rounds.length, 1, "nothing written");
  // another axis is another review: the same commit may pass there
  rv.recordReview(ctx, "T-M1-01", "pass", { axis: "ux", page: undefined });
  // after a new verify and a new commit the spec pass is recorded
  write(lane, "src/a.ts", "2\n");
  await task.verifyCard(fakeCtx(lane, config), "T-M1-01");
  commitAll(lane, "T-M1-01 fix");
  assert.equal(rv.recordReview(ctx, "T-M1-01", "pass").round, 3);
});

test("PAIR-AC-02 a re-run, and refreshKitFiles, on a project whose config has no models.pairing write no strong file; on to off removes the unedited ones", () => {
  const now = new Date("2026-01-02T00:00:00Z");
  const answers = (pairing) => ({ project: { name: "Demo", type: "api" }, stack: { packageManager: "npm", commands: { test: "npm test" } }, ...(pairing ? { models: { pairing } } : {}) });
  const strong = (root) => ["implementer", "qa-runner", "spec-reviewer"].map((r) => join(root, ".claude/agents", `${r}-strong.md`));
  // an older project: set up, then its config loses the key
  const old = gitRepo();
  generate(old, answers("off"), { now });
  const cfg = JSON.parse(read_(old, "saf.config.json"));
  delete cfg.models.pairing;
  write(old, "saf.config.json", cfg);
  const rerun = generate(old, answers(), { now });
  assert.equal(rerun.config.models.pairing, "off");
  assert.ok(strong(old).every((f) => !existsSync(f)), "a re-run writes no strong file");
  refreshKitFiles(old);
  assert.ok(strong(old).every((f) => !existsSync(f)), "refreshKitFiles writes none");
  // on, then off: the unedited strong files go
  const root = gitRepo();
  generate(root, answers("on"), { now });
  assert.ok(strong(root).every((f) => existsSync(f)));
  generate(root, answers("off"), { now });
  assert.ok(strong(root).every((f) => !existsSync(f)), "unedited strong files are removed");
  // an edited one stays
  generate(root, answers("on"), { now });
  write(root, ".claude/agents/implementer-strong.md", `${read_(root, ".claude/agents/implementer-strong.md")}\nour note\n`);
  generate(root, answers("off"), { now });
  assert.ok(existsSync(strong(root)[0]), "an edited strong file is kept");
});

test("PAIR-AC-03 task:start warns when a strong agent it names has no file", async () => {
  const { root, config } = await project([{ id: "T-M1-01", extra: ["risk: high"] }], { models: { pairing: "on" } });
  const { ctx, logged } = logCtx(root, config);
  task.startCard(ctx, "T-M1-01");
  assert.ok(logged.some((l) => l.includes("implementer-strong") && l.includes("has no file")), "no agent files in this fixture");
  assert.ok(logged.some((l) => l.includes("spec-reviewer-strong") && l.includes("has no file")));
  const again = await project([{ id: "T-M1-01", extra: ["risk: high"] }], { models: { pairing: "on" } });
  for (const n of ["implementer-strong", "spec-reviewer-strong"]) write(again.root, `.claude/agents/${n}.md`, "x\n");
  const second = logCtx(again.root, again.config);
  task.startCard(second.ctx, "T-M1-01");
  assert.ok(!second.logged.some((l) => l.includes("has no file")));
});

test("PAIR-AC-05 task:lint warns risk-missing on a live card and on a card touching workflow.riskPaths; risk: high silences both", async () => {
  const cards = [
    { id: "T-M1-01", extra: ["live: true"] },
    { id: "T-M1-02", touch: ["src/auth/**"] },
    { id: "T-M1-03", extra: ["live: true", "risk: high"] },
    { id: "T-M1-04", touch: ["src/auth/login.mjs"], extra: ["risk: high"] },
    { id: "T-M1-05", touch: ["lib/**"] },
  ];
  const made = await project(cards, { workflow: { riskPaths: ["src/auth/**"] } });
  const run = () => lint.lintPlan(loadPlan(made.root, made.config), undefined, lint.lintIo(made.root));
  const got = run();
  const of = (id) => got.findings.filter((f) => f.id === id && f.rule === "risk-missing");
  assert.equal(of("T-M1-01").length, 1);
  assert.match(of("T-M1-01")[0].message, /live: true.*add risk: high/);
  assert.equal(of("T-M1-02").length, 1);
  assert.match(of("T-M1-02")[0].message, /touch src\/auth\/\*\* is in workflow\.riskPaths/);
  assert.deepEqual([of("T-M1-03"), of("T-M1-04"), of("T-M1-05")], [[], [], []]);
  assert.ok(of("T-M1-01").every((f) => f.level === "warn"));
  // no riskPaths (the default) → only the live rule
  const plain = await project(cards);
  const rules = lint.lintPlan(loadPlan(plain.root, plain.config), undefined, lint.lintIo(plain.root)).findings.filter((f) => f.rule === "risk-missing").map((f) => f.id);
  assert.deepEqual(rules, ["T-M1-01"]);
  assert.deepEqual(resolveConfig({ version: 1 }).workflow.riskPaths, []);
  assert.ok(validateConfig({ version: 1, workflow: { riskPaths: [""] } }).length, "an empty glob is refused");
});

test("B-182 an unreadable package.json gives one package-unreadable warning and no script-missing error", async () => {
  const made = await planRepo({ config: { stack: { packageManager: "npm" } }, cards: [{ id: "T-M1-01", criteria: ["npm run nothing"] }], files: { "package.json": "{ not json" } });
  const plan = loadPlan(made.root, made.config);
  const io = lint.lintIo(made.root);
  for (const unreadable of [io, { ...io, read: (rel) => (rel === "package.json" ? null : io.read(rel)) }]) {
    const f = lint.lintPlan(plan, ["T-M1-01"], unreadable).findings;
    assert.equal(f.filter((x) => x.rule === "package-unreadable").length, 1);
    assert.equal(f.filter((x) => x.rule === "script-missing").length, 0);
  }
});

test("PAIR-AC-06 the implementer and qa-runner templates and agents carry the behaviour-change stop line; /saf (en, th) carries the fresh-reviewer line", () => {
  const stop = "A behaviour change inside `touch` that the spec and the card do not ask for → stop and report it before you change it";
  for (const f of ["kit/tools-saf/templates/agents/implementer.md", "kit/tools-saf/templates/agents/qa-runner.md", ".claude/agents/implementer.md", ".claude/agents/implementer-medium.md", ".claude/agents/qa-runner.md"]) {
    assert.ok(read(...f.split("/")).includes(stop), f);
  }
  const fresh = { en: "The reviewer is always a new agent that has not seen the builder's session; the builder never reviews its own card", th: "ผู้ตรวจต้องเป็น agent ใหม่เสมอที่ไม่เคยเห็นเซสชันของผู้สร้าง และผู้สร้างไม่ตรวจการ์ดของตัวเอง" };
  for (const lang of ["en", "th"]) assert.ok(read("kit", "tools-saf", "templates", lang, "commands", "saf.md").includes(fresh[lang]), lang);
  assert.ok(read(".claude", "commands", "saf.md").includes(fresh.en), "the installed copy (docLanguage en)");
  const pair = (lang) => read("kit", "tools-saf", "templates", lang, "commands", "saf.md").split("\n").filter((l) => l.includes("pairingOn")).length;
  assert.equal(pair("en"), pair("th"), "en and th have the same structure");
});

test("PAIR-AC-07 task:report shows review rounds by risk for normal and high cards (en and th); a milestone without a high card has no such table", async () => {
  for (const [lang, head] of [["en", "| Risk | Cards | Reviewed | Passed review first time | Review rounds |"], ["th", "| ความเสี่ยง | การ์ด | รีวิวแล้ว | ผ่านรีวิวครั้งแรก | รอบรีวิว |"]]) {
    const { root, config } = await project([{ id: "T-M1-01", extra: ["risk: high"] }, { id: "T-M1-02", touch: ["lib/**"] }, { id: "T-M1-03", touch: ["docs/**"] }], { people: { docLanguage: lang } });
    const ctx = fakeCtx(root, config);
    await passedCard(ctx, "T-M1-01", "src/a.ts");
    rv.recordReview(ctx, "T-M1-01", "fail", { kinds: ["docs"] });
    await task.verifyCard(ctx, "T-M1-01");
    rv.recordReview(ctx, "T-M1-01", "pass");
    await passedCard(ctx, "T-M1-02", "lib/b.ts");
    rv.recordReview(ctx, "T-M1-02", "pass");
    const md = renderReport({ plan: loadPlan(root, config), files: listRepoFiles(root), read: (rel) => readFileSync(join(root, rel), "utf8") }, "M1").split("\n");
    const at = md.indexOf(head);
    assert.ok(at > 0, `${lang}: the table head`);
    assert.deepEqual(md.slice(at + 2, at + 4), ["| normal | 1 | 1 | 1 | 1 |", "| high | 1 | 1 | 0 | 2 |"]);
  }
  const plain = await project([{ id: "T-M1-01" }]);
  const ctx = fakeCtx(plain.root, plain.config);
  await passedCard(ctx, "T-M1-01", "src/a.ts");
  rv.recordReview(ctx, "T-M1-01", "pass");
  const md = renderReport({ plan: loadPlan(plain.root, plain.config), files: listRepoFiles(plain.root), read: (rel) => readFileSync(join(plain.root, rel), "utf8") }, "M1");
  assert.ok(!md.includes("| Risk |"));
});

test("PAIR-AC-02 a new setup that does not answer models.pairing writes on and the strong agents; a re-run keeps what the config says; the interview asks it", () => {
  const answers = { project: { name: "Demo", type: "api" }, stack: { packageManager: "npm", commands: { test: "npm test" } } };
  const root = gitRepo();
  const first = generate(root, answers, { now: new Date("2026-01-02T00:00:00Z") });
  assert.equal(first.config.models.pairing, NEW_SETUP_PAIRING);
  assert.equal(NEW_SETUP_PAIRING, "on");
  assert.equal(JSON.parse(read_(root, "saf.config.json")).models.pairing, "on");
  assert.ok(existsSync(join(root, ".claude/agents/implementer-strong.md")));
  assert.deepEqual(first.config.workflow.riskPaths, [], "riskPaths keeps its default");
  const again = generate(root, { ...answers, models: { pairing: "off" } }, { now: new Date("2026-01-02T00:00:00Z") });
  assert.equal(again.config.models.pairing, "off", "an explicit answer wins");
  const rerun = generate(root, answers, { now: new Date("2026-01-02T00:00:00Z") });
  assert.equal(rerun.config.models.pairing, "off", "a re-run without the answer keeps the config on disk");
  generate(root, { ...answers, models: { pairing: "on" } }, { now: new Date("2026-01-02T00:00:00Z") });
  assert.equal(generate(root, answers, { now: new Date("2026-01-02T00:00:00Z") }).config.models.pairing, "on", "…whichever value it holds");
  const q = QUESTIONS.find((x) => x.id === "pairing");
  assert.ok(q && q.group === 4 && q.kind === "choice" && q.keys[0] === "models.pairing");
  assert.deepEqual(q.options, ["off", "on"]);
  assert.match(read("kit", "claude", "skills", "saf-setup", "questions.md"), /`models\.pairing` \| on · off \| on \|/);
});
