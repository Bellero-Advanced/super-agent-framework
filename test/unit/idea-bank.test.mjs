import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, fakeCtx, gitRepo, lib, planRepo, write } from "../helpers.mjs";

const ideas = await lib("ideas.mjs");
const task = await lib("task.mjs");
const { loadPlan, sessionContext, alwaysAllowed } = await lib("plan.mjs");
const config = await lib("config.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const FILE = ideas.IDEAS_FILE;
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const text = (root, rel = FILE) => readFileSync(join(root, rel), "utf8");
const ADD = ["task", "idea", "add", "--title", "Dark mode", "--problem", "night use hurts eyes", "--who", "night shift devs", "--signal", "three asks a week"];
const repo = (extra = {}, opts = {}) => planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"] }], files: { "src/a.mjs": "a\n", ...extra }, ...opts });
const without = (flag) => {
  const i = ADD.indexOf(flag);
  return [...ADD.slice(0, i), ...ADD.slice(i + 2)];
};

test("IDEA-AC-01 add writes one line I-001 with every criterion; without --signal it is refused naming signal and nothing is written", async () => {
  const { root } = await repo();
  assert.equal(existsSync(join(root, FILE)), false);
  const a = cli(root, ...ADD);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), "I-001");
  assert.match(text(root), /^- I-001 · \d{4}-\d{2}-\d{2} · open · Dark mode · problem: night use hurts eyes · who: night shift devs · signal: three asks a week · source: -$/m);
  assert.deepEqual(ideas.parseIdeas(text(root)).issues, []);
  const before = text(root);
  const b = cli(root, ...without("--signal").map((x) => (x === "Dark mode" ? "Other" : x)));
  assert.equal(b.status, 1);
  assert.match(b.stderr, /--signal is empty/);
  assert.equal(text(root), before);
  const c = cli(root, ...ADD.map((x) => (x === "Dark mode" ? "Third" : x)), "--source", "support ticket 4");
  assert.equal(c.stdout.trim(), "I-002");
  assert.match(text(root), /Third · .* · source: support ticket 4$/m);
});

test("IDEA-AC-01 every refused add exits 1 or 2 and leaves the file unchanged: empty, long, separator, secret, duplicate title, unknown option", async () => {
  const { root } = await repo();
  assert.equal(cli(root, ...ADD).status, 0);
  const before = text(root);
  const fake = `sk-${"a1B2".repeat(10)}`;
  const swap = (flag, v) => ADD.map((x, i) => (ADD[i - 1] === flag ? v : x));
  const cases = [
    [swap("--who", "a · b"), /must not contain/],
    [swap("--problem", "x".repeat(ideas.IDEA_LIMITS.problem + 1)), /at most/],
    [swap("--problem", `key ${fake}`), /looks like a secret/],
    [swap("--title", "dark   MODE"), /I-001 already has this title/],
    [without("--title"), /--title is empty/],
  ];
  for (const [args, re] of cases) {
    const r = cli(root, ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, re);
  }
  assert.equal(cli(root, ...ADD, "--bogus", "x").status, 2);
  assert.equal(cli(root, ...ADD, "stray").status, 2);
  assert.equal(text(root), before);
});

test("IDEA-AC-02 two add processes at once get different ids and both lines are present", async () => {
  const { root } = await repo();
  const run = (title) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [BIN, ...ADD.map((x) => (x === "Dark mode" ? title : x))], { cwd: root });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.on("close", (code) => resolve({ code, id: out.trim() }));
    });
  const [a, b] = await Promise.all([run("First idea"), run("Second idea")]);
  assert.deepEqual([a.code, b.code], [0, 0]);
  assert.notEqual(a.id, b.id);
  const got = ideas.parseIdeas(text(root));
  assert.deepEqual(got.issues, []);
  assert.deepEqual(got.ideas.map((x) => x.title).sort(), ["First idea", "Second idea"]);
  assert.equal(existsSync(join(root, `${FILE}.lock`)), false);
});

