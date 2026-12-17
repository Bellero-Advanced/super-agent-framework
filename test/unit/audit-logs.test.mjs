import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

const audit = await lib("auditlog.mjs");
const orders = await lib("orders.mjs");
const task = await lib("task.mjs");
const config = await lib("config.mjs");
const { loadPlan, appendOnlyBroken, APPEND_ONLY_FILES, alwaysAllowed } = await lib("plan.mjs");
const { renderReport } = await lib("report.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const LIVE = audit.LOG_FILES.live;
const DECISION = audit.LOG_FILES.decision;
const FRICTION = "docs/plan/friction.md";
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });
const text = (root, rel) => readFileSync(join(root, rel), "utf8");
const ORDER_HEAD = `# Standing orders\n\n${orders.ORDERS_MARKER}\n`;
const order = (n, kind = "allow") => `- O-${String(n).padStart(3, "0")} · 2026-01-01 · ${kind} · action ${n} · except: none · said: ok ${n}\n`;
const REVOKED = "- O-003 → revoked · 2026-01-02 · said: stop\n";
const FAKE_SECRET = `sk-${"a1B2".repeat(10)}`;

/** A card file with `live` and `orders` lines in the frontmatter. */
const liveCard = (id, lines, touch = "src/**") => {
  const m = id.split("-")[1];
  return `---\nid: ${id}\nmilestone: ${m}\ntitle: card ${id}\nsize: M\nrole: implementer\n${lines}touch:\n  - ${touch}\ndont_touch: []\nscenarios: []\n---\n\n# ${id}\n\n## Done when\n\n- \`true\`\n`;
};
const LIVE_O1 = "live: true\norders:\n  - O-001\n";

/** M1 with T-M1-01 (live, orders O-001), T-M1-02 (not live), T-M1-03 (live, orders O-001 and the revoked O-003), O-001 and O-002 active allow, O-003 revoked, O-004 a forbid order. */
async function repo(extraFiles = {}, extraCards = []) {
  const made = await planRepo({
    cards: [{ id: "T-M1-01" }, { id: "T-M1-02" }, { id: "T-M1-03" }, ...extraCards],
    files: { [orders.ORDERS_FILE]: `${ORDER_HEAD}${order(1)}${order(2)}${order(3)}${REVOKED}${order(4, "forbid")}`, ...extraFiles },
  });
  write(made.root, "docs/plan/tasks/M1/T-M1-01.md", liveCard("T-M1-01", LIVE_O1));
  write(made.root, "docs/plan/tasks/M1/T-M1-03.md", liveCard("T-M1-03", "live: true\norders:\n  - O-001\n  - O-003\n"));
  commitAll(made.root, "live cards");
  return made;
}
const LIVE_ARGS = ["task", "log", "live", "T-M1-01", "--order", "O-001", "--dry-run", "would push v1", "--result", "pushed v1", "--rollback", "unpublish v1"];
const DECISION_ARGS = ["task", "log", "decision", "T-M1-02", "--what", "kept the default port", "--why", "the spec names none"];

test("AUDIT-AC-01 task:log live writes one L-001 line with the card, the orders and the three texts, under a header and the marker; a second row is L-002", async () => {
  const { root } = await repo();
  assert.equal(existsSync(join(root, LIVE)), false);
  const a = cli(root, ...LIVE_ARGS);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), "L-001");
  const t = text(root, LIVE);
  assert.match(t, /^# Live-action log\n/);
  assert.ok(t.includes(`\n${audit.LOG_MARKERS.live}\n`));
  assert.match(t, /^- L-001 · \d{4}-\d{2}-\d{2} · T-M1-01 · orders: O-001 · dry run: would push v1 · result: pushed v1 · rollback: unpublish v1$/m);
  assert.deepEqual(audit.parseLog("live", t).issues, []);
  const b = cli(root, ...LIVE_ARGS.map((x) => (x === "pushed v1" ? "pushed again" : x)));
  assert.equal(b.stdout.trim(), "L-002");
  assert.equal(audit.parseLog("live", text(root, LIVE)).rows.length, 2);
  assert.equal(existsSync(join(root, DECISION)), false, "the other log is not created");
});

