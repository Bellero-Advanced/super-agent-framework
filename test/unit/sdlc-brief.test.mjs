import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, fakeCtx, lib, planRepo, write } from "../helpers.mjs";

/** The problem brief, the discovery card and the risk trigger (docs/specs/sdlc-artifacts.md rules 1-8). */
const plan = await lib("plan.mjs");
const lint = await lib("lint.mjs");
const task = await lib("task.mjs");
const { LANGUAGES } = await lib("text.mjs");
const { renderReport } = await lib("report.mjs");
const { listRepoFiles } = await lib("git.mjs");
const { taskRunner } = await lib("run.mjs");
const { sections } = await lib("markdown.mjs");
after(cleanup);

const M = "docs/plan/milestones/M1.md";
const BRIEF = "docs/plan/briefs/M1-problem.md";
const ID = "T-M1-01";
const SECTIONS = { who: "Who it is for", job: "Job story", outcome: "Outcome signal", risks: "The four risks", out: "Out of scope" };

/** A brief with the given headings (all five by default). */
const brief = (skip = []) => `# M1 — problem brief\n\n${Object.entries(SECTIONS).filter(([k]) => !skip.includes(k)).map(([, h]) => `## ${h}\n\nA line for ${h}.\n`).join("\n")}`;

/** The milestone file: frontmatter lines in `front` (after the status), body after the title. */
const milestoneText = ({ status = "planned", front = "", body = "## Goal\n\ntest\n" } = {}) => `---\nid: M1\ntitle: milestone M1\nstatus: ${status}\n${front}cards:\n  - ${ID}\n---\n\n# M1\n\n${body}`;

/** A card file with extra frontmatter lines and a body after the title. */
const cardText = ({ touch = ["docs/x.md"], front = "", body = "" } = {}) =>
  `---\nid: ${ID}\nmilestone: M1\ntitle: card\nsize: M\nrole: implementer\n${front}touch:\n${touch.map((t) => `  - ${t}`).join("\n")}\n---\n\n# ${ID}\n\n${body}## Done when\n\n- \`true\`\n`;

const load = (p) => plan.loadPlan(p.root, p.config);
const findings = (p) => lint.lintPlan(load(p), [ID], lint.lintIo(p.root)).findings.filter((f) => f.id === ID);

async function project({ milestone = milestoneText(), card = cardText(), files = {} } = {}) {
  const p = await planRepo({ cards: [{ id: ID }], files });
  write(p.root, M, milestone);
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, card);
  return p;
}

test("SDLC-AC-01 brief: a missing file, a missing heading and a complete brief are told apart by the plan check", async () => {
  const p = await project({ milestone: milestoneText({ front: `brief: ${BRIEF}\n` }) });
  assert.ok(load(p).issues.some((i) => i.includes(BRIEF) && i.includes("does not exist")), load(p).issues.join("\n"));
  write(p.root, BRIEF, brief(["outcome"]));
  const missing = load(p).issues.filter((i) => i.includes(BRIEF));
  assert.equal(missing.length, 1, missing.join("\n"));
  assert.ok(missing[0].includes("Outcome signal"), missing[0]);
  write(p.root, BRIEF, brief());
  assert.deepEqual(load(p).issues, []);
  // the Thai headings count too, and a path outside the brief folder is an issue of its own
  write(p.root, BRIEF, Object.values(plan.BRIEF_HEADINGS).map((h) => `## ${h.th}\n\nบรรทัด\n`).join("\n"));
  assert.deepEqual(load(p).issues, []);
  write(p.root, M, milestoneText({ front: "brief: docs/specs/x.md\n" }));
  assert.ok(load(p).issues.some((i) => i.includes("docs/specs/x.md") && i.includes("not under docs/plan/briefs/")), load(p).issues.join("\n"));
});

test("SDLC-AC-02 brief-missing: a planned milestone without brief: gets one warning, with a brief none", async () => {
  const p = await project();
  const rules = () => findings(p).filter((f) => f.rule === "brief-missing");
  assert.equal(rules().length, 1);
  assert.equal(rules()[0].level, "warn");
  assert.ok(rules()[0].message.includes("M1") && rules()[0].message.includes("brief:"), rules()[0].message);
  write(p.root, M, milestoneText({ front: `brief: ${BRIEF}\n` }));
  write(p.root, BRIEF, brief());
  assert.deepEqual(rules(), []);
  write(p.root, M, milestoneText({ status: "done" }));
  assert.deepEqual(rules(), [], "a done milestone is not linted");
});

