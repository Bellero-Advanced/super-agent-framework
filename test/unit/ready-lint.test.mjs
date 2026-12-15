import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, gitRepo, lib, planRepo, write } from "../helpers.mjs";

/** Definition of ready as lint rules (docs/specs/sdlc-artifacts.md rules 9-16). */
const plan = await lib("plan.mjs");
const lint = await lib("lint.mjs");
const parallel = await lib("parallel.mjs");
after(cleanup);

const A = "T-M1-01";
const B = "T-M1-02";

/** A card file: extra frontmatter lines in `front`, a body after the title, one "Done when" command. */
const cardText = (id, { touch = ["docs/x.md"], front = "", body = "", done = "true" } = {}) =>
  `---\nid: ${id}\nmilestone: M1\ntitle: card ${id}\nsize: M\nrole: implementer\n${front}touch:\n${touch.map((t) => `  - ${t}`).join("\n")}\n---\n\n# ${id}\n\n${body}## Done when\n\n- \`${done}\`\n`;

const load = (p) => plan.loadPlan(p.root, p.config);
const findings = (p, id) => lint.lintPlan(load(p), [id], lint.lintIo(p.root)).findings.filter((f) => f.id === id);
const rule = (p, id, name) => findings(p, id).filter((f) => f.rule === name);
const done = (p, id) => write(p.root, `docs/plan/evidence/${id}.json`, { id, milestone: "M1", status: "done", attempts: 1, verified: { at: "2026-01-01T00:00:00.000Z", pass: true } });
const pick = (p, id) =>
  write(p.root, `docs/plan/evidence/approvals/${id}.json`, { target: id, records: [{ n: 1, at: "2026-01-01T00:00:00.000Z", kind: "files", said: "option B", pick: "B", files: {}, head: "abc" }] });

async function project({ config = {}, cards = {}, files = {} } = {}) {
  const p = await planRepo({ config, cards: [{ id: A }, { id: B }], files });
  for (const [id, text] of Object.entries(cards)) write(p.root, `docs/plan/tasks/M1/${id}.md`, text);
  return p;
}

const TASTE = { front: "taste: true\n", body: "## Options\n\n- A: calm\n- B: dense\n\n" };

test("SDLC-AC-05 ready-pick: a card that depends on a taste card without a pick is an error, with the pick none", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  const hits = rule(p, B, "ready-pick");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, B)));
  assert.equal(hits[0].level, "error");
  assert.ok(hits[0].message.includes(A) && hits[0].message.includes("--pick"), hits[0].message);
  assert.deepEqual(rule(p, A, "ready-pick"), [], "the taste card itself depends on nothing");
  pick(p, A);
  assert.deepEqual(rule(p, B, "ready-pick"), []);
  // a taste card that is not done but has a pick satisfies the rule (the pick is what matters)
  write(p.root, `docs/plan/evidence/${A}.json`, { id: A, milestone: "M1", status: "in_progress", attempts: 0 });
  assert.deepEqual(rule(p, B, "ready-pick"), []);
});

test("SDLC-AC-05 ready-pick: an approval without a pick, or a budget answer, is not the owner's pick", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  write(p.root, `docs/plan/evidence/approvals/${A}.json`, { target: A, records: [{ n: 1, at: "2026-01-01T00:00:00.000Z", kind: "files", said: "looks fine", files: {}, head: "abc" }] });
  assert.equal(rule(p, B, "ready-pick").length, 1);
  assert.equal(plan.tastePicked(load(p), A), false);
});