test("AUDIT-AC-01 a live row names every order it ran under, comma separated, on a card that names them all", async () => {
  const { root } = await repo();
  write(root, "docs/plan/tasks/M1/T-M1-01.md", liveCard("T-M1-01", "live: true\norders:\n  - O-001\n  - O-002\n"));
  const r = cli(root, ...LIVE_ARGS.map((x) => (x === "O-001" ? "O-001,O-002" : x)));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(audit.readLog(root, "live").rows[0].orders, ["O-001", "O-002"]);
});

test("AUDIT-AC-02 task:log live is refused with its reason and nothing written: a card that is not live, an order the card does not name, a revoked order, a forbid order, an unknown order, no order", async () => {
  const { root } = await repo();
  const swap = (from, to) => LIVE_ARGS.map((x) => (x === from ? to : x));
  const cases = [
    [swap("T-M1-01", "T-M1-02"), /T-M1-02 is not a live card/],
    [swap("O-001", "O-002"), /T-M1-01 does not name O-002 in orders:/],
    [swap("T-M1-01", "T-M1-03").map((x) => (x === "O-001" ? "O-003" : x)), /O-003 was revoked on 2026-01-02/],
    [swap("T-M1-01", "T-M1-09"), /T-M1-09 is not a card of the plan/],
    [LIVE_ARGS.filter((x, i) => i !== 4 && i !== 5), /--order is empty/],
  ];
  for (const [args, re] of cases) {
    const r = cli(root, ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, re);
  }
  write(root, "docs/plan/tasks/M1/T-M1-01.md", liveCard("T-M1-01", "live: true\norders:\n  - O-004\n  - O-009\n"));
  const forbid = cli(root, ...swap("O-001", "O-004"));
  assert.equal(forbid.status, 1);
  assert.match(forbid.stderr, /O-004 is a forbid order, not an allow order/);
  const unknown = cli(root, ...swap("O-001", "O-009"));
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /O-009 does not exist/);
  assert.equal(existsSync(join(root, LIVE)), false, "nothing was written");
});

test("AUDIT-AC-03 task:log decision writes one A-001 line for any card; without --undo the row says undo: -; with it the row keeps the text", async () => {
  const { root } = await repo();
  const a = cli(root, ...DECISION_ARGS);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), "A-001");
  assert.match(text(root, DECISION), /^- A-001 · \d{4}-\d{2}-\d{2} · T-M1-02 · what: kept the default port · why: the spec names none · undo: -$/m);
  assert.match(text(root, DECISION), /^# AI decision log\n/);
  const b = cli(root, ...DECISION_ARGS, "--undo", "set PORT");
  assert.equal(b.stdout.trim(), "A-002");
  assert.match(text(root, DECISION), /^- A-002 · .* · undo: set PORT$/m);
  const rows = audit.readLog(root, "decision");
  assert.deepEqual(rows.issues, []);
  assert.deepEqual(rows.rows.map((r) => r.undo), ["-", "set PORT"]);
  assert.equal(existsSync(join(root, LIVE)), false, "the live log is not created");
});

test("AUDIT-AC-04 task:log --check M1 exits 1 naming the passed live card without a row, and exits 0 once both passed live cards have one", async () => {
  const { root, config: cfg } = await planRepo({
    cards: [{ id: "T-M1-01", touch: ["src/a/**"] }, { id: "T-M1-02", touch: ["src/b/**"] }, { id: "T-M1-03", touch: ["src/c/**"] }],
    files: { [orders.ORDERS_FILE]: `${ORDER_HEAD}${order(1)}` },
  });
  write(root, "docs/plan/tasks/M1/T-M1-01.md", liveCard("T-M1-01", LIVE_O1, "src/a/**"));
  write(root, "docs/plan/tasks/M1/T-M1-02.md", liveCard("T-M1-02", LIVE_O1, "src/b/**"));
  commitAll(root, "live cards");
  const ctx = fakeCtx(root, cfg);
  for (const id of ["T-M1-01", "T-M1-02"]) {
    task.startCard(ctx, id);
    assert.equal((await task.verifyCard(ctx, id)).status, "done");
    commitAll(root, `${id} passed`);
  }
  assert.equal(cli(root, ...LIVE_ARGS.slice(0, 2), "live", "T-M1-01", ...LIVE_ARGS.slice(4)).status, 0);
  commitAll(root, "row");
  const bad = cli(root, "task", "log", "--check", "M1");
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stdout, /T-M1-02 \(M1\) passed but has no row/);
  assert.doesNotMatch(bad.stdout, /T-M1-01/);
  assert.equal(cli(root, "task", "log", "--check").status, 1, "no argument: every active milestone");
  assert.equal(cli(root, ...LIVE_ARGS.map((x) => (x === "T-M1-01" ? "T-M1-02" : x))).status, 0);
  const ok = cli(root, "task", "log", "--check", "M1");
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /2 checked/);
  const unknown = cli(root, "task", "log", "--check", "M9");
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /no milestone M9/);
  assert.equal(cli(root, "task", "log", "--check", "--x").status, 2);
});

