import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, milestone, planRepo, write } from "../helpers.mjs";

/** `task:new` (docs/specs/parallel-sessions.md rules 5-7): the next card id from an exclusive create, never two the same. */
const { NEW_CARD_LIMITS, NewCardError, cardText, newCard } = await lib("newcard.mjs");
const { loadPlan, parseCard } = await lib("plan.mjs");
const { loadConfig } = await lib("config.mjs");
const task = await lib("task.mjs");
after(cleanup);

const run = promisify(execFile);
const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const TEMPLATE = readFileSync(join(REPO, "docs", "plan", "tasks", "_template.md"), "utf8");
const saf = (root, ...args) => run(process.execPath, [SAF, ...args], { cwd: root }).then((r) => ({ code: 0, ...r }), (e) => ({ code: e.code, stdout: e.stdout, stderr: e.stderr }));
const names = (root) => readdirSync(join(root, "docs/plan/tasks/M1")).sort();
const MILESTONE = (root) => readFileSync(join(root, "docs/plan/milestones/M1.md"), "utf8");

/** A milestone folder with T-M1-01 and T-M1-03 and `cards:` naming T-M1-04 (spec fixture of PAR-AC-04); the status is the caller's. */
async function folder({ status = "planned", cards = ["T-M1-01", "T-M1-03", "T-M1-04"], files = ["T-M1-01", "T-M1-03"] } = {}) {
  const r = await planRepo({ cards: files.map((id) => ({ id })) });
  write(r.root, "docs/plan/milestones/M1.md", milestone({ id: "M1", status, cards, brief: true }));
  write(r.root, "docs/plan/tasks/_template.md", TEMPLATE);
  task.writeGenerated(r.root, loadPlan(r.root, r.config)); // STATE.md and the mirror follow the milestone just written
  commitAll(r.root, "fixture");
  return r;
}

