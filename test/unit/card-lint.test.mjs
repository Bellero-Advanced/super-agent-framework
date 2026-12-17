import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, lib, planRepo, write } from "../helpers.mjs";

const lint = await lib("lint.mjs");
const { loadPlan } = await lib("plan.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (root, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8" });

/** A card file: `done` lines are written as they are (so a mark can follow the command). */
function cardFile({ id, touch = ["src/**"], dontTouch = [], spec = [], scenarios = [], done = ["true"] }) {
  const list = (k, v) => (v.length ? `${k}:\n${v.map((x) => `  - ${JSON.stringify(x)}`).join("\n")}\n` : `${k}: []\n`);
  const m = id.split("-")[1];
  return `---\nid: ${id}\nmilestone: ${m}\ntitle: card ${id}\nsize: M\nrole: implementer\ndev_server: none\n${list("spec", spec)}${list("touch", touch)}${list("dont_touch", dontTouch)}${list("scenarios", scenarios)}---\n\n# ${id}\n\n## Done when\n\n${done.map((d) => `- ${d}`).join("\n")}\n`;
}

/** A temp project with the cards written as given (plan loaded from disk, lint reads the same disk). */
async function project(cards, { files = {}, config = {}, extra = [] } = {}) {
  const made = await planRepo({ config, cards: cards.map((c) => ({ id: c.id })), files, extra });
  for (const c of cards) write(made.root, `docs/plan/tasks/${c.id.split("-")[1]}/${c.id}.md`, cardFile(c));
  return { ...made, plan: () => loadPlan(made.root, made.config), io: lint.lintIo(made.root) };
}

const run = (p, ids) => lint.lintPlan(p.plan(), ids, p.io);
const rules = (r, id) => r.findings.filter((f) => f.id === id).map((f) => `${f.level} ${f.rule}`);

test("LINT-AC-01 dont-touch-shadow: a dont_touch that covers a touch entry is an error, an unrelated pair is not, and the command exits 1", async () => {
  const p = await project([
    { id: "T-M1-01", touch: ["kit/x.mjs"], dontTouch: ["kit/**"] },
    { id: "T-M1-02", touch: ["src/a/**"], dontTouch: ["src/**"] },
    { id: "T-M1-03", touch: ["src/a.mjs"], dontTouch: ["src/b.mjs"] },
  ]);
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["error dont-touch-shadow"]);
  assert.deepEqual(rules(r, "T-M1-02"), ["error dont-touch-shadow"]);
  assert.deepEqual(rules(r, "T-M1-03"), []);
  const f = r.findings.find((x) => x.id === "T-M1-01");
  assert.ok(f.message.includes("kit/x.mjs") && f.message.includes("kit/**"), f.message);
  const c = cli(p.root, "task", "lint");
  assert.equal(c.status, 1, c.stderr);
  assert.match(c.stdout, /^T-M1-01 error dont-touch-shadow: /m);
  assert.match(c.stdout, /3 cards · 2 errors · 0 warnings/);
  // a narrower dont_touch does not shadow a wider touch
  const wide = await project([{ id: "T-M1-01", touch: ["src/**"], dontTouch: ["src/a/**"] }]);
  assert.deepEqual(rules(run(wide), "T-M1-01"), []);
});

test("LINT-AC-02 script-missing, script-new, file-missing: a script or file the card cannot run is found, one it may create is not", async () => {
  const p = await project(
    [
      { id: "T-M1-01", done: ["`npm run nope`"] },
      { id: "T-M1-02", touch: ["package.json"], done: ["`npm run nope`"] },
      { id: "T-M1-03", done: ["`node scripts/missing.mjs`"] },
      { id: "T-M1-04", touch: ["test/new.test.mjs"], done: ["`node --test test/new.test.mjs`"] },
      { id: "T-M1-05", done: ["`npm test`", "`npm run have`", "`node scripts/here.mjs`", '`node -e "process.exit(0)"`', "`git diff --quiet`"] },
    ],
    { config: { stack: { packageManager: "npm" } }, files: { "package.json": { scripts: { test: "x", have: "y" } }, "scripts/here.mjs": "//\n" } },
  );
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["error script-missing"]);
  assert.deepEqual(rules(r, "T-M1-02"), ["warn script-new"]);
  assert.deepEqual(rules(r, "T-M1-03"), ["error file-missing"]);
  assert.deepEqual(rules(r, "T-M1-04"), []);
  assert.deepEqual(rules(r, "T-M1-05"), []);
  assert.ok(r.findings.find((f) => f.rule === "script-missing").message.includes("nope"));
  assert.ok(r.findings.find((f) => f.rule === "file-missing").message.includes("scripts/missing.mjs"));
});

