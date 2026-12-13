import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, git, lib, planRepo, write } from "../helpers.mjs";

/** The retro note (docs/specs/sdlc-artifacts.md rules 20-21, scenarios SDLC-AC-11 and SDLC-AC-12). */
const retro = await lib("retro.mjs");
const task = await lib("task.mjs");
const bl = await lib("backlog.mjs");
const fr = await lib("friction.mjs");
const { TEXT } = await lib("text.mjs");
after(cleanup);

const BIN = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const cli = (cwd, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8" });
const FILE = retro.retroPath("M1");
const { start: START, end: END } = retro.RETRO_MARKERS;
const read = (root) => readFileSync(join(root, FILE), "utf8");
const CARDS = [{ id: "T-M1-01", touch: ["src/**"] }, { id: "T-M1-02", touch: ["lib/**"] }, { id: "T-M1-03", touch: ["docs/**"] }];
const round = (n, result, kinds) => ({ round: n, result, kinds, at: `2026-01-0${n}T00:00:00.000Z`, head: "abc1234" });

/** Friction, backlog, review rounds, an owner answer and one done card — for M1 and (for the lines that must not show up) other cards. */
async function fixture(config = {}) {
  const made = await planRepo({ cards: CARDS, config, files: { "docs/plan/milestones/M2.md": "---\nid: M2\ntitle: other\nstatus: planned\ncards: []\n---\n\n# M2\n" } });
  const { root } = made;
  write(root, fr.FRICTION_FILE, [
    "# Friction", "", fr.FRICTION_MARKER,
    "- F-001 · 2026-01-01 · review-bounce · T-M1-01 · docs · wording bounced twice · evidence: round 1",
    "- F-001 → fixed · 2026-01-02 · reworded",
    "- F-002 · 2026-01-03 · command-failed · T-M1-02 · tooling · a command failed · evidence: exit 1",
    "- F-003 · 2026-01-04 · workaround · T-M2-01 · other · belongs to another milestone · evidence: x", "",
  ].join("\n"));
  write(root, bl.BACKLOG_FILE, [
    "# Review backlog", "", bl.BACKLOG_MARKER,
    "- B-001 · 2026-01-01 · T-M1-01 · src/a.mjs · - · added by a card of M1, still open",
    "- B-002 · 2026-01-02 · T-M1-02 · lib/b.mjs · lintable · added by M1 and folded away",
    "- B-002 → folded · 2026-01-05 · T-M1-03",
    "- B-003 · 2026-01-02 · T-M2-01 · lib/c.mjs · - · added by another milestone, folded into M1",
    "- B-003 → folded · 2026-01-06 · T-M1-03",
    "- B-004 · 2026-01-02 · T-M2-01 · lib/d.mjs · - · other milestone only", "",
  ].join("\n"));
  write(root, "docs/plan/evidence/reviews/T-M1-02.json", { id: "T-M1-02", rounds: [round(1, "fail", ["spec-mismatch"]), round(2, "fail", ["spec-mismatch", "missing-test"])] });
  write(root, "docs/plan/evidence/reviews/T-M1-01.json", { id: "T-M1-01", rounds: [round(1, "fail", ["docs"]), round(2, "pass", [])] });
  write(root, "docs/plan/evidence/T-M1-01.json", { id: "T-M1-01", milestone: "M1", status: "done", attempts: 1, started: { at: "2026-01-01T10:00:00.000Z", base: "x" }, verified: { at: "2026-01-01T11:00:00.000Z", pass: true } });
  commitAll(root, "fixture files");
  assert.equal(cli(root, "task", "approve", "T-M1-02", "--stop", "accept", "--said", "ship it as it is").status, 0);
  commitAll(root, "owner answer");
  return made;
}

test("SDLC-AC-11 task:retro M1 writes the friction, held, review-kind, backlog, budget and flow parts and the three owner lines", async () => {
  const { root } = await fixture();
  const run = cli(root, "task", "retro", "M1");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /wrote docs\/plan\/retros\/M1\.md/);
  const text = read(root);
  const part = text.slice(text.indexOf(START), text.indexOf(END));
  assert.ok(text.startsWith("# Retro M1 — "));
  assert.match(part, /^## Friction$/m);
  assert.match(part, /2 entries name a card of this milestone: open 1 · carded 0 · fixed 1 · dropped 0/);
  assert.match(part, /^\| F-001 \| 2026-01-01 \| fixed 2026-01-02 \| review-bounce \| T-M1-01 \| docs \| wording bounced twice \|$/m);
  assert.match(part, /^\| F-002 \| 2026-01-03 \| open \|/m);
  assert.ok(!part.includes("F-003"), "an entry of another milestone's card is not listed");
  assert.match(part, /^## Held cards and the owner's answers$/m);
  assert.match(part, /^- T-M1-02: 2 failed review round\(s\) \(spec-mismatch, missing-test\) — owner: accept on \d{4}-\d{2}-\d{2}.*: "ship it as it is"$/m);
  assert.ok(!part.includes("- T-M1-01: 1 failed"), "one failed round does not hold a card");
  assert.match(part, /^\| spec-mismatch \| 2 \|$/m);
  assert.match(part, /^\| missing-test \| 1 \|$/m);
  assert.match(part, /^\| docs \| 1 \|$/m);
  assert.match(part, /2 row\(s\) added by cards of this milestone \(open 1 · folded 1 · dropped 0\) · 2 row\(s\) folded into cards of this milestone/);
  assert.match(part, /^- B-002 \(T-M1-02\) lib\/b\.mjs: .* — folded into T-M1-03$/m);
  assert.match(part, /^- B-003 \(from T-M2-01\) lib\/c\.mjs: .* — folded into T-M1-03$/m);
  assert.ok(!part.includes("B-004"));
  assert.match(part, /^## Added cards against the budget$/m);
  assert.match(part, /no budget/);
  assert.match(part, /^## Flow$/m);
  assert.match(part, /^\| Throughput \| 1 \|/m);
  const owner = text.slice(text.indexOf(END) + END.length);
  assert.match(owner, /^## Owner lines$/m);
  for (const line of TEXT.en.retro.ownerLines) assert.ok(owner.split("\n").includes(line), line);
  assert.equal(owner.split("\n").filter((l) => /^- (Start|Stop|Continue):$/.test(l)).length, 3);
});

test("SDLC-AC-11 a second run keeps the owner lines and every byte outside the markers, and changes only that file", async () => {
  const { root } = await fixture();
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const first = read(root);
  const mine = first.replace("- Start:", "- Start: write the brief first").replace("- Stop:", "- Stop: reviewing twice").replace("- Continue:", "- Continue: small cards  \n\n  free text of mine\t");
  const above = mine.replace("# Retro M1", "<!-- mine -->\n# Retro M1");
  writeFileSync(join(root, FILE), above);
  commitAll(root, "retro with owner lines");
  // the world moves on: another friction entry for a card of M1
  write(root, fr.FRICTION_FILE, `${readFileSync(join(root, fr.FRICTION_FILE), "utf8")}- F-004 · 2026-01-07 · doc-drift · T-M1-03 · docs · a new entry · evidence: x\n`);
  commitAll(root, "new friction");
  const run = cli(root, "task", "retro", "M1");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /kept the owner lines of docs\/plan\/retros\/M1\.md/);
  const second = read(root);
  assert.match(second, /F-004/, "the generated part follows the plan");
  const outside = (t) => [t.slice(0, t.indexOf(START)), t.slice(t.indexOf(END) + END.length)];
  assert.deepEqual(outside(second), outside(above), "bytes outside the markers are the same");
  assert.equal(git(root, "status", "--porcelain"), `M ${FILE}`, "only the retro file changed");
});

test("SDLC-AC-11 a file with CRLF line breaks keeps its bytes outside the markers and gets CRLF inside", async () => {
  const { root } = await fixture();
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const crlf = read(root).replace(/\n/g, "\r\n").replace("- Start:", "- Start: mine");
  writeFileSync(join(root, FILE), crlf);
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const again = read(root);
  assert.ok(!/[^\r]\n/.test(again), "no bare LF");
  assert.equal(again.slice(again.indexOf(END)), crlf.slice(crlf.indexOf(END)));
});

test("SDLC-AC-11 a milestone with no cards still writes the note, with zero flow numbers", async () => {
  const { root } = await fixture();
  assert.equal(cli(root, "task", "retro", "M2").status, 0);
  const text = readFileSync(join(root, retro.retroPath("M2")), "utf8");
  assert.match(text, /^\| Throughput \| 0 \|/m);
  assert.match(text, /no friction entry names a card of this milestone/);
  assert.match(text, /no card was held by failed reviews/);
});

test("SDLC-AC-11 the note is written in the document language", async () => {
  const { root } = await fixture({ people: { docLanguage: "th" } });
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const text = read(root);
  assert.ok(text.includes(TEXT.th.retro.owner));
  for (const line of TEXT.th.retro.ownerLines) assert.ok(text.includes(line));
});

test("SDLC-AC-12 in a lane worktree task:retro is refused and writes nothing", async () => {
  const made = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: CARDS });
  const ev = task.startCard(fakeCtx(made.root, made.config), "T-M1-01", { worktree: true });
  const lane = join(made.root, ev.worktree);
  const run = cli(lane, "task", "retro", "M1");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /worktree of lane 1, card T-M1-01|task:retro runs in the main folder/);
  assert.equal(existsSync(join(lane, FILE)), false);
  assert.equal(existsSync(join(made.root, FILE)), false);
});

test("SDLC-AC-12 a retro file with a marker removed, doubled or turned around is refused with the reason and left byte for byte", async () => {
  const { root } = await fixture();
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const good = read(root);
  const cases = [
    [good.replace(START, "").replace(/\n\n\n/, "\n\n"), /start marker line .* is missing/],
    [good.replace(END, ""), /end marker line .* is missing/],
    [`${good}\n${END}\n`, /appears more than once/],
    [good.replace(START, "@@S@@").replace(END, START).replace("@@S@@", END), /comes before the start marker/],
    ["", /start marker line .* is missing/],
  ];
  for (const [broken, why] of cases) {
    writeFileSync(join(root, FILE), broken);
    const run = cli(root, "task", "retro", "M1");
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, why);
    assert.match(run.stderr, /nothing written/);
    assert.equal(read(root), broken, "the file is untouched");
  }
});

