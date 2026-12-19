import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, card, cleanup, commitAll, fakeCtx, lib, milestone, planRepo, write } from "../helpers.mjs";

const { briefOutcome, diskIo, loadPlan } = await lib("plan.mjs");
const { listRepoFiles } = await lib("git.mjs");
const { renderReport } = await lib("report.mjs");
const { renderEvidencePage } = await lib("viewer.mjs");
const { watchMilestone } = await lib("timegates.mjs");
const { approvalsPath, recordApproval } = await lib("approvals.mjs");
const BRIEF = "docs/plan/briefs/M1.md";
const MILESTONE = "docs/plan/milestones/M1.md";
const RELEASE = "docs/plan/releases.md";
const RELEASE_TEXT = "# Releases\n\n- v0.1.0 · 2026-12-01 · M1 · gate abcdef1 · from v0.0.0 · bump minor (Added)\n";
const NOW = () => new Date("2026-12-02T10:00:00Z");
const ID = "T-M1-01";
const read = (root, f) => readFileSync(join(root, f), "utf8");
const forms = ({ root, config }, mid = "M1") => {
  const plan = loadPlan(root, config);
  const input = { files: listRepoFiles(root), ...diskIo(root) };
  return [renderReport({ plan, ...input }, mid), renderEvidencePage(plan, mid, input)];
};
const includes = (pages, ...values) => {
  for (const page of pages) for (const value of values) assert.ok(page.includes(value), `missing: ${value}`);
};
const excludes = (pages, ...values) => {
  for (const page of pages) for (const value of values) assert.ok(!page.includes(value), `unexpected: ${value}`);
};
const outcomeGate = (root) => write(root, MILESTONE, milestone({ cards: [ID], brief: true }).replace("\n---\n", "\ngates:\n  - id: owner-outcome\n    text: did the outcome move?\n    after: release\n    outcome: true\n---\n"));
const project = (docLanguage = "en") => planRepo({ config: { people: { docLanguage }, stack: { packageManager: "npm" } }, cards: [{ id: ID }] });
after(cleanup);