test("AUDIT-AC-04 task:log --check does not write: the files are the same before and after", async () => {
  const { root } = await repo();
  cli(root, ...LIVE_ARGS);
  const before = text(root, LIVE);
  assert.equal(cli(root, "task", "log", "--check", "M1").status, 0);
  assert.equal(text(root, LIVE), before);
  assert.equal(existsSync(join(root, `${LIVE}.lock`)), false);
});

test("AUDIT-AC-05 a field with ·, a secret-looking value, a too long text and a control character are refused for both logs and nothing is written", async () => {
  const { root } = await repo();
  const live = (flag, v) => LIVE_ARGS.map((x, i) => (LIVE_ARGS[i - 1] === flag ? v : x));
  const dec = (flag, v) => DECISION_ARGS.map((x, i) => (DECISION_ARGS[i - 1] === flag ? v : x));
  const cases = [
    [live("--result", "a · b"), /--result must not contain/],
    [live("--dry-run", `key ${FAKE_SECRET}`), /--dry-run looks like a secret/],
    [live("--rollback", "x".repeat(audit.LOG_LIMITS.rollback + 1)), /--rollback is \d+ characters — at most/],
    [live("--result", "a\u0007b"), /--result must not contain/],
    [dec("--what", "a · b"), /--what must not contain/],
    [dec("--why", `token ${FAKE_SECRET}`), /--why looks like a secret/],
    [[...DECISION_ARGS, "--undo", "x".repeat(audit.LOG_LIMITS.undo + 1)], /--undo is \d+ characters/],
  ];
  for (const [args, re] of cases) {
    const r = cli(root, ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, re);
  }
  assert.equal(existsSync(join(root, LIVE)), false);
  assert.equal(existsSync(join(root, DECISION)), false);
});

test("AUDIT-AC-05 a call in a lane worktree is refused with the main-folder command and a log: line hint, and writes no file in the lane or in the main folder", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }] });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  for (const args of [DECISION_ARGS.map((x) => (x === "T-M1-02" ? "T-M1-01" : x)), LIVE_ARGS]) {
    const r = cli(lane, ...args);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /worktree of lane 1, card T-M1-01 — task:log (decision|live) writes the file in the main folder/);
    assert.match(r.stderr, /"log:" line in your report/);
  }
  for (const dir of [lane, made.root]) for (const f of [LIVE, DECISION]) assert.equal(existsSync(join(dir, f)), false, `${dir} ${f}`);
  assert.equal(cli(lane, "task", "log").status, 0, "the listing works in a lane");
  assert.equal(cli(lane, "task", "log", "--check").status, 0, "the check works in a lane");
});

test("AUDIT-AC-05 wrong shapes exit 2: a repeated option, an option of the other sub-command, a missing value, a stray word, no card, no sub-command match", async () => {
  const { root } = await repo();
  const shapes = [
    [[...DECISION_ARGS, "--why", "again"], /--why is given twice/],
    [[...DECISION_ARGS, "--order", "O-001"], /unknown option --order for decision/],
    [[...DECISION_ARGS, "--undo"], /--undo needs a value/],
    [[...DECISION_ARGS, "stray"], /unexpected stray/],
    [["task", "log", "decision", "--what", "x", "--why", "y"], /give the card id/],
    [[...LIVE_ARGS, "--dry-run", "twice"], /--dry-run is given twice/],
    [["task", "log", "nonsense"], /usage:/],
  ];
  for (const [args, re] of shapes) {
    const r = cli(root, ...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, re);
  }
  assert.equal(existsSync(join(root, DECISION)), false);
});