test("SDLC-AC-06 ready-question: an unchecked item under ## Owner questions is an error, a ticked one is not", async () => {
  const p = await project({ cards: { [A]: cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n- [x] which font?\n\n" }) } });
  const hits = rule(p, A, "ready-question");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "error");
  assert.ok(hits[0].message.includes("1 unanswered"), hits[0].message);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n- [x] which colour?\n\n" }));
  assert.deepEqual(rule(p, A, "ready-question"), []);
  // the Thai heading counts, and an unchecked box inside a code fence does not
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## คำถามถึงเจ้าของงาน\n\n- [ ] สีอะไร\n\n" }));
  assert.equal(rule(p, A, "ready-question").length, 1);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n```\n- [ ] not a question\n```\n\n" }));
  assert.deepEqual(rule(p, A, "ready-question"), []);
});

test("SDLC-AC-06 task:next --parallel: a card with an owner error is left out and named, then listed once answered", async () => {
  const p = await project({ cards: { [A]: cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n\n" }), [B]: cardText(B, { touch: ["docs/y.md"], front: `depends:\n  - ${A}\n` }) } });
  const m = () => load(p).milestones[0];
  const first = parallel.pickParallel(load(p), m());
  assert.deepEqual(first.parallel.code.concat(first.parallel.main), []);
  assert.deepEqual(first.skipped.find((s) => s.id === A), { id: A, reason: "waits for the owner: ready-question" });
  assert.deepEqual(plan.nextCards(load(p), m()), []);
  assert.ok(plan.nextLine(load(p), m()).includes(`${A} waits for the owner: ready-question`), plan.nextLine(load(p), m()));
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n- [x] which colour?\n\n" }));
  commitAll(p.root, "answered");
  const second = parallel.pickParallel(load(p), m());
  assert.ok(second.parallel.code.concat(second.parallel.main).includes(A), JSON.stringify(second));
  assert.deepEqual(plan.nextCards(load(p), m()), [A]);
});

test("SDLC-AC-05 task:next: a card behind a taste card without a pick waits for the owner, with the pick it starts", async () => {
  const p = await project({ cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { touch: ["docs/y.md"], front: `depends:\n  - ${A}\n` }) } });
  done(p, A);
  const m = () => load(p).milestones[0];
  assert.deepEqual(plan.nextCards(load(p), m()), []);
  assert.equal(parallel.pickParallel(load(p), m()).skipped.find((s) => s.id === B)?.reason, "waits for the owner: ready-pick");
  pick(p, A);
  assert.deepEqual(plan.nextCards(load(p), m()), [B]);
});

const UI = { project: { type: "web-app" } };

test("SDLC-AC-07 dev-server: a UI card without dev_server: is warned about, with required or none it is not, and an unknown value is a plan issue", async () => {
  const p = await project({ config: UI, cards: { [A]: cardText(A, { touch: ["web/app.css"] }) } });
  const hits = rule(p, A, "dev-server");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "warn");
  assert.ok(hits[0].message.includes("dev_server: required"), hits[0].message);
  for (const value of ["required", "allowed", "none"]) {
    write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { touch: ["web/app.css"], front: `dev_server: ${value}\n` }));
    assert.deepEqual(rule(p, A, "dev-server"), [], value);
    assert.deepEqual(load(p).issues, [], value);
    assert.equal(load(p).cards.get(A).devServer, value);
  }
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { touch: ["web/app.css"], front: "dev_server: maybe\n" }));
  const issues = load(p).issues.filter((i) => i.includes("dev_server"));
  assert.equal(issues.length, 1, load(p).issues.join("\n"));
  assert.ok(issues[0].includes("maybe") && issues[0].includes("required, allowed, none"), issues[0]);
});

test("SDLC-AC-07 dev-server: a taste card is a UI card, a card that touches no UI file or a project without the UI rule is not", async () => {
  const p = await project({ config: { project: { type: "api" } }, cards: { [A]: cardText(A, TASTE), [B]: cardText(B, { touch: ["web/app.css"] }) } });
  assert.equal(rule(p, A, "dev-server").length, 1, "a taste card without dev_server: is warned about in any project");
  assert.deepEqual(rule(p, B, "dev-server"), [], "the project has no UI rule: its web/ files are not UI files");
  const ui = await project({ config: UI, cards: { [A]: cardText(A, { touch: ["docs/x.md", "src/server/a.js"] }) } });
  assert.deepEqual(rule(ui, A, "dev-server"), []);
  // rule 12 says overlaps: a glob entry that reaches into the UI paths counts, as rule 14 reads a touch
  for (const touch of ["src/components/*.tsx", "web/**", "pages/index.tsx"]) {
    write(ui.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { touch: [touch] }));
    assert.equal(rule(ui, A, "dev-server").length, 1, touch);
  }
});