test("IDEA-AC-03 reject closes with a reason; the listing shows it under Rejected and the open count is 0; a second close is refused", async () => {
  const { root } = await repo();
  cli(root, ...ADD);
  const noWhy = cli(root, "task", "idea", "reject", "I-001");
  assert.equal(noWhy.status, 1);
  assert.match(noWhy.stderr, /--why is empty/);
  assert.equal(cli(root, "task", "idea", "reject", "I-001", "--why", "no user").status, 0);
  assert.match(text(root), /^- I-001 → rejected · \d{4}-\d{2}-\d{2} · why: no user$/m);
  const list = cli(root, "task", "idea");
  assert.equal(list.status, 0);
  const [open, rejected] = list.stdout.split("Rejected:");
  assert.ok(!open.includes("I-001") && rejected.includes("I-001 · Dark mode · why: no user"), list.stdout);
  assert.match(list.stdout, /open 0 · rejected 1 · promoted 0/);
  const again = cli(root, "task", "idea", "reject", "I-001", "--why", "x");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already rejected/);
  assert.equal(cli(root, "task", "idea", "reject", "I-009", "--why", "x").status, 1);
  const readd = cli(root, ...ADD);
  assert.equal(readd.status, 1, "a rejected idea is never offered again");
  assert.match(readd.stderr, /I-001 already has this title \(rejected\)/);
});

test("IDEA-AC-04 promote writes the closing line and the brief line with the owner's words; without --said it is refused", async () => {
  const { root } = await repo({}, { extra: [{ id: "M2", status: "planned", cards: [] }] });
  cli(root, ...ADD);
  cli(root, ...ADD.map((x) => (x === "Dark mode" ? "Offline mode" : x)));
  const brief = "docs/plan/briefs/M2.md";
  const briefBefore = text(root, brief);
  const noSaid = cli(root, "task", "idea", "promote", "I-002", "M2");
  assert.equal(noSaid.status, 1);
  assert.match(noSaid.stderr, /--said is empty/);
  assert.equal(text(root, brief), briefBefore);
  assert.doesNotMatch(text(root), /→ promoted/);
  const ok = cli(root, "task", "idea", "promote", "I-002", "M2", "--said", "เอาอันนี้");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(text(root), /^- I-002 → promoted · \d{4}-\d{2}-\d{2} · M2 · said: เอาอันนี้$/m);
  assert.match(text(root, brief), /\n## Ideas promoted\n\n- I-002 · \d{4}-\d{2}-\d{2} · Offline mode · said: เอาอันนี้\n$/);
  assert.equal(text(root, brief).startsWith(briefBefore.trimEnd()), true, "the rest of the brief is untouched");
  assert.match(cli(root, "task", "idea").stdout, /open 1 · rejected 0 · promoted 1/);
  assert.deepEqual(loadPlan(root, config.resolveConfig({ version: 1, stack: { packageManager: "none" } })).issues, []);
  const again = cli(root, "task", "idea", "promote", "I-002", "M2", "--said", "again");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already promoted/);
  assert.equal((text(root, brief).match(/I-002/g) ?? []).length, 1, "the brief holds one line");
});

test("IDEA-AC-04 promote refuses a done milestone, an unknown one and a milestone with no brief file; nothing is written and no brief is created", async () => {
  const { root } = await repo({}, { extra: [{ id: "M2", status: "done", cards: [] }, { id: "M3", status: "planned", cards: [] }] });
  write(root, "docs/plan/milestones/M4.md", "---\nid: M4\ntitle: no brief\nstatus: planned\ncards:\n---\n\n# M4\n\n## Goal\n\ntest\n");
  cli(root, ...ADD);
  const before = text(root);
  for (const [m, re] of [["M2", /is done/], ["M9", /not a milestone of the plan/], ["M4", /no brief file.*docs\/plan\/briefs\/_template\.md/]]) {
    const r = cli(root, "task", "idea", "promote", "I-001", m, "--said", "yes");
    assert.equal(r.status, 1, m);
    assert.match(r.stderr, re);
  }
  assert.equal(text(root), before);
  assert.equal(existsSync(join(root, "docs/plan/briefs/M4.md")), false);
  assert.equal(cli(root, "task", "idea", "promote", "I-001", "--said", "yes").status, 2);
});