test("SDLC-AC-12 an unknown milestone is refused with the reason and nothing is written", async () => {
  const { root } = await fixture();
  const run = cli(root, "task", "retro", "M9");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no milestone M9/);
  assert.equal(existsSync(join(root, "docs/plan/retros")), false);
  assert.equal(git(root, "status", "--porcelain"), "");
  const none = cli(root, "task", "retro");
  assert.equal(none.status, 1);
  assert.match(none.stderr, /give an id, e\.g\. .*task:retro.* M1|give an id/);
});

test("SDLC-AC-11 text with a pipe or a comment opener cannot break the table or pass for a marker", async () => {
  const { root } = await fixture();
  write(root, fr.FRICTION_FILE, `${readFileSync(join(root, fr.FRICTION_FILE), "utf8")}- F-004 · 2026-01-07 · doc-drift · T-M1-03 · docs · a | b ${START} · evidence: x\n`);
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  const text = read(root);
  assert.equal(text.split(START).length, 2, "one start marker");
  assert.match(text, /a \\\| b &lt;!--/);
  assert.equal(cli(root, "task", "retro", "M1").status, 0, "and the file stays usable");
});

test("SDLC-AC-12 a retro file that cannot be read is refused in the document language with nothing written; the note says an age changes on a re-run", async () => {
  for (const [lang, rt] of [["en", TEXT.en.retro], ["th", TEXT.th.retro]]) {
    const { root } = await fixture(lang === "th" ? { people: { docLanguage: "th" } } : {});
    mkdirSync(join(root, FILE), { recursive: true });
    const run = cli(root, "task", "retro", "M1");
    assert.equal(run.status, 1);
    assert.ok(run.stderr.includes(rt.unreadable(FILE, "EISDIR")), run.stderr);
    assert.ok(run.stderr.includes(rt.nothingWritten), run.stderr);
  }
  const { root } = await fixture();
  assert.equal(cli(root, "task", "retro", "M1").status, 0);
  assert.ok(read(root).includes(TEXT.en.retro.ageNote));
});