test("SDLC-AC-03 discovery: a touch outside docs/**, a missing output and an unknown kind are plan issues", async () => {
  const p = await project({ card: cardText({ touch: ["docs/x.md", "src/a.js"], front: "kind: discovery\noutput:\n  - docs/x.md\n" }) });
  const only = (word) => load(p).issues.filter((i) => i.includes(word));
  assert.equal(only("src/a.js").length, 1, load(p).issues.join("\n"));
  assert.equal(only("docs/x.md").length, 0);
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, cardText({ front: "kind: discovery\n" }));
  assert.ok(only("output").length === 1 && only("output")[0].includes(ID), load(p).issues.join("\n"));
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, cardText({ front: "kind: spike\n" }));
  assert.ok(only("kind").some((i) => i.includes("build, discovery")), load(p).issues.join("\n"));
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, cardText({ front: "kind: discovery\noutput:\n  - docs/x.md\n" }));
  assert.deepEqual(load(p).issues, []);
  assert.equal(load(p).cards.get(ID).kind, "discovery");
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, cardText({ touch: ["src/a.js"] }));
  assert.equal(load(p).cards.get(ID).kind, "build", "build is the default and may touch anything");
  assert.deepEqual(load(p).issues, []);
});

test("SDLC-AC-04 verify: an empty or missing output file fails a discovery card with one line per file, and passes once written", async () => {
  const front = "kind: discovery\noutput:\n  - docs/x.md\n  - docs/y.md\n";
  const p = await project({
    milestone: milestoneText({ status: "active" }),
    card: cardText({ touch: ["docs/x.md", "docs/y.md"], front }).replace("`true`", "`node scripts/run.mjs`"),
    files: { "scripts/run.mjs": 'import { existsSync, mkdirSync, writeFileSync } from "node:fs";\nmkdirSync("docs", { recursive: true });\nif (!existsSync("docs/x.md")) writeFileSync("docs/x.md", "");\n' },
  });
  const lines = [];
  const ctx = () => fakeCtx(p.root, p.config, { run: taskRunner(p.root), log: (l) => lines.push(l) });
  task.startCard(fakeCtx(p.root, p.config), ID);
  const failed = await task.verifyCard(ctx(), ID);
  assert.equal(failed.status, "failed");
  assert.equal(failed.verified.commands[0].exit, 0, "the commands still ran and are recorded");
  assert.deepEqual(failed.verified.output, [{ file: "docs/x.md", problem: "empty" }, { file: "docs/y.md", problem: "missing" }]);
  assert.ok(lines.includes("  ✗ output docs/x.md is empty — a discovery card writes the files it names in output:"), lines.join("\n"));
  assert.ok(lines.some((l) => l.includes("output docs/y.md is missing")), lines.join("\n"));
  write(p.root, "docs/x.md", "Found: nobody asked for it.\n");
  write(p.root, "docs/y.md", "Notes.\n");
  const passed = await task.verifyCard(ctx(), ID);
  assert.equal(passed.status, "done", lines.join("\n"));
  assert.equal(passed.verified.output, undefined);
  assert.equal(existsSync(join(p.root, "docs/y.md")), true);
});

test("SDLC-AC-13 risk-trigger: an item under ## Risks without Trigger: is warned about with its start, one with it is not", async () => {
  const risks = "## Risks\n\n- **Slow disks.** Trigger: a verify takes twice as long.\n  What we do: split the card.\n- **The owner changes his mind and the cards drift away from what he wants after Go**\n- **Second.** Trigger: x. What we do: y.\n";
  const p = await project({ milestone: milestoneText({ body: `## Goal\n\ntest\n\n${risks}` }) });
  const hits = findings(p).filter((f) => f.rule === "risk-trigger");
  assert.equal(hits.length, 1, JSON.stringify(hits));
  assert.equal(hits[0].level, "warn");
  assert.ok(hits[0].message.includes("The owner changes his mind and the cards drift away from w…"), hits[0].message);
  assert.ok(!hits[0].message.includes("Slow disks"));
  write(p.root, M, milestoneText({ body: "## Goal\n\ntest\n\n## ความเสี่ยง\n\n- ดิสก์ช้า สัญญาณเตือน: verify นานขึ้นเท่าตัว สิ่งที่ทำ: แยกการ์ด\n" }));
  assert.deepEqual(findings(p).filter((f) => f.rule === "risk-trigger"), []);
});