test("LINT-AC-03 test-alone: node --test with two files, one of them not yet written, is an error naming the missing file", async () => {
  const p = await project([{ id: "T-M1-01", touch: ["test/new.test.mjs"], done: ["`node --test test/old.test.mjs test/new.test.mjs`"] }], { files: { "test/old.test.mjs": "//\n" } });
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["error test-alone"]);
  assert.ok(r.findings[0].message.includes("test/new.test.mjs does not exist yet"), r.findings[0].message);
  assert.ok(!r.findings[0].message.includes("test/old.test.mjs does not exist"));
  // both present: fine · the two files each in their own command: fine
  const ok = await project([{ id: "T-M1-01", touch: ["test/new.test.mjs"], done: ["`node --test test/old.test.mjs`", "`node --test test/new.test.mjs`"] }], { files: { "test/old.test.mjs": "//\n" } });
  assert.deepEqual(rules(run(ok), "T-M1-01"), []);
});

test("LINT-AC-04 pipe: a | outside quotes is an error, quoted pipes and || are not, an unclosed quote cannot be read", async () => {
  const p = await project([
    { id: "T-M1-01", done: ["`npm test | tail -5`"] },
    { id: "T-M1-02", done: ['`node -e "a||b"`'] },
    { id: "T-M1-03", done: ['`node -e "x | y"`'] },
    { id: "T-M1-04", done: ["`a || b`"] },
    { id: "T-M1-05", done: ['`echo "unclosed`'] },
    { id: "T-M1-06", done: ["`echo 'a | b' && echo c\\|d`"] },
  ]);
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["error pipe"]);
  for (const id of ["T-M1-02", "T-M1-03", "T-M1-04", "T-M1-06"]) assert.deepEqual(rules(r, id), [], id);
  assert.deepEqual(rules(r, "T-M1-05"), ["error pipe"]);
  assert.ok(r.findings.find((f) => f.id === "T-M1-05").message.includes("cannot read the quoting"));
  assert.deepEqual(lint.unquotedPipe("npm test | tail"), { pipe: true, unreadable: false });
  assert.deepEqual(lint.unquotedPipe("echo \"x\\\" | y\""), { pipe: false, unreadable: false });
});

test("LINT-AC-05 spec-missing, scenario-unknown, scenario-no-spec: the spec and the scenario ids of a card must exist", async () => {
  const spec = "# S\n\n## Acceptance\n\n| id | given | when | then |\n|---|---|---|---|\n| FOO-AC-01 | a | b | c |\n";
  const p = await project(
    [
      { id: "T-M1-01", spec: ["docs/specs/nope.md"] },
      { id: "T-M1-02", spec: ["docs/specs/foo.md"], scenarios: ["FOO-AC-01", "FOO-AC-99"] },
      { id: "T-M1-03", scenarios: ["FOO-AC-01"] },
    ],
    { files: { "docs/specs/foo.md": spec } },
  );
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["error spec-missing"]);
  assert.deepEqual(rules(r, "T-M1-02"), ["error scenario-unknown"]);
  assert.ok(r.findings.find((f) => f.rule === "scenario-unknown").message.includes("FOO-AC-99"));
  assert.deepEqual(rules(r, "T-M1-03"), ["warn scenario-no-spec"]);
});