test("IDEA-AC-04 promote refuses a brief outside docs/plan/briefs (.. or a non-brief file) and writes nothing", async () => {
  const mk = (brief) => `---\nid: M5\ntitle: x\nstatus: planned\nbrief: ${brief}\ncards:\n---\n\n# M5\n\n## Goal\n\ntest\n`;
  const { root } = await repo({ "docs/plan/milestones/M5.md": mk("docs/plan/briefs/../../../outside.md"), "docs/plan/milestones/M6.md": mk("CLAUDE.md"), "CLAUDE.md": "# rules\n" });
  write(root, "docs/plan/milestones/M6.md", mk("CLAUDE.md").replace("id: M5", "id: M6"));
  cli(root, ...ADD);
  const before = text(root);
  for (const m of ["M5", "M6"]) {
    const r = cli(root, "task", "idea", "promote", "I-001", m, "--said", "yes");
    assert.equal(r.status, 1, m);
    assert.match(r.stderr, /is not a file under docs\/plan\/briefs\//);
  }
  assert.equal(text(root), before);
  assert.equal(text(root, "CLAUDE.md"), "# rules\n");
  assert.equal(existsSync(join(root, "..", "outside.md")), false);
});

test("IDEA-AC-04 a half-finished promote re-run with other words is refused and names the words kept; options of another sub-command and repeated options are refused", async () => {
  const { root } = await repo({}, { extra: [{ id: "M2", status: "planned", cards: [] }] });
  cli(root, ...ADD);
  const brief = "docs/plan/briefs/M2.md";
  write(root, brief, `${text(root, brief)}\n## Ideas promoted\n\n- I-001 · 2026-01-01 · Dark mode · said: first words\n`);
  const before = text(root);
  const r = cli(root, "task", "idea", "promote", "I-001", "M2", "--said", "other words");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already has a line for I-001.*said: first words/);
  assert.equal(text(root), before);
  assert.equal(cli(root, "task", "idea", "reject", "I-001", "--why", "x", "--said", "y").status, 2);
  assert.equal(cli(root, "task", "idea", "reject", "I-001", "--why", "x", "--why", "y").status, 2);
  assert.equal(cli(root, ...ADD, "--title", "Again").status, 2);
});

test("IDEA-AC-04 a promote that stopped after the brief write is finished by the same command and the brief keeps one line", async () => {
  const { root } = await repo({}, { extra: [{ id: "M2", status: "planned", cards: [] }] });
  cli(root, ...ADD);
  const brief = "docs/plan/briefs/M2.md";
  write(root, brief, `${text(root, brief)}\n## Ideas promoted\n\n- I-001 · 2026-01-01 · Dark mode · said: yes\n`);
  assert.equal(cli(root, "task", "idea", "promote", "I-001", "M2", "--said", "yes").status, 0);
  assert.equal((text(root, brief).match(/I-001/g) ?? []).length, 1);
  assert.deepEqual(ideas.parseIdeas(text(root)).ideas.map((x) => x.status), ["promoted"]);
});

test("IDEA-AC-04 addToBrief puts the line at the end of an existing section, keeps CRLF, and adds a line once", () => {
  const src = "# b\r\n\r\n## Ideas promoted\r\n\r\n- I-001 · d · t · said: a\r\n\r\n## Out of scope\r\n\r\n- x\r\n";
  const out = ideas.addToBrief(src, "Ideas promoted", "I-002", "- I-002 · d · u · said: b");
  assert.equal(out, "# b\r\n\r\n## Ideas promoted\r\n\r\n- I-001 · d · t · said: a\r\n- I-002 · d · u · said: b\r\n\r\n## Out of scope\r\n\r\n- x\r\n");
  assert.equal(ideas.addToBrief(out, "Ideas promoted", "I-002", "- I-002 · again"), out);
});

test("IDEA-AC-04 in a lane worktree add, reject and promote are refused naming the main-folder command; the listing works", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }], files: { "src/a.mjs": "a\n" } });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  for (const args of [ADD.slice(2), ["reject", "I-001", "--why", "x"], ["promote", "I-001", "M1", "--said", "x"]]) {
    const r = cli(lane, "task", "idea", ...args);
    assert.equal(r.status, 1, args[0]);
    assert.match(r.stderr, /worktree of lane 1, card T-M1-01/);
    assert.match(r.stderr, /only the owner promotes/);
  }
  assert.equal(existsSync(join(lane, FILE)), false);
  assert.equal(existsSync(join(made.root, FILE)), false);
  assert.equal(cli(lane, "task", "idea").status, 0);
});