test("SDLC-AC-07 dev-server: the rule can be silenced on a Done when line with a reason, and setup writes the same UI_PATHS into the UI rule", async () => {
  const mark = "— lint ok: dev-server: static page, no server needed";
  const p = await project({ config: UI, cards: { [A]: cardText(A, { touch: ["web/app.css"] }).replace("- `true`", `- \`true\` ${mark}`) } });
  assert.deepEqual(rule(p, A, "dev-server"), []);
  assert.deepEqual(rule(p, A, "lint-mark"), []);
  const config = await lib("config.mjs");
  const { generate } = await lib("generate.mjs");
  const root = gitRepo();
  generate(root, { stack: { packageManager: "none" }, project: { type: "web-app" } }, { now: new Date("2026-01-02T00:00:00Z") });
  const rulesText = readFileSync(join(root, ".claude/rules/ui.md"), "utf8");
  for (const glob of config.UI_PATHS) assert.ok(rulesText.includes(glob), `${glob} in the UI rule`);
});

const REQUIRES = [
  { touch: "web/**", command: "npm run lint", level: "error", why: "web code is linted" },
  { touch: "test/**", file: "test/runner.mjs", level: "warn", why: "register new tests" },
];

test("SDLC-AC-08 path-requires: a missing command is an error and a missing file a warning, each with its why, and the command and the file in the card clear both", async () => {
  const p = await project({ config: { workflow: { lintRequires: REQUIRES } }, cards: { [A]: cardText(A, { touch: ["web/a.ts", "test/b.test.mjs"] }) } });
  const hits = rule(p, A, "path-requires");
  assert.deepEqual(hits.map((h) => h.level), ["error", "warn"], JSON.stringify(hits));
  assert.ok(hits[0].message.includes("web code is linted") && hits[0].message.includes("npm run lint"), hits[0].message);
  assert.ok(hits[1].message.includes("register new tests") && hits[1].message.includes("test/runner.mjs"), hits[1].message);
  const fixed = cardText(A, { touch: ["web/a.ts", "test/b.test.mjs", "test/runner.mjs"], done: "npm run lint && node --test test/b.test.mjs" });
  write(p.root, `docs/plan/tasks/M1/${A}.md`, fixed);
  assert.deepEqual(rule(p, A, "path-requires"), []);
  // a card whose touch overlaps neither glob is left alone, and so is a project without the setting
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { touch: ["docs/x.md"] }));
  assert.deepEqual(rule(p, A, "path-requires"), []);
  const none = await project({ cards: { [A]: cardText(A, { touch: ["web/a.ts"] }) } });
  assert.deepEqual(rule(none, A, "path-requires"), []);
  // a command-only demand: the error refuses task:start through the lint's error count
  const only = await project({ config: { workflow: { lintRequires: [REQUIRES[0]] } }, cards: { [A]: cardText(A, { touch: ["web/a.ts"] }) } });
  assert.equal(lint.lintPlan(load(only), [A], lint.lintIo(only.root)).errors >= 1, true);
});

test("SDLC-AC-08 path-requires: a Done when mark with a reason silences it, one without a reason does not", async () => {
  const front = { config: { workflow: { lintRequires: [REQUIRES[0]] } } };
  const marked = (mark) => cardText(A, { touch: ["web/a.ts"] }).replace("- `true`", `- \`true\` ${mark}`);
  const p = await project({ ...front, cards: { [A]: marked("— lint ok: path-requires: generated files, linted upstream") } });
  assert.deepEqual(rule(p, A, "path-requires"), []);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, marked("— lint ok: path-requires"));
  assert.equal(rule(p, A, "path-requires").length, 1);
  assert.equal(rule(p, A, "lint-mark").length, 1);
});