test("LINT-AC-06 touch-tests: a test outside touch that names a file the card changes is a warning listing it, and the exit is 0", async () => {
  const p = await project([{ id: "T-M1-01", touch: ["lib/thing.mjs", "test/own.test.mjs"] }], {
    files: { "lib/thing.mjs": "//\n", "test/thing.test.mjs": 'import "../lib/thing.mjs";\n', "test/own.test.mjs": 'import "../lib/thing.mjs";\n', "test/other.test.mjs": 'import "../lib/rething.mjs";\n' },
  });
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["warn touch-tests"]);
  const m = r.findings[0].message;
  assert.ok(m.includes("test/thing.test.mjs") && !m.includes("test/own.test.mjs") && !m.includes("test/other.test.mjs"), m);
  assert.match(m, /^these tests read files this card changes — add them to touch if the change breaks them: /);
  const c = cli(p.root, "task", "lint");
  assert.equal(c.status, 0, c.stdout);
  assert.match(c.stdout, /1 cards · 0 errors · 1 warnings/);
  // more than the limit: the rest is counted
  const many = {};
  for (let i = 0; i < lint.LINT_LIMITS.listed + 3; i++) many[`test/t${i}.test.mjs`] = 'import "../lib/thing.mjs";\n';
  const q = await project([{ id: "T-M1-01", touch: ["lib/thing.mjs"] }], { files: { "lib/thing.mjs": "//\n", ...many } });
  assert.match(run(q).findings[0].message, /, and 3 more$/);
});

test("LINT-AC-07 backlog-open and approved-file: an open backlog row and an approved file in touch are warnings, exit 0", async () => {
  const backlog = "# Review backlog\n\n<!-- rows: append only -->\n- B-001 · 2026-01-01 · T-M1-09 · src/a.mjs · - · stale comment\n- B-002 · 2026-01-01 · T-M1-09 · src/c.mjs · - · other\n- B-002 → dropped · 2026-01-02 · not needed\n- B-003 · 2026-01-01 · T-M1-09 · src/d.mjs · - · named in the card\n";
  const hash = "a".repeat(64);
  const approvals = { target: "M1", records: [{ n: 1, at: "2026-01-01T00:00:00.000Z", kind: "files", said: "ok", files: { "docs/sample.png": hash }, head: "abc" }] };
  const p = await project([{ id: "T-M1-01", touch: ["src/a.mjs", "src/c.mjs", "src/d.mjs", "docs/sample.png"], done: ["`true` — covers B-003"] }], {
    files: { "docs/plan/review-backlog.md": backlog, "docs/plan/evidence/approvals/M1.json": approvals, "src/a.mjs": "a\n", "src/c.mjs": "c\n", "src/d.mjs": "d\n", "docs/sample.png": "png\n" },
  });
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["warn backlog-open", "warn approved-file"]);
  assert.ok(r.findings[0].message.includes("B-001") && r.findings[0].message.includes("src/a.mjs"));
  assert.ok(r.findings[1].message.includes("docs/sample.png") && r.findings[1].message.includes("needs a new owner approval"));
  const c = cli(p.root, "task", "lint");
  assert.equal(c.status, 0, c.stdout + c.stderr);
});

test("LINT-AC-08 a pipe error refuses task:start and writes nothing; a lint ok mark lets it start; a mark naming no rule is a lint-mark error", async () => {
  const pipeCard = (mark) => cardFile({ id: "T-M1-01", done: [`\`echo a | cat\`${mark}`] });
  const p = await project([{ id: "T-M1-01" }]);
  const file = "docs/plan/tasks/M1/T-M1-01.md";
  write(p.root, file, pipeCard(""));
  const refused = cli(p.root, "task", "start", "T-M1-01");
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stderr, /T-M1-01 error pipe: /);
  assert.equal(existsSync(join(p.root, "docs/plan/evidence/T-M1-01.json")), false);
  assert.equal(cli(p.root, "task", "lint", "T-M1-01").status, 1);

  write(p.root, file, pipeCard(" — lint ok: pipe: tail only trims output"));
  const clean = cli(p.root, "task", "lint", "T-M1-01");
  assert.equal(clean.status, 0, clean.stdout);
  assert.match(clean.stdout, /1 cards · 0 errors · 0 warnings/);
  const started = cli(p.root, "task", "start", "T-M1-01");
  assert.equal(started.status, 0, started.stderr);
  assert.equal(existsSync(join(p.root, "docs/plan/evidence/T-M1-01.json")), true);

  const q = await project([{ id: "T-M1-01" }]);
  write(q.root, file, pipeCard(" — lint ok: piep: x"));
  const bad = cli(q.root, "task", "lint", "T-M1-01");
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /T-M1-01 error lint-mark: /);
  assert.match(bad.stdout, /T-M1-01 error pipe: /, "an unknown mark silences nothing");
  assert.equal(cli(q.root, "task", "start", "T-M1-01").status, 1);
});

