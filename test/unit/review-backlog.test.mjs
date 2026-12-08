import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

const bl = await lib("backlog.mjs");
const task = await lib("task.mjs");
const { loadPlan, sessionContext } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const FILE = bl.BACKLOG_FILE;
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const text = (root) => readFileSync(join(root, FILE), "utf8");
const FILES = { "src/a.mjs": "a\n", "src/b.mjs": "b\n", "docs/x.md": "x\n" };
const HEAD = `# Review backlog\n\nfree text\n\n${bl.BACKLOG_MARKER}\n`;
const row = (n, file, lint = "-", note = `note ${n}`) => `- B-${String(n).padStart(3, "0")} · 2026-01-01 · T-M1-01 · ${file} · ${lint} · ${note}\n`;
const repo = (extra = {}) => planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"], dontTouch: ["src/b.mjs"] }], files: { ...FILES, ...extra } });

test("BLOG-AC-01 add creates the file with header and marker, rows keep the rule-2 format, close appends a line, the listing shows the open row", async () => {
  const { root } = await repo();
  assert.equal(existsSync(join(root, FILE)), false);
  const a = cli(root, "task", "backlog", "add", "--card", "T-M1-01", "--file", "src/a.mjs", "--lintable", "comment", "stale");
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), "B-001");
  const b = cli(root, "task", "backlog", "add", "--card", "T-M1-01", "--file", "docs/x.md", "weak wording");
  assert.equal(b.stdout.trim(), "B-002");
  const t = text(root);
  assert.match(t, /^# Review backlog\n/);
  assert.ok(t.includes(`\n${bl.BACKLOG_MARKER}\n`));
  assert.match(t, /^- B-001 · \d{4}-\d{2}-\d{2} · T-M1-01 · src\/a\.mjs · lintable · comment stale$/m);
  assert.match(t, /^- B-002 · \d{4}-\d{2}-\d{2} · T-M1-01 · docs\/x\.md · - · weak wording$/m);
  assert.equal(cli(root, "task", "backlog", "close", "B-001", "folded", "T-M1-01").status, 0);
  assert.match(text(root), /^- B-001 → folded · \d{4}-\d{2}-\d{2} · T-M1-01$/m);
  const list = cli(root, "task", "backlog");
  assert.equal(list.status, 0);
  assert.ok(list.stdout.includes("B-002") && !list.stdout.includes("B-001"), list.stdout);
  assert.match(list.stdout, /open 1 · folded 1 · dropped 0/);
  assert.deepEqual(bl.parseBacklog(text(root)).issues, []);
});

test("BLOG-AC-02 every refused add or close exits 1, names the cause and leaves the file unchanged", async () => {
  const { root } = await repo({ [FILE]: `${HEAD}${row(1, "src/a.mjs")}` });
  const before = text(root);
  const fake = `sk-${"a1B2".repeat(10)}`;
  const run = (...a) => cli(root, "task", "backlog", ...a);
  const cases = [
    [["add", "--card", "T-M9-99", "--file", "src/a.mjs", "n"], /not a card of the plan/],
    [["add", "--card", "T-M1-01", "--file", "../x", "n"], /inside the project/],
    [["add", "--card", "T-M1-01", "--file", "/etc/passwd", "n"], /inside the project/],
    [["add", "--card", "T-M1-01", "--file", "src/missing.mjs", "n"], /does not exist/],
    [["add", "--card", "T-M1-01", "--file", "src/a.mjs"], /note is empty/],
    [["add", "--card", "T-M1-01", "--file", "src/a.mjs", "a · b"], /must not contain/],
    [["add", "--card", "T-M1-01", "--file", "src/a.mjs", `key ${fake}`], /secret/],
    [["close", "B-009", "folded", "T-M1-01"], /no row B-009/],
    [["close", "B-001", "folded", "T-M9-99"], /not one/],
  ];
  for (const [args, re] of cases) {
    const r = run(...args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, re, args.join(" "));
    assert.equal(text(root), before, `unchanged after ${args.join(" ")}`);
    assert.ok(!r.stderr.includes(fake), "the secret value is never printed");
  }
  assert.equal(run("close", "B-001", "dropped", "not needed").status, 0);
  const closed = text(root);
  const twice = run("close", "B-001", "dropped", "again");
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /already dropped/);
  assert.equal(text(root), closed);
});