test("SDLC-AC-09 workflow.lintRequires: an entry with neither command nor file is refused naming the entry, a complete one and the default are accepted", async () => {
  const { validateConfig, resolveConfig } = await lib("config.mjs");
  const errors = validateConfig({ workflow: { lintRequires: [{ touch: "web/**", level: "error", why: "x" }] } });
  assert.equal(errors.length, 1, errors.join("\n"));
  assert.ok(errors[0].includes("lintRequires[0]") && errors[0].includes("web/**") && errors[0].includes("command or a file"), errors[0]);
  assert.deepEqual(validateConfig({ workflow: { lintRequires: REQUIRES } }), []);
  assert.deepEqual(resolveConfig({ version: 1 }).workflow.lintRequires, []);
  assert.ok(validateConfig({ workflow: { lintRequires: [{ touch: "a", command: "b", level: "fatal", why: "x" }] } }).some((e) => e.includes("lintRequires[0].level")));
  assert.ok(validateConfig({ workflow: { lintRequires: [{ command: "b", level: "warn", why: "x" }] } }).some((e) => e.includes('missing required "touch"')));
});

test("SDLC-AC-16 the plan README names the ready checks in every language and in this repository", () => {
  const files = [
    join(REPO, "kit", "tools-saf", "templates", "en", "docs", "plan", "README.md"),
    join(REPO, "kit", "tools-saf", "templates", "th", "docs", "plan", "README.md"),
    join(REPO, "docs", "plan", "README.md"),
  ];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const name of ["ready-pick", "ready-question", "ready-scenarios", "dev-server", "path-requires"]) assert.ok(text.includes(`\`${name}\``), `${f} names ${name}`);
    assert.ok(lint.LINT_RULES["path-requires"] && Object.keys(lint.LINT_RULES).includes("dev-server"));
  }
});

// ── the review-backlog rows folded into this card (B-101 … B-105, B-107) ──

const PNPM = { stack: { packageManager: "pnpm" } };
const pkg = (scripts) => JSON.stringify({ name: "x", scripts });

test("B-101 the script check stops at a cd, as the file checks do", async () => {
  const p = await project({ config: PNPM, files: { "package.json": pkg({ test: "x" }) }, cards: { [A]: cardText(A, { done: "cd sub && pnpm run nosuch" }) } });
  assert.deepEqual(rule(p, A, "script-missing"), []);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { done: "pnpm run nosuch" }));
  assert.equal(rule(p, A, "script-missing").length, 1);
});

test("B-102 pnpm start, pnpm build and yarn dev are scripts, not package-manager commands", async () => {
  const p = await project({ config: PNPM, files: { "package.json": pkg({ test: "x" }) }, cards: { [A]: cardText(A, { done: "pnpm build" }) } });
  assert.equal(rule(p, A, "script-missing").length, 1, JSON.stringify(findings(p, A)));
  for (const word of ["start", "dev"]) {
    write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { done: `pnpm ${word}` }));
    assert.equal(rule(p, A, "script-missing").length, 1, word);
  }
  write(p.root, "package.json", pkg({ build: "x", start: "y", dev: "z" }));
  for (const word of ["build", "start", "dev"]) {
    write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { done: `pnpm ${word}` }));
    assert.deepEqual(rule(p, A, "script-missing"), [], word);
  }
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { done: "pnpm install" }));
  assert.deepEqual(rule(p, A, "script-missing"), [], "install is the manager's own command");
  // yarn reads them the same way
  const y = await project({ config: { stack: { packageManager: "yarn" } }, files: { "package.json": pkg({ test: "x" }) }, cards: { [A]: cardText(A, { done: "yarn dev" }) } });
  assert.equal(rule(y, A, "script-missing").length, 1, "yarn dev");
  write(y.root, "package.json", pkg({ dev: "z" }));
  assert.deepEqual(rule(y, A, "script-missing"), [], "yarn dev with the script");
  write(y.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { done: "yarn install" }));
  assert.deepEqual(rule(y, A, "script-missing"), []);
});