test("LINT-AC-08 warnings are printed at task:start and the card still starts", async () => {
  const p = await project([{ id: "T-M1-01", touch: ["lib/thing.mjs"] }], { files: { "lib/thing.mjs": "//\n", "test/thing.test.mjs": 'import "../lib/thing.mjs";\n' } });
  const started = cli(p.root, "task", "start", "T-M1-01");
  assert.equal(started.status, 0, started.stderr);
  assert.match(started.stderr, /T-M1-01 warn touch-tests: /);
});

test("LINT-AC-09 with no id only cards without evidence of the active and the planned milestones are linted", async () => {
  const p = await project(
    [
      { id: "T-M1-01", done: ["`a | b`"] },
      { id: "T-M1-02", done: ["`c | d`"] },
      { id: "T-M2-01", done: ["`e | f`"] },
      { id: "T-M3-01", done: ["`g | h`"] },
    ],
    { extra: [{ id: "M2", status: "planned", cards: ["T-M2-01"] }, { id: "M3", status: "done", cards: ["T-M3-01"] }] },
  );
  write(p.root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", milestone: "M1", status: "done", attempts: 1 });
  write(p.root, "docs/plan/evidence/T-M3-01.json", { id: "T-M3-01", milestone: "M3", status: "done", attempts: 1 });
  const r = run(p);
  assert.deepEqual(r.ids, ["T-M1-02", "T-M2-01"]);
  assert.equal(r.errors, 2);
  const c = cli(p.root, "task", "lint");
  assert.equal(c.status, 1);
  assert.match(c.stdout, /^T-M1-02 error pipe/m);
  assert.match(c.stdout, /^T-M2-01 error pipe/m);
  assert.ok(!c.stdout.includes("T-M1-01 ") && !c.stdout.includes("T-M3-01 "), c.stdout);
  assert.match(c.stdout, /2 cards · 2 errors · 0 warnings\s*$/);
  // a named id is linted even when it is done
  assert.equal(cli(p.root, "task", "lint", "T-M1-01").status, 1);
});

test("a missing card or a broken plan is refused with exit 2, and the command writes nothing", async () => {
  const p = await project([{ id: "T-M1-01" }]);
  const before = existsSync(join(p.root, ".saf/plan.md"));
  const none = cli(p.root, "task", "lint", "T-M9-99");
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no card T-M9-99/);
  const opt = cli(p.root, "task", "lint", "--nope");
  assert.equal(opt.status, 2);
  assert.equal(existsSync(join(p.root, "docs/plan/evidence/T-M1-01.json")), false);
  assert.equal(existsSync(join(p.root, ".saf/plan.md")), before);
});

test("live-order: a release-operator card without live: true is a warning, a live one and an implementer card are not", async () => {
  const p = await project([{ id: "T-M1-01" }, { id: "T-M1-02" }, { id: "T-M1-03" }], { config: { roles: { enabled: ["release-operator"] } } });
  const withRole = (id, role, extra = "") => {
    const file = `docs/plan/tasks/M1/${id}.md`;
    write(p.root, file, cardFile({ id }).replace("role: implementer\n", `role: ${role}\n${extra}`));
  };
  withRole("T-M1-01", "release-operator");
  withRole("T-M1-02", "release-operator", "live: true\nrisk: high\norders:\n  - O-001\n"); // a live card also needs risk: high (risk-missing)
  const r = run(p);
  assert.deepEqual(rules(r, "T-M1-01"), ["warn live-order"]);
  assert.deepEqual(rules(r, "T-M1-02"), []);
  assert.deepEqual(rules(r, "T-M1-03"), []);
  assert.match(r.findings[0].message, /live: true/);
});