test("IDEA-AC-05 a broken line, a decreasing id and a double close are plan issues naming the line numbers; task:state --check exits 1", async () => {
  const head = `# Ideas\n\n${ideas.IDEAS_MARKER}\n`;
  const row = (n, t = `t${n}`) => `- I-00${n} · 2026-01-01 · open · ${t} · problem: p · who: w · signal: s · source: -\n`;
  const body = `${row(2)}this is not an idea\n${row(1)}- I-002 → rejected · 2026-01-02 · why: a\n- I-002 → rejected · 2026-01-03 · why: b\n- I-002 → promoted · 2026-01-03 · M1\n`;
  const { root, config: cfg } = await repo({ [FILE]: head + body });
  const issues = loadPlan(root, cfg).issues.filter((i) => i.startsWith(`${FILE}:`));
  assert.equal(issues.length, 4, issues.join("\n"));
  assert.match(issues[0], /ideas\.md:5: not an idea or a closing line/);
  assert.match(issues[1], /ideas\.md:6: id I-001 does not increase/);
  assert.match(issues[2], /ideas\.md:8: I-002 is already rejected/);
  assert.match(issues[3], /ideas\.md:9: I-002 is already rejected/);
  const r = cli(root, "task", "state", "--check");
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /ideas\.md:5/);
  const { root: r2 } = await repo({ [FILE]: `${head}${row(1)}- I-001 → promoted · 2026-01-02 · M1 · said: go\n` });
  const issue = loadPlan(r2, config.resolveConfig({ version: 1, stack: { packageManager: "none" } })).issues.filter((i) => i.startsWith(`${FILE}:`));
  assert.equal(issue.length, 1, "a promotion whose brief has no line is named");
  assert.match(issue[0], /ideas\.md:5: I-001 is promoted to M1, but docs\/plan\/briefs\/M1\.md has no line for I-001/);
});

test("IDEA rule 8 the session summary shows Ideas: <n> open only while one is open", async () => {
  const { root, config: cfg } = await repo();
  assert.doesNotMatch(sessionContext(loadPlan(root, cfg)), /^Ideas:/m);
  cli(root, ...ADD);
  assert.match(sessionContext(loadPlan(root, cfg)), /^Ideas: 1 open — node tools\/saf\/bin\/saf\.mjs task idea$/m);
  cli(root, "task", "idea", "reject", "I-001", "--why", "no");
  assert.doesNotMatch(sessionContext(loadPlan(root, cfg)), /^Ideas:/m);
});

test("IDEA-AC-06 the ideas file and its lock are always allowed: a card whose touch does not name it passes verify with the file changed", async () => {
  const { root, config: cfg } = await repo();
  const ctx = fakeCtx(root, cfg);
  task.startCard(ctx, "T-M1-01");
  cli(root, ...ADD);
  write(root, "src/a.mjs", "export const a = 1;\n");
  const ok = await task.verifyCard(ctx, "T-M1-01");
  assert.equal(ok.status, "done");
  assert.deepEqual(ok.verified.files.outside, []);
  assert.deepEqual(alwaysAllowed(cfg).filter((p) => p.includes("ideas")), [FILE, `${FILE}.lock`]);
  const { GITIGNORE_LINES } = await lib("generate.mjs");
  assert.ok(GITIGNORE_LINES.includes(`${FILE}.lock`));
});

test("IDEA-AC-07 the /saf and designer templates (en, th) route an idea to task:idea add and forbid cards from ideas that are not promoted; the Commands block and scripts name task:idea", async () => {
  const { generate, engineScripts } = await lib("generate.mjs");
  for (const lang of ["en", "th"]) {
    const root = gitRepo();
    generate(root, { people: { docLanguage: lang }, stack: { packageManager: "npm", commands: { test: "npm test" } } }, { now: new Date("2026-01-02T00:00:00Z") });
    const saf = text(root, ".claude/commands/saf.md");
    assert.match(saf, /`npm run task:idea -- add --title /, lang);
    assert.match(saf, /task:idea promote <I-id> <M> --said/, lang);
    assert.match(saf, lang === "en" ? /never a card/ : /ไม่ใช่การ์ด/, lang);
    assert.match(text(root, "CLAUDE.md"), /^npm run task:idea +#/m, lang);
    assert.match(text(root, ".claude/agents/designer.md"), /never write a card from an idea that is not promoted/, lang);
    assert.match(text(root, ".claude/agents/designer.md"), /npm run task:idea\b/, lang);
  }
  assert.equal(config.ENGINE_SCRIPTS["task:idea"], "task idea");
  assert.equal(engineScripts(config.resolveConfig({ version: 1 }))["task:idea"], "node tools/saf/bin/saf.mjs task idea");
});