test("B-103 an unreadable package.json is reported instead of skipping the script rules in silence", async () => {
  const p = await project({ config: PNPM, files: { "package.json": "{ not json" }, cards: { [A]: cardText(A, { done: "pnpm run nosuch" }) } });
  const hits = rule(p, A, "package-unreadable");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "warn");
  write(p.root, "package.json", pkg({ nosuch: "x" }));
  assert.deepEqual(rule(p, A, "package-unreadable"), []);
});

test("B-104 touch-tests lists test files only, and leaves out a test that only mentions a very common name", async () => {
  const p = await project({
    cards: { [A]: cardText(A, { touch: ["lib/thing.mjs", "package.json", "CLAUDE.md"] }) },
    files: {
      "lib/thing.mjs": "//\n",
      "package.json": "{}\n",
      "CLAUDE.md": "x\n",
      "test/thing.test.mjs": 'import "../lib/thing.mjs";\n',
      "test/helpers.mjs": 'import "../lib/thing.mjs";\n',
      "test/pkg.test.mjs": 'readFileSync("package.json"); readFileSync("CLAUDE.md");\n',
    },
  });
  const hits = rule(p, A, "touch-tests");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.ok(hits[0].message.includes("test/thing.test.mjs"), hits[0].message);
  assert.ok(!hits[0].message.includes("helpers") && !hits[0].message.includes("pkg.test"), hits[0].message);
  // a project that names its own test glob still gets the files that glob holds
  const own = await project({ config: { stack: { packageManager: "none", commands: { testFiles: "spec/**" } } }, cards: { [A]: cardText(A, { touch: ["lib/thing.mjs"] }) }, files: { "lib/thing.mjs": "//\n", "spec/a.mjs": 'import "../lib/thing.mjs";\n' } });
  assert.ok(rule(own, A, "touch-tests")[0]?.message.includes("spec/a.mjs"), JSON.stringify(findings(own, A)));
});

test("B-105 backlog-open finds a row id as a whole word: B-100 is not named by B-1000", async () => {
  const row = (id) => `- ${id} · 2026-01-01 · T-M1-09 · lib/a.mjs · - · stale comment\n`;
  const backlog = `# Review backlog\n\n<!-- rows: append only -->\n${row("B-100")}`;
  const p = await project({ cards: { [A]: cardText(A, { touch: ["lib/a.mjs"] }).replace("- `true`", "- `true` — covers B-1000 and B-1001") } , files: { "lib/a.mjs": "a\n", "docs/plan/review-backlog.md": backlog } });
  assert.equal(rule(p, A, "backlog-open").length, 1, JSON.stringify(findings(p, A)));
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { touch: ["lib/a.mjs"] }).replace("- `true`", "- `true` — covers B-100."));
  assert.deepEqual(rule(p, A, "backlog-open"), []);
});

