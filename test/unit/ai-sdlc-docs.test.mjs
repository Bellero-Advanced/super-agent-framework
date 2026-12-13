import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPO, lib } from "../helpers.mjs";

/** The life-cycle page (docs/specs/sdlc-artifacts.md rule 22, scenario SDLC-AC-17). */
const flow = await lib("flow.mjs");
const read = (rel) => readFileSync(join(REPO, rel), "utf8");
const PAGE = read("docs/ai-sdlc.md");
const rows = PAGE.split(/\r?\n/).filter((l) => /^\| /.test(l));
const URL = /\]\((https?:\/\/[^)\s]+)\)/g;

/** Rule 22: the phases in order, each with the SAF artifact or command that must be named in its row. */
const PHASES = [
  ["Brief", ["docs/plan/briefs/<M>.md"]],
  ["Spec", ["docs/specs/", "spec:matrix"]],
  ["Mocks", ["docs/design/mocks/", "task:mocks", "task:approve --pick"]],
  ["Cards", ["docs/plan/tasks/", "task:lint"]],
  ["Verify", ["task:verify", "docs/plan/evidence/"]],
  ["Reviews", ["task:review", "task:merge"]],
  ["Release", ["task:release", "task:verify <M>"]],
  ["Retro", ["task:retro", "task:report"]],
];

test("SDLC-AC-17 docs/ai-sdlc.md has one row per phase, in order, that names its SAF artifact or command and links a source", () => {
  const phaseRows = PHASES.map(([name]) => rows.find((l) => l.startsWith(`| ${name} |`)));
  PHASES.forEach(([name], i) => assert.ok(phaseRows[i], `a row for ${name}`));
  const at = phaseRows.map((r) => PAGE.indexOf(r));
  assert.deepEqual([...at].sort((a, b) => a - b), at, "the rows follow the order of the life cycle");
  PHASES.forEach(([name, names], i) => {
    for (const n of names) assert.ok(phaseRows[i].includes(n), `${name} names ${n}`);
    const sources = phaseRows[i].split(" | ").at(-1);
    assert.ok([...sources.matchAll(URL)].length >= 1, `${name} links at least one source`);
  });
});

test("SDLC-AC-17 the page names what SAF leaves out on purpose", () => {
  const out = PAGE.slice(PAGE.indexOf("## What SAF leaves out"));
  for (const word of ["Sprints", "story points", "velocity", "Deploy metrics"]) assert.ok(out.includes(word), word);
  assert.ok(PAGE.includes("## What SAF leaves out on purpose"));
});

test("SDLC-AC-17 every outside link of the page is one the research note lists, and every local link resolves", () => {
  const research = read("docs/plan/notes/M6-research.md");
  const urls = [...PAGE.matchAll(URL)].map((m) => m[1]);
  assert.ok(urls.length >= PHASES.length);
  for (const u of urls) assert.ok(research.includes(u.replace(/\/$/, "")), `${u} is in the research note`);
  for (const m of PAGE.matchAll(/\]\(([^)#\s]+\.md)(#[^)]*)?\)/g)) assert.ok(existsSync(join(REPO, "docs", m[1])), `${m[1]} exists`);
});

test("SDLC-AC-17 the page explains each flow metric by the name the report uses, and the report links to the page", () => {
  assert.ok(PAGE.includes("## Flow metrics"), "the anchor of FLOW_SOURCES_URL");
  const section = PAGE.slice(PAGE.indexOf("## Flow metrics"), PAGE.indexOf("## What SAF leaves out")).replaceAll("`", "");
  for (const key of flow.FLOW_METRIC_ORDER) {
    const { name, meaning } = flow.FLOW_METRICS[key].en;
    assert.ok(section.includes(`| ${name} | ${meaning} |`), `${name} with its meaning`);
  }
  assert.equal(flow.FLOW_SOURCES_URL, "https://github.com/Bellero-Advanced/super-agent-framework/blob/main/docs/ai-sdlc.md#flow-metrics");
});

test("SDLC-AC-17 the index has a row each for the AI-SDLC map and the retro notes, and the lifecycle page has the close section", () => {
  const index = read("docs/INDEX.md");
  assert.match(index, /^\| AI-SDLC map .*\(ai-sdlc\.md\)/m);
  assert.match(index, /^\| Retro notes .*docs\/plan\/retros\/<M>\.md/m);
  const life = read("docs/card-lifecycle.md");
  assert.match(life, /^## Milestone close: report and retro$/m);
  assert.ok(life.includes("task:retro") && life.includes("task:report"));
});