test("AUDIT-AC-05 a log file that is a link is refused and the file behind the link is not changed", async (t) => {
  const { root } = await repo();
  write(root, "elsewhere.md", "keep\n");
  try {
    symlinkSync(join(root, "elsewhere.md"), join(root, DECISION));
  } catch {
    t.skip("this system cannot make a link here");
    return;
  }
  const r = cli(root, ...DECISION_ARGS);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is a link — nothing written/);
  assert.equal(text(root, "elsewhere.md"), "keep\n");
});

test("AUDIT-AC-05 a file without the marker is not appended to, and a file without a final line break gets one before the row", async () => {
  const { root } = await repo({ [DECISION]: "# notes\n\nno marker here\n" });
  const r = cli(root, ...DECISION_ARGS);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /has no marker line/);
  write(root, DECISION, `# AI decision log\n\n${audit.LOG_MARKERS.decision}\n- A-007 · 2026-01-01 · T-M1-02 · what: a · why: b · undo: -`);
  const ok = cli(root, ...DECISION_ARGS);
  assert.equal(ok.stdout.trim(), "A-008");
  assert.deepEqual(audit.readLog(root, "decision").issues, []);
});

test("AUDIT-AC-06 a broken line in live-log.md is named with its line number by task:state --check, and a broken decision line too", async () => {
  const { root } = await repo();
  write(root, LIVE, `# Live-action log\n\n${audit.LOG_MARKERS.live}\n- L-001 · 2026-01-01 · T-M1-01 · orders: O-001 · dry run: a · result: b · rollback: c\nnot a row\n- L-002 · 2026-01-01 · T-M1-01 · orders: O-001 · dry run: a · result: b\n`);
  write(root, DECISION, `# AI decision log\n\n${audit.LOG_MARKERS.decision}\n- A-001 · 2026-01-01 · T-M1-02 · what: a · why: b · c · undo: -\n`);
  const r = cli(root, "task", "state", "--check");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const all = r.stdout + r.stderr;
  assert.match(all, /docs\/plan\/live-log\.md:5: not a row/);
  assert.match(all, /docs\/plan\/live-log\.md:6: not a valid row/);
  assert.match(all, /docs\/plan\/decision-log\.md:4: a row has exactly 6 fields/);
});

test("AUDIT-AC-06 both logs and their lock files are always allowed, and ids that do not increase are named", async () => {
  assert.ok(alwaysAllowed({}).includes(LIVE) && alwaysAllowed({}).includes(`${LIVE}.lock`));
  assert.ok(alwaysAllowed({}).includes(DECISION) && alwaysAllowed({}).includes(`${DECISION}.lock`));
  const got = audit.parseLog("decision", `${audit.LOG_MARKERS.decision}\n- A-002 · 2026-01-01 · T-M1-01 · what: a · why: b · undo: -\n- A-001 · 2026-01-01 · T-M1-01 · what: a · why: b · undo: -\n`);
  assert.match(got.issues.join("\n"), /decision-log\.md:3: id A-001 does not increase/);
});