test("SDLC-AC-14 report: the outcome-signal line follows What the owner can see and a done discovery card is listed with its outcome", async () => {
  const p = await project({
    milestone: milestoneText({ front: `brief: ${BRIEF}\n` }),
    card: cardText({ front: "kind: discovery\noutput:\n  - docs/x.md\n", body: "## Outcome\n\ndo not build: no user asked\n\nMore words after the first line.\n\n" }),
    files: { [BRIEF]: brief().replace("A line for Outcome signal.", "Three owners finish a card without help.") },
  });
  write(p.root, "docs/plan/evidence/T-M1-01.json", { id: ID, milestone: "M1", status: "done", attempts: 1, verified: { at: "2026-01-01T00:00:00.000Z", pass: true } });
  commitAll(p.root, "evidence");
  const md = renderReport({ plan: load(p), files: listRepoFiles(p.root), read: (f) => readFileSync(join(p.root, f), "utf8") }, "M1");
  const at = (s) => md.indexOf(s);
  assert.ok(at("## What the owner can see") >= 0 && at("Outcome signal: Three owners finish a card without help.") > at("## What the owner can see"), md);
  assert.ok(at("Outcome signal: Three owners") < at("## Cards"), md);
  assert.ok(md.includes(`- ${ID} card (✓ passed) — do not build: no user asked`), md);
  assert.ok(!md.includes("More words"), md);
  // without a brief or a discovery card the report has neither
  write(p.root, M, milestoneText());
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, cardText());
  const plain = renderReport({ plan: load(p), files: listRepoFiles(p.root), read: (f) => readFileSync(join(p.root, f), "utf8") }, "M1");
  assert.ok(!plain.includes("Outcome signal:") && !plain.includes("Discovery cards:"), plain);
});

test("SDLC-AC-15 templates: the brief template has every heading and the milestone templates ask for a trigger, in each document language", () => {
  const read = (lang, rel) => readFileSync(join(REPO, "kit", "tools-saf", "templates", lang, rel), "utf8").replace(/\r\n/g, "\n");
  assert.deepEqual(LANGUAGES.sort(), Object.keys(plan.RISK_TRIGGER).sort(), "every document language has its trigger word");
  for (const lang of LANGUAGES) {
    const text = read(lang, "docs/plan/briefs/_template.md");
    const heads = text.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.slice(3).trim());
    for (const [key, names] of Object.entries(plan.BRIEF_HEADINGS)) assert.ok(heads.includes(names[lang]), `${lang} brief template lacks the ${key} heading "${names[lang]}"`);
    for (const m of ["M0", "M1"]) {
      const raw = read(lang, `docs/plan/milestones/${m}.md`);
      const risks = { sections: new Map([...sections(raw)].map(([k, lines]) => [k, lines.map((l) => l.text).join("\n")])) };
      const items = plan.riskItems(risks);
      assert.ok(items.length && items.every(plan.hasRiskTrigger), `${lang} ${m} template: every risk item names a trigger`);
    }
  }
});

// folded review-backlog rows that touch files of this card
test("B-093 every lock file that is always allowed is in the .gitignore lines setup writes", async () => {
  const { GITIGNORE_LINES } = await lib("generate.mjs");
  const { alwaysAllowed } = await lib("plan.mjs");
  const locks = alwaysAllowed({}).filter((g) => g.endsWith(".lock"));
  assert.ok(locks.length >= 3, locks.join(", "));
  assert.deepEqual(locks.filter((l) => !GITIGNORE_LINES.includes(l)), []);
});

test("B-152 a file outside touch that dont_touch also forbids is counted once", async () => {
  const p = await planRepo({ cards: [{ id: ID, touch: ["src/a.js"], dontTouch: ["docs/**"] }] });
  task.startCard(fakeCtx(p.root, p.config), ID);
  write(p.root, "docs/z.md", "x\n");
  const lines = [];
  await task.verifyCard(fakeCtx(p.root, p.config, { log: (l) => lines.push(l) }), ID);
  assert.ok(lines.some((l) => l.includes("1 file(s) already count against the card")), lines.join("\n"));
});

test("B-153 the evidence page says commit is and commits are for the plan-only files", async () => {
  const { TEXT } = await lib("text.mjs");
  assert.equal(TEXT.en.viewer.ignoredReason["plan-only"](["abc1234"]), "commit abc1234 is not this card's");
  assert.equal(TEXT.en.viewer.ignoredReason["plan-only"](["abc1234", "def5678"]), "commits abc1234, def5678 are not this card's");
});