test("PROD-AC-01 reports and watch use the first complete outcome paragraph", async () => {
  const p = await project();
  outcomeGate(p.root);
  const src = read(p.root, BRIEF).replace("## Outcome signal\n\nx", "## Outcome signal\n\n```md\nfenced sample\n```\n\nThe owner names the full signal\nand the evidence they need.\n\nLater paragraph.");
  write(p.root, BRIEF, src.replace(/\n/g, "\r\n"));
  write(p.root, RELEASE, RELEASE_TEXT);
  commitAll(p.root);
  execFileSync("git", ["tag", "-a", "v0.1.0", "-m", "release"], { cwd: p.root, env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-01T10:00:00Z" } });
  const watched = await watchMilestone(fakeCtx(p.root, p.config, { now: NOW }), "M1");
  assert.equal(watched.exit, 0, watched.errors.join("\n"));
  const cli = execFileSync(process.execPath, [join(REPO, "kit", "tools-saf", "bin", "saf.mjs"), "task", "report", "M1", "--html"], { cwd: p.root, encoding: "utf8" });
  assert.match(cli, /M1\.html/);
  const outputs = ["md", "html"].map((ext) => read(p.root, `docs/plan/reports/M1.${ext}`)).concat(watched.lines.join("\n"));
  includes(outputs, "The owner names the full signal and the evidence they need.");
  excludes(outputs, "Later paragraph.", "fenced sample");
});

test("PROD-AC-01 a new list item or heading ends the signal", () => {
  for (const boundary of ["+ Second item", "2. Second item", "### Heading", "# Heading"]) {
    assert.equal(briefOutcome(`## สัญญาณผลลัพธ์\n\n- First item\n  continues\n${boundary}\nTrailing text`), "First item continues");
  }
});

test("PROD-AC-02 localized template fields appear in both reports and HTML keeps source text inert", async () => {
  for (const [lang, labels] of Object.entries({
    en: ["Measurement", "Baseline", "Target", "Source", "Decision rule", "Unknown"],
    th: ["การวัดผล", "ค่าตั้งต้น", "เป้าหมาย", "แหล่งหลักฐาน", "เกณฑ์ตัดสินใจ", "ไม่ทราบ"],
  })) {
    const p = await project(lang);
    const src = read(REPO, `kit/tools-saf/templates/${lang}/${BRIEF.replace("M1.md", "_template.md")}`).replace(/\r\n/g, "\n");
    write(p.root, BRIEF, src.replace(new RegExp(`^- ${labels[1]}: .*$`, "m"), `- ${labels[1]}: <script> & "notes"`).replace(new RegExp(`^- ${labels[2]}: .*\n`, "m"), "- Other: ignore this entry\n"));
    const [md, html] = forms(p);
    includes([md, html], ...labels);
    includes([html], "&lt;script&gt; &amp; &quot;notes&quot;", "default-src 'none'");
    excludes([html], "<script>");
    excludes([md, html], "ignore this entry");
  }
});

test("PROD-AC-02 the offline product summary can wrap unbroken measurement text", async () => {
  const p = await project();
  const source = `https://example.invalid/${"a".repeat(1700)}`;
  write(p.root, BRIEF, `${read(p.root, BRIEF)}\n## Measurement\n\n- Source: ${source}\n`);
  const [, html] = forms(p);
  const summary = html.match(/<section class="product-summary">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(summary?.includes(source), "the full measurement is inside the wrapping section");
  assert.match(html, /\.product-summary\s*\{[^}]*overflow-wrap:\s*anywhere/);
});

test("PROD-AC-03 product summary includes only this milestone's promotions and each discovery outcome once", async () => {
  const p = await project();
  write(p.root, MILESTONE, milestone({ cards: [ID], sideCards: [ID], brief: true }));
  write(p.root, "docs/plan/milestones/M2.md", milestone({ id: "M2", status: "planned", cards: [], brief: false }));
  const discovery = card({ id: ID, title: "Try early", touch: ["docs/result.md"] }).replace("\n---\n", "\nkind: discovery\noutput: [docs/result.md]\n---\n");
  write(p.root, `docs/plan/tasks/M1/${ID}.md`, discovery + "\n## Outcome\n\nDistinct discovery result\nAnother physical line\n");
  const idea = (id, title) => `- ${id} · 2026-12-01 · open · ${title} · problem: p · who: w · signal: ${title} signal · source: -`;
  write(p.root, "docs/plan/ideas.md", ["<!-- ideas: append only -->", idea("I-001", "Chosen idea"), idea("I-002", "Open idea"), idea("I-003", "Other milestone idea"), "- I-001 → promoted · 2026-12-01 · M1 · said: first", "- I-003 → promoted · 2026-12-01 · M2 · said: other", ""].join("\n"));
  const outputs = forms(p);
  includes(outputs, "I-001", "Chosen idea signal", "Distinct discovery result");
  excludes(outputs, "I-002", "I-003", "Open idea", "Other milestone idea", "Another physical line");
  for (const page of outputs) assert.equal(page.split("Distinct discovery result").length, 2);
});

test("PROD-AC-04 delivery states and latest recorded outcomes have distinct next actions", async () => {
  const p = await project();
  includes(forms(p), "No outcome gate", "Plan an outcome check");
  outcomeGate(p.root);
  includes(forms(p), "Waiting for release", "Collect the baseline");
  write(p.root, RELEASE, RELEASE_TEXT);
  const waiting = forms(p);
  includes(waiting, "Awaiting the owner", "task:watch", "task:approve");
  excludes(waiting, "Check what to retain");
  for (const [pick, next] of [["moved", "Check what to retain"], ["not-moved", "Revisit the hypothesis"], ["unclear", "Seek more evidence"]]) {
    const said = `Owner evidence for ${pick}`;
    recordApproval(fakeCtx(p.root, p.config, { now: NOW }), "M1", { kinds: { outcome: pick }, said });
    const file = approvalsPath("M1");
    const before = read(p.root, file);
    includes(forms(p), "Owner outcome", pick, said, next);
    assert.equal(read(p.root, file), before);
    assert.equal(read(p.root, RELEASE), RELEASE_TEXT);
    const html = forms(p)[1];
    if (pick !== "moved") excludes([html], "Owner evidence for moved");
  }
});

test("PROD-AC-05 old, absent, missing, unsafe, unreadable and empty briefs have accurate reports", async () => {
  const p = await project();
  includes(forms(p), "Outcome signal: x");
  write(p.root, BRIEF, "## Outcome signal\n\n");
  includes(forms(p), "has no outcome signal");
  rmSync(join(p.root, BRIEF));
  includes(forms(p), "Brief file is missing");
  write(p.root, BRIEF, "## Outcome signal\n\nUnused reader\n");
  const plan = loadPlan(p.root, p.config);
  const broken = { files: listRepoFiles(p.root), read: () => { throw new Error("Unreadable"); } };
  includes([renderReport({ plan, ...broken }, "M1"), renderEvidencePage(plan, "M1", broken)], "Brief file cannot be read");
  write(p.root, MILESTONE, milestone({ cards: [ID], brief: true }).replace(BRIEF, "notes.md"));
  write(p.root, "notes.md", "## Outcome signal\n\nOutside brief data\n");
  excludes(forms(p), "Outside brief data", "Check what to retain");
  write(p.root, MILESTONE, milestone({ cards: [ID], brief: false }));
  includes(forms(p), "No brief is configured");
});

test("PROD-AC-05 reporting reads a valid ignored brief that watch can read", async () => {
  const p = await project();
  const ignored = "docs/plan/briefs/local.md";
  write(p.root, ".gitignore", `${read(p.root, ".gitignore")}\n${ignored}\n`);
  write(p.root, ignored, read(p.root, BRIEF).replace("## Outcome signal\n\nx", "## Outcome signal\n\nLocal evidence from the owner."));
  write(p.root, MILESTONE, milestone({ cards: [ID], brief: true }).replace(BRIEF, ignored));
  assert.ok(!listRepoFiles(p.root).includes(ignored), "the brief is omitted from the Git inventory");
  execFileSync(process.execPath, [join(REPO, "kit", "tools-saf", "bin", "saf.mjs"), "task", "report", "M1", "--html"], { cwd: p.root, encoding: "utf8" });
  includes(["md", "html"].map((ext) => read(p.root, `docs/plan/reports/M1.${ext}`)), "Local evidence from the owner.");
});

test("B-190 a malformed gate verification date is displayed safely", async () => {
  const p = await project();
  write(p.root, "docs/plan/evidence/M1.json", { kind: "milestone", id: "M1", verified: { at: "bad date", head: "abcd123", gates: [] } });
  const [md, html] = forms(p);
  includes([md], "?", "abcd123");
  includes([html], "bad date", "abcd123");
});