test("AUDIT-AC-07 the release-operator and implementer agents, written from the templates, name task:log live / task:log decision; the Commands block lists task:log in en and th", () => {
  const read = (...p) => readFileSync(join(REPO, ...p), "utf8");
  for (const f of ["release-operator.md"]) {
    assert.match(read("kit", "tools-saf", "templates", "agents", f), /\{\{cmd\.taskLogLive\}\}/);
    assert.match(read(".claude", "agents", f), /npm run task:log -- live <card> --order <O-id>\[,…\] --dry-run "<text>" --result "<text>" --rollback "<text>"` before you report/);
  }
  assert.match(read("kit", "tools-saf", "templates", "agents", "implementer.md"), /\{\{cmd\.taskLogDecision\}\}/);
  for (const f of ["implementer.md", "implementer-medium.md"]) assert.match(read(".claude", "agents", f), /npm run task:log -- decision <card> --what "<text>" --why "<text>" \[--undo "<text>"\]`/);
  for (const lang of ["en", "th"]) assert.match(read("kit", "tools-saf", "templates", lang, "CLAUDE.template.md"), /^\{\{cmd\.taskLog\}\} +#/m, lang);
  assert.match(read("CLAUDE.md"), /^npm run task:log +# the live-action log/m);
  assert.equal(config.ENGINE_SCRIPTS["task:log"], "task log");
  assert.equal(JSON.parse(read("package.json")).scripts["task:log"], "node tools/saf/bin/saf.mjs task log");
  assert.equal(JSON.parse(read("examples", "todo-api", "package.json")).scripts["task:log"], "node tools/saf/bin/saf.mjs task log");
});

test("AUDIT rule 8: task:report lists the live rows and the decision rows of the milestone's cards only", async () => {
  const { root, config: cfg } = await repo({
    [LIVE]: `# Live-action log\n\n${audit.LOG_MARKERS.live}\n- L-001 · 2026-01-01 · T-M1-01 · orders: O-001 · dry run: d1 · result: r1 · rollback: b1\n- L-002 · 2026-01-01 · T-M7-01 · orders: O-001 · dry run: d2 · result: r2 · rollback: b2\n`,
    [DECISION]: `# AI decision log\n\n${audit.LOG_MARKERS.decision}\n- A-001 · 2026-01-02 · T-M1-02 · what: w1 · why: y1 · undo: u1\n`,
  });
  const md = renderReport({ plan: loadPlan(root, cfg), files: [], read: () => "" }, "M1");
  assert.match(md, /## Live actions and AI decisions\n\n- L-001 \(T-M1-01, 2026-01-01\) orders O-001 · dry run: d1 · result: r1 · rollback: b1\n\n- A-001 \(T-M1-02, 2026-01-02\) what: w1 · why: y1 · undo: u1/);
  assert.doesNotMatch(md, /L-002/);
  const none = await planRepo({ cards: [{ id: "T-M1-01" }] });
  const empty = renderReport({ plan: loadPlan(none.root, none.config), files: [], read: () => "" }, "M1");
  assert.match(empty, /## Live actions and AI decisions\n\nno live action was logged for a card of this milestone\n\nno AI decision was logged for a card of this milestone/);
});

test("AUDIT rule 6: task:log with no argument lists the last LOG_LIMITS.list rows of each log, oldest first", async () => {
  const rows = Array.from({ length: audit.LOG_LIMITS.list + 3 }, (_, i) => `- A-${String(i + 1).padStart(3, "0")} · 2026-01-01 · T-M1-02 · what: w${i + 1} · why: y · undo: -\n`).join("");
  const { root } = await repo({ [DECISION]: `# AI decision log\n\n${audit.LOG_MARKERS.decision}\n${rows}` });
  const r = cli(root, "task", "log");
  assert.equal(r.status, 0, r.stderr);
  const shown = r.stdout.split("\n").filter((l) => l.startsWith("  A-"));
  assert.equal(shown.length, audit.LOG_LIMITS.list);
  assert.match(shown[0], /^  A-004 /);
  assert.match(shown.at(-1), /^  A-013 /);
  assert.match(r.stdout, /live-action log \(docs\/plan\/live-log\.md\):\n {2}no row/);
});

// ── rule 9: append-only files ────────────────────────────────────────────────

const FR_HEAD = `# Friction log\n\n${(await lib("friction.mjs")).FRICTION_MARKER}\n`;
const FR_ROW = (n) => `- F-00${n} · 2026-01-01 · workaround · T-M1-01 · task:merge · summary ${n} · evidence: ev ${n}\n`;

test("AUDIT-AC-08 appendOnlyBroken: an append passes, a rewritten, removed or emptied file is named, CRLF and a file that was not there are tolerated, and all six files are checked", () => {
  assert.deepEqual(APPEND_ONLY_FILES, [FRICTION, "docs/plan/review-backlog.md", orders.ORDERS_FILE, "docs/plan/ideas.md", LIVE, DECISION]);
  const then = new Map(APPEND_ONLY_FILES.map((f) => [f, "one\ntwo\n"]));
  const bad = (now) => appendOnlyBroken((f) => then.get(f) ?? null, (f) => now.get(f) ?? null);
  const same = new Map(APPEND_ONLY_FILES.map((f) => [f, "one\ntwo\nthree\n"]));
  assert.deepEqual(bad(same), []);
  assert.deepEqual(bad(new Map(APPEND_ONLY_FILES.map((f) => [f, "one\r\ntwo\r\nthree\r\n"]))), []);
  for (const f of APPEND_ONLY_FILES) {
    assert.deepEqual(bad(new Map(same).set(f, "one\nTWO\nthree\n")), [f], `${f} rewritten`);
    assert.deepEqual(bad(new Map(same).set(f, "two\n")), [f], `${f} cut`);
    assert.deepEqual(bad(new Map(same).set(f, "")), [f], `${f} emptied`);
  }
  const gone = new Map(same);
  gone.delete(DECISION);
  assert.deepEqual(bad(gone), [DECISION]);
  assert.deepEqual(appendOnlyBroken(() => null, () => "new\n"), [], "a file that was not there at the start");
  // an old last line without a line break must not be extended; a new line after it is an append
  const one = (a, b) => appendOnlyBroken((f) => (f === FRICTION ? a : null), (f) => (f === FRICTION ? b : null));
  assert.deepEqual(one("one\ntwo", "one\ntwo extended\n"), [FRICTION], "last line extended");
  assert.deepEqual(one("one\ntwo", "one\ntwo\nthree\n"), [], "a line after an unterminated last line");
  assert.deepEqual(one("one\ntwo", "one\ntwo"), [], "unchanged");
  assert.deepEqual(one("one\ntwo", "one\r\ntwo\r\nthree"), [], "CRLF");
});

test("AUDIT-AC-08 task:verify of a card that rewrites an old line of friction.md fails naming the file; one that only appends a line passes", async () => {
  const { root, config: cfg } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"] }], files: { [FRICTION]: `${FR_HEAD}${FR_ROW(1)}` } });
  const lines = [];
  const ctx = fakeCtx(root, cfg, { log: (l) => lines.push(l) });
  task.startCard(ctx, "T-M1-01");
  write(root, "src/a.ts", "export const a = 1;\n");
  write(root, FRICTION, `${FR_HEAD}${FR_ROW(1).replace("summary 1", "summary REWRITTEN")}`);
  const bad = await task.verifyCard(ctx, "T-M1-01");
  assert.equal(bad.status, "failed");
  assert.equal(bad.verified.pass, false);
  assert.ok(lines.some((l) => l.includes(`${FRICTION} only grows (append-only)`)), lines.join("\n"));
  write(root, FRICTION, `${FR_HEAD}${FR_ROW(1)}${FR_ROW(2)}`);
  lines.length = 0;
  const ok = await task.verifyCard(ctx, "T-M1-01");
  assert.equal(ok.status, "done", lines.join("\n"));
  assert.ok(!lines.some((l) => l.includes("only grows")));
  assert.deepEqual(ok.verified.files.outside, [], "the log is always allowed: it needs no touch entry");
});

test("AUDIT-AC-08 task:verify also refuses a removed line of the review backlog, the orders and a log, each naming its own file", async () => {
  const files = { "docs/plan/review-backlog.md": "# b\n\n<!-- rows: append only -->\n- B-001 · 2026-01-01 · T-M1-01 · src/a.ts · - · note\n", [orders.ORDERS_FILE]: `${ORDER_HEAD}${order(1)}`, [DECISION]: `# d\n\n${audit.LOG_MARKERS.decision}\n- A-001 · 2026-01-01 · T-M1-01 · what: a · why: b · undo: -\n` };
  for (const [file, content] of Object.entries(files)) {
    const { root, config: cfg } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"] }], files });
    const lines = [];
    const ctx = fakeCtx(root, cfg, { log: (l) => lines.push(l) });
    task.startCard(ctx, "T-M1-01");
    write(root, file, content.split("\n").slice(0, 3).join("\n") + "\n");
    const r = await task.verifyCard(ctx, "T-M1-01");
    assert.equal(r.status, "failed", file);
    assert.ok(lines.some((l) => l.includes(`${file} only grows`)), `${file}: ${lines.join("\n")}`);
    assert.equal(lines.filter((l) => l.includes("only grows")).length, 1, "only the changed file is named");
  }
});

/** A lane card with src/a.ts, verified (pass) and committed. */
async function verifiedLane() {
  const made = await planRepo({
    config: { workflow: { lanes: { code: 2, main: 1 } } },
    cards: [{ id: "T-M1-01", touch: ["src/**"] }],
    files: { [FRICTION]: `${FR_HEAD}${FR_ROW(1)}` },
  });
  const ctx = fakeCtx(made.root, made.config);
  const ev = task.startCard(ctx, "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  write(lane, "src/a.ts", "a\n");
  const v = await task.verifyCard(fakeCtx(lane, config.loadConfig(lane)), "T-M1-01");
  assert.equal(v.status, "done");
  commitAll(lane, "T-M1-01 work");
  return { ...made, ctx, lane };
}

test("AUDIT-AC-08 task:merge of a lane card that rewrote an old line of friction.md is refused naming the file; one that only appended merges", async () => {
  const bad = await verifiedLane();
  write(bad.lane, FRICTION, `${FR_HEAD}${FR_ROW(1).replace("summary 1", "summary REWRITTEN")}`);
  commitAll(bad.lane, "rewrote a line");
  await assert.rejects(task.mergeCard(bad.ctx, "T-M1-01", { checks: [] }), (e) => {
    assert.equal(e.exitCode, 3);
    assert.match(e.message, /refused before merging/);
    assert.ok(e.message.includes(`${FRICTION} only grows`), e.message);
    return true;
  });
  const good = await verifiedLane();
  write(good.lane, FRICTION, `${FR_HEAD}${FR_ROW(1)}${FR_ROW(2)}`);
  commitAll(good.lane, "appended a line");
  await task.mergeCard(good.ctx, "T-M1-01", { checks: [] });
  assert.match(text(good.root, FRICTION), /summary 2/);
});

test("AUDIT-AC-08 task:verify of a lane card that rewrote an old line fails naming the file", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01", touch: ["src/**"] }], files: { [FRICTION]: `${FR_HEAD}${FR_ROW(1)}` } });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  write(lane, "src/a.ts", "a\n");
  write(lane, FRICTION, `${FR_HEAD}${FR_ROW(1).replace("summary 1", "other")}`);
  const lines = [];
  const r = await task.verifyCard(fakeCtx(lane, config.loadConfig(lane), { log: (l) => lines.push(l) }), "T-M1-01");
  assert.equal(r.status, "failed");
  assert.ok(lines.some((l) => l.includes(`${FRICTION} only grows`)), lines.join("\n"));
});

test("AUDIT rule 5: the plan README templates (en, th), this repository's README and the example's say a milestone with live cards lists task:log --check as an exit gate command; .gitignore holds both lock lines", () => {
  const read = (...p) => readFileSync(join(REPO, ...p), "utf8");
  for (const lang of ["en", "th"]) assert.equal(read("kit", "tools-saf", "templates", lang, "docs", "plan", "README.md").split("{{cmd.taskLogCheck}}").length, 2, `${lang}: named once`);
  for (const f of [["docs", "plan", "README.md"], ["examples", "todo-api", "docs", "plan", "README.md"]]) assert.match(read(...f), /live: true` cards lists `npm run task:log -- --check <M>` as the command of an exit gate/, f.join("/"));
  const ignore = read(".gitignore").split(/\r?\n/);
  for (const f of [LIVE, DECISION]) assert.ok(ignore.includes(`${f}.lock`), f);
});

test("AUDIT-AC-08 task:merge refuses a lane branch that changes live-log.md or decision-log.md (task:log is refused in a lane, so it was written by hand), exit 3, the file named", async () => {
  for (const file of [LIVE, DECISION]) {
    const lane = await verifiedLane();
    write(lane.lane, file, `# hand written\n\n${audit.LOG_MARKERS[file === LIVE ? "live" : "decision"]}\n`);
    commitAll(lane.lane, "wrote a log by hand");
    await assert.rejects(task.mergeCard(lane.ctx, "T-M1-01", { checks: [] }), (e) => {
      assert.equal(e.exitCode, 3);
      assert.ok(e.message.includes(`${file} changed on`), e.message);
      assert.ok(e.message.includes("written by hand"));
      return true;
    });
  }
});

test("AUDIT rule 7: the plan README templates (en, th), and ours (the example has no lanes, so no lane lines) tell a lane agent to put a log: line in the report", () => {
  const read = (...p) => readFileSync(join(REPO, ...p), "utf8");
  for (const lang of ["en", "th"]) assert.match(read("kit", "tools-saf", "templates", lang, "docs", "plan", "README.md"), /^- `\{\{cmd\.taskLog\}\}` .*`log:`/m, lang);
  for (const f of [["docs", "plan", "README.md"]]) assert.match(read(...f), /^- `npm run task:log` with `live` or `decision` is refused inside a lane worktree too: .*`log:` line in its report/m, f.join("/"));
});