test("B-107 the lint section of docs/card-lifecycle.md says what no id lints and what an approved-file warning means", () => {
  const text = readFileSync(join(REPO, "docs", "card-lifecycle.md"), "utf8").replace(/\s+/g, " ");
  assert.match(text, /With no id it lints every card without evidence in every active milestone and in every planned milestone/);
  assert.match(text, /`approved-file` \(a file in `touch` has a current owner approval/);
});

test("SDLC-AC-06 plain task:next (text and --json) leaves out a card that waits for the owner and names why", async () => {
  const p = await project({ cards: { [A]: cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n\n" }), [B]: cardText(B, { touch: ["docs/y.md"] }) } });
  const next = (...args) => spawnSync(process.execPath, [join(REPO, "kit", "tools-saf", "bin", "saf.mjs"), "task", "next", ...args], { cwd: p.root, encoding: "utf8" });
  const text = next();
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /1 card\(s\) can start:/);
  assert.ok(text.stdout.includes(`${B} card ${B}`) && text.stdout.includes(`${A} — waits for the owner: ready-question`), text.stdout);
  assert.ok(!text.stdout.includes(`  ${A} card`), text.stdout);
  const json = JSON.parse(next("--json").stdout);
  assert.deepEqual(json.startable, [B]);
  assert.deepEqual(json.waiting, [{ id: A, reason: "waits for the owner: ready-question" }]);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { body: "## Owner questions\n\n- [x] which colour?\n\n" }));
  commitAll(p.root, "answered");
  const after = JSON.parse(next("--json").stdout);
  assert.deepEqual(after.startable, [A, B]);
  assert.equal(after.waiting, undefined);
});

test("SDLC-AC-08 a mark naming ready-pick or ready-question is a lint-mark error, one naming package-unreadable silences it", async () => {
  const marked = (rule) => cardText(A, { body: "## Owner questions\n\n- [ ] which colour?\n\n" }).replace("- `true`", `- \`true\` — lint ok: ${rule}: the owner is busy`);
  const p = await project({ cards: { [A]: marked("ready-question") } });
  const hits = rule(p, A, "lint-mark");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "error");
  assert.ok(hits[0].message.includes("cannot silence ready-question") && hits[0].message.includes("only the owner's answer clears it"), hits[0].message);
  assert.equal(rule(p, A, "ready-question").length, 1, "the owner question still stands");
  write(p.root, `docs/plan/tasks/M1/${A}.md`, marked("ready-pick"));
  assert.ok(rule(p, A, "lint-mark")[0].message.includes("cannot silence ready-pick"));
  const bad = await project({ config: PNPM, files: { "package.json": "{ not json" }, cards: { [A]: cardText(A) } });
  assert.equal(rule(bad, A, "package-unreadable").length, 1);
  write(bad.root, `docs/plan/tasks/M1/${A}.md`, cardText(A).replace("- `true`", "- `true` — lint ok: package-unreadable: generated file, fixed upstream"));
  assert.deepEqual(rule(bad, A, "package-unreadable"), []);
  assert.deepEqual(rule(bad, A, "lint-mark"), []);
});

test("SDLC-AC-05 ready-scenarios: a spec with acceptance rows and a card without scenarios: is warned about, scenarios:, an empty table or no spec is not", async () => {
  const spec = (rows) => `# Spec\n\n## Acceptance scenarios\n\n| id | given | when | then | test layer |\n|---|---|---|---|---|\n${rows}`;
  const row = "| FEAT-AC-01 | a | b | c | unit |\n";
  const p = await project({ files: { "docs/specs/x.md": spec(row) }, cards: { [A]: cardText(A, { front: "spec:\n  - docs/specs/x.md\n" }) } });
  const hits = rule(p, A, "ready-scenarios");
  assert.equal(hits.length, 1, JSON.stringify(findings(p, A)));
  assert.equal(hits[0].level, "warn");
  assert.ok(hits[0].message.includes("docs/specs/x.md") && hits[0].message.includes("1 acceptance scenario"), hits[0].message);
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { front: "spec:\n  - docs/specs/x.md\nscenarios:\n  - FEAT-AC-01\n" }));
  assert.deepEqual(rule(p, A, "ready-scenarios"), []);
  write(p.root, "docs/specs/x.md", spec(""));
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A, { front: "spec:\n  - docs/specs/x.md\n" }));
  assert.deepEqual(rule(p, A, "ready-scenarios"), [], "a spec with no rows lists nothing to name");
  write(p.root, `docs/plan/tasks/M1/${A}.md`, cardText(A));
  assert.deepEqual(rule(p, A, "ready-scenarios"), [], "no spec");
});