test("BLOG-AC-03 a malformed line and a decreasing id are plan issues naming the line numbers; task:state --check exits 1", async () => {
  const { root, config } = await repo({ [FILE]: `${HEAD}${row(2, "src/a.mjs")}this is not a row\n${row(1, "src/a.mjs")}` });
  const issues = loadPlan(root, config).issues.filter((i) => i.startsWith(`${FILE}:`));
  assert.equal(issues.length, 2, issues.join("\n"));
  assert.match(issues[0], /review-backlog\.md:7: not a row/);
  assert.match(issues[1], /review-backlog\.md:8: id B-001 does not increase/);
  const r = cli(root, "task", "state", "--check");
  assert.equal(r.status, 1);
  assert.match(r.stderr + r.stdout, /review-backlog\.md:7/);
  assert.match(r.stderr + r.stdout, /review-backlog\.md:8/);
});

test("BLOG-AC-04 task:start prints the open rows of files the card may touch (touch minus dont_touch) with the close command, and the card starts", async () => {
  const log = `${HEAD}${row(1, "src/a.mjs")}${row(2, "src/b.mjs")}${row(3, "docs/x.md")}${row(4, "src/a.mjs", "-", "closed one")}- B-004 → dropped · 2026-01-02 · gone\n`;
  const { root, config } = await repo({ [FILE]: log });
  commitAll(root, "backlog");
  const r = cli(root, "task", "start", "T-M1-01");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /backlog: fold these rows — B-001 src\/a\.mjs: note 1\b/);
  assert.ok(!r.stdout.includes("B-002") && !r.stdout.includes("B-003") && !r.stdout.includes("B-004"), r.stdout);
  assert.match(r.stdout, /task backlog close <B-id> folded T-M1-01/);
  assert.equal(loadPlan(root, config).evidence.get("T-M1-01")?.status, "in_progress");
  assert.deepEqual(bl.rowsForCard({ touch: ["src/**"], dontTouch: ["src/b.mjs"] }, bl.parseBacklog(log).rows).map((x) => x.id), ["B-001"]);
});

test("BLOG-AC-05 the summary shows the open count and the report lists the open rows, the cleanup line and the lintable rows apart", async () => {
  const log = `${HEAD}${row(1, "src/a.mjs", "lintable", "stale comment")}${row(2, "docs/x.md")}${row(3, "src/a.mjs")}- B-003 → folded · 2026-01-02 · T-M1-01\n`;
  const { root, config } = await repo({ [FILE]: log });
  const plan = loadPlan(root, config);
  assert.match(sessionContext(plan), /^Backlog: 2 open rows — node tools\/saf\/bin\/saf\.mjs task backlog$/m);
  const md = renderReport({ plan, files: [], read: () => "" }, "M1");
  const section = md.slice(md.indexOf("## Review backlog"), md.indexOf("## Scenario"));
  assert.match(section, /\| B-001 \| T-M1-01 \| src\/a\.mjs \| lintable \| stale comment \|/);
  assert.match(section, /\| B-002 \| T-M1-01 \| docs\/x\.md \| - \| note 2 \|/);
  assert.ok(!section.includes("B-003"));
  assert.match(section, /one cleanup card at milestone end: the designer folds the open rows into one card with added: cleanup, or drops each with a reason/);
  assert.match(section, /Open lintable rows[^\n]*\n\n- B-001 src\/a\.mjs: stale comment/);
  const none = await repo();
  assert.doesNotMatch(sessionContext(loadPlan(none.root, none.config)), /Backlog/);
  assert.match(renderReport({ plan: loadPlan(none.root, none.config), files: [], read: () => "" }, "M1"), /## Review backlog\n\nno open rows/);
});

test("BLOG-AC-06 in a lane worktree add and close are refused with the main-folder command and nothing is written; the listing still works", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }], files: FILES });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  const a = cli(lane, "task", "backlog", "add", "--card", "T-M1-01", "--file", "src/a.mjs", "n");
  assert.equal(a.status, 1);
  assert.match(a.stderr, /worktree of lane 1, card T-M1-01/);
  assert.match(a.stderr, /run node tools\/saf\/bin\/saf\.mjs task backlog add --card <id>/);
  assert.match(a.stderr, /"backlog:" line in your report/);
  assert.equal(existsSync(join(lane, FILE)), false);
  assert.equal(existsSync(join(made.root, FILE)), false);
  assert.equal(cli(lane, "task", "backlog", "close", "B-001", "dropped", "x").status, 1);
  assert.equal(cli(lane, "task", "backlog").status, 0);
  assert.equal(cli(made.root, "task", "backlog", "add", "--card", "T-M1-01", "--file", "src/a.mjs", "n").status, 0);
});