test("PAR-AC-04 task:new writes the next id from the folder and cards:, fills the fields and leaves the milestone alone", async () => {
  const { root, config } = await folder();
  const before = MILESTONE(root);
  const r = await saf(root, "task", "new", "M1", "--title", "A: new thing # with symbols");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(names(root), ["T-M1-01.md", "T-M1-03.md", "T-M1-05.md"]);
  assert.match(r.stdout, /wrote docs\/plan\/tasks\/M1\/T-M1-05\.md/);
  assert.match(r.stdout, /under cards: in docs\/plan\/milestones\/M1\.md:\s+- T-M1-05/);
  assert.equal(MILESTONE(root), before, "the milestone file is unchanged");
  const text = readFileSync(join(root, "docs/plan/tasks/M1/T-M1-05.md"), "utf8");
  const parsed = parseCard(text, "docs/plan/tasks/M1/T-M1-05.md", ["implementer", "designer"]);
  assert.deepEqual(parsed.issues, []);
  assert.deepEqual([parsed.card.id, parsed.card.milestone, parsed.card.title, parsed.card.size, parsed.card.role], ["T-M1-05", "M1", "A: new thing # with symbols", "M", "implementer"]);
  assert.ok(!/^added:/m.test(text), "a planned milestone needs no added");
  assert.ok(!/## (Owner questions|Options|Outcome|Steps)/.test(text) && !/Copy this file/.test(text), "sections of other kinds of card and the copy instructions are taken out");
  assert.ok(config.roles.enabled.includes("implementer"));
});

test("PAR-AC-04 an L card keeps Steps, --added is written, an active milestone takes it, a missing folder is created, the Thai template loses its sections too", async () => {
  const { root, config } = await folder({ status: "active" });
  const made = newCard(root, config, "M1", { title: "big", size: "L", added: "scope" });
  assert.equal(made.id, "T-M1-05");
  const text = readFileSync(join(root, made.file), "utf8");
  assert.match(text, /^title: "big"\nadded: scope$/m);
  assert.match(text, /^size: L$/m);
  assert.match(text, /^## Steps$/m);
  assert.deepEqual(loadPlan(root, loadConfig(root)).issues.filter((i) => !/not listed in cards|card T-M1-04 has no file/.test(i)), []);
  write(root, "docs/plan/milestones/M2.md", milestone({ id: "M2", status: "planned", cards: [], brief: true }));
  assert.equal(newCard(root, config, "M2", { title: "first" }).id, "T-M2-01");
  assert.ok(existsSync(join(root, "docs/plan/tasks/M2/T-M2-01.md")), "the milestone folder was created");
  const th = readFileSync(join(REPO, "kit/tools-saf/templates/th/docs/plan/tasks/_template.md"), "utf8");
  const thText = cardText(th, { id: "T-M1-07", mid: "M1", title: "x", size: "M", role: "implementer" });
  assert.ok(!/## (คำถามถึงเจ้าของงาน|ตัวเลือก|ผลลัพธ์|ขั้นตอน)/.test(thText), thText);
  assert.match(thText, /^## เกณฑ์ผ่าน$/m);
});

test("PAR-AC-05 two task:new processes started together get two ids and no state check sees a half-written card", async () => {
  const { root } = await folder({ cards: ["T-M1-01", "T-M1-03", "T-M1-04"], files: ["T-M1-01", "T-M1-03", "T-M1-04"] });
  const listed = /^✗ docs\/plan\/tasks\/M1\/T-M1-\d+\.md: not listed in cards of M1$/; // task:new never edits the milestone (rule 5)
  let running = true;
  const seen = [];
  const watcher = (async () => {
    do {
      const r = await saf(root, "task", "state", "--check");
      seen.push(...r.stderr.split("\n").filter((l) => l.startsWith("✗") && !listed.test(l)));
    } while (running);
  })();
  const made = await Promise.all([saf(root, "task", "new", "M1", "--title", "one"), saf(root, "task", "new", "M1", "--title", "two")]);
  running = false;
  await watcher;
  assert.deepEqual(made.map((m) => m.code), [0, 0], made.map((m) => m.stderr).join("\n"));
  const files = names(root).filter((f) => !["T-M1-01.md", "T-M1-03.md", "T-M1-04.md"].includes(f));
  assert.deepEqual(files, ["T-M1-05.md", "T-M1-06.md"]);
  assert.deepEqual(files.map((f) => /^title: "(.*)"$/m.exec(readFileSync(join(root, "docs/plan/tasks/M1", f), "utf8"))[1]).sort(), ["one", "two"]);
  assert.deepEqual(names(root).filter((f) => f.startsWith(".")), [], "no temporary file is left");
  assert.deepEqual([...new Set(seen)], [], "only the not-listed finding of a finished card is ever seen");
});

test("PAR-AC-06 every refusal says why and writes nothing", async () => {
  const active = await folder({ status: "active" });
  const done = await folder({ status: "done", cards: ["T-M1-01", "T-M1-03"] });
  const planned = await folder();
  const long = "x".repeat(NEW_CARD_LIMITS.title + 1);
  const cases = [
    [active, "M1", { title: "x" }, /needs --added/],
    [active, "M1", { title: "x", added: "nonsense" }, /--added "nonsense" is not one of/],
    [done, "M1", { title: "x" }, /M1 is done/],
    [planned, "M1", { title: "x", role: "ghost" }, /role "ghost" is not enabled/],
    [planned, "M1", { title: "x", size: "S" }, /size "S" is not one of M, L/],
    [planned, "M1", { title: "two\nlines" }, /line break/],
    [planned, "M1", { title: long }, new RegExp(`at most ${NEW_CARD_LIMITS.title}`)],
    [planned, "M1", { title: "  " }, /give a title/],
    [planned, "M9", { title: "x" }, /no milestone M9/],
  ];
  for (const [r, mid, opts, why] of cases) {
    const before = names(r.root);
    assert.throws(() => newCard(r.root, r.config, mid, opts), (e) => e instanceof NewCardError && why.test(e.message), `${mid} ${JSON.stringify(opts).slice(0, 40)}`);
    assert.deepEqual(names(r.root), before, "nothing written");
  }
  const tries = NEW_CARD_LIMITS.tries;
  NEW_CARD_LIMITS.tries = 0; // the data table: no try left = no free id
  try {
    assert.throws(() => newCard(planned.root, planned.config, "M1", { title: "x" }), /no free card id of M1 within 0 tries/);
  } finally {
    NEW_CARD_LIMITS.tries = tries;
  }
  assert.deepEqual(names(planned.root).filter((f) => !/^T-M1-0[13]\.md$/.test(f)), []);
  const cli = await saf(active.root, "task", "new", "M1", "--title", "x");
  assert.equal(cli.code, 1);
  assert.match(cli.stderr, /needs --added.*nothing written/);
  assert.equal((await saf(planned.root, "task", "new", "M1", "--bogus", "x")).code, 2);
});

test("rule 7: task:new is refused in a lane worktree, like the other plan-writing commands", async () => {
  const { root, config } = await planRepo({ config: { workflow: { lanes: { code: 2, main: 1 } } }, cards: [{ id: "T-M1-01" }] });
  write(root, "docs/plan/tasks/_template.md", TEMPLATE);
  commitAll(root, "template");
  const ev = task.startCard(fakeCtx(root, config), "T-M1-01", { worktree: true });
  const lane = join(root, ev.worktree);
  const r = await saf(lane, "task", "new", "M1", "--title", "x", "--added", "scope");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /worktree of lane 1, card T-M1-01 — task:new runs in the main folder/);
  assert.ok(!existsSync(join(lane, "docs/plan/tasks/M1/T-M1-02.md")));
});
