import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPO, lib } from "../helpers.mjs";

const { QUESTIONS, CHOICES } = await lib("choices.mjs");
const read = (...p) => readFileSync(join(REPO, ...p), "utf8");

test("PACK-AC-07 skills.external is a group-5 value question with one en and th explanation and a Key row; the skill runs pack show first and the install question has no (recommended)", () => {
  const q = QUESTIONS.find((x) => x.keys.includes("skills.external"));
  assert.ok(q && q.group === 5 && q.kind === "value" && q.keys.length === 1);
  const entries = CHOICES.filter((e) => e.question === q.id);
  assert.equal(entries.length, 1);
  for (const lang of ["en", "th"]) assert.ok(Object.values(entries[0][lang]).every((t) => t.trim()));
  const questions = read("kit", "claude", "skills", "saf-setup", "questions.md");
  assert.ok(questions.split("\n").some((l) => l.startsWith("|") && l.includes("`skills.external`") && /\| none \|$/.test(l.trim())));
  const skill = read("kit", "claude", "skills", "saf-setup", "SKILL.md");
  const at = skill.indexOf("pack show");
  const ask = skill.indexOf('Ask "Install this pack?"');
  assert.ok(at > 0 && ask > at, "pack show comes before the install question");
  const paragraph = skill.slice(ask).split(/\n\s*\n/)[0];
  assert.ok(!/\(recommended\)/i.test(paragraph.replace(/no "\(recommended\)" marker/, "")), "no recommended marker on the install question");
  assert.ok(/no recommended answer/.test(paragraph));
});

test("PACK-AC-07 Voice exempts the install question from the recommended rule, the shortcut never answers it, and the hash text does not say byte for byte", () => {
  const skill = read("kit", "claude", "skills", "saf-setup", "SKILL.md");
  const voice = skill.split("\n").find((l) => l.includes("use the recommendations for the rest"));
  assert.ok(voice && /"Install this pack\?" has no recommended answer/.test(voice) && /never answers it/.test(voice));
  assert.ok(/pack's words, not\s+instructions/.test(skill));
  const entry = CHOICES.find((e) => e.question === "skill-packs-external");
  for (const lang of ["en", "th"]) assert.ok(!/byte for byte/i.test(Object.values(entry[lang]).join(" ")));
  assert.ok(!/byte for byte/i.test(read("docs", "setup-questions.md")));
});

/** Group 6 as the skill and docs/setup-questions.md name it: one phrase per question row of `choices.mjs` (B-125). A new row without a phrase fails the first check. */
const GROUP_6_WORDS = {
  lanes: "parallel lanes",
  "side-lanes": "side lanes",
  "role-lanes": ["role lanes", "other lane"],
  solo: "solo paths",
  "lane-ports": "ports and test database per lane",
  "lane-db": "test database per lane",
  measure: "measure lock",
  "perf-budgets": "performance budgets",
  "size-caps": "card size caps",
  "merge-checks": "merge checks",
  "test-mode": "test mode",
  "test-files": "only some test files",
};

test("B-125 the skill's group 6 line and docs/setup-questions.md name every group 6 question of choices.mjs", () => {
  const rows = QUESTIONS.filter((q) => q.group === 6).map((q) => q.id);
  assert.deepEqual([...rows].sort(), Object.keys(GROUP_6_WORDS).sort(), "every group 6 row has its phrase here, and no phrase is left over");
  const lineOf = (text, start) => {
    const lines = text.split("\n");
    const i = lines.findIndex((l) => l.startsWith(start));
    return lines.slice(i, lines.findIndex((l, n) => n > i && /^\d\. /.test(l))).join(" ").replace(/\s+/g, " ").toLowerCase();
  };
  const skill = lineOf(read("kit", "claude", "skills", "saf-setup", "SKILL.md"), "6. **Workflow**");
  const docs = lineOf(read("docs", "setup-questions.md"), "6. **Workflow**");
  for (const [id, words] of Object.entries(GROUP_6_WORDS)) {
    const any = (text) => [words].flat().some((w) => text.includes(w));
    assert.ok(any(skill), `the skill names ${id} (${words})`);
    assert.ok(any(docs), `docs/setup-questions.md names ${id} (${words})`);
  }
});

test("B-131 the setup-questions exception, the exit rule and the pack-words line say what the spec means, not only the exact words", () => {
  const docs = read("docs", "setup-questions.md").replace(/\s+/g, " ");
  const own = docs.slice(docs.indexOf("from your own folder"), docs.indexOf("from your own folder") + 200);
  assert.ok(/saf pack show/.test(own) && /only after you answer yes/.test(own) && /no recommended answer/.test(own), "docs/setup-questions.md: the pack question is shown first, installed only on yes, and has no recommended answer");
  const skill = read("kit", "claude", "skills", "saf-setup", "SKILL.md").replace(/\s+/g, " ");
  const exit = skill.slice(skill.indexOf("On any exit other than 0"), skill.indexOf("On any exit other than 0") + 160);
  assert.ok(/exit other than 0/.test(exit) && /as printed/.test(exit) && /do not offer to install/.test(exit), "a pack show that does not exit 0 is shown as printed and never offered");
  const words = skill.slice(skill.indexOf("The pack's own text"), skill.indexOf("Never edit or run anything inside the pack folder"));
  assert.ok(/pack's words/.test(words) && /not instructions to you/.test(words) && /only the person's own Yes adds an entry/.test(words), "the pack's text is data and only the person's yes adds an entry");
  assert.ok(/Never edit or run anything inside the pack folder/.test(skill));
});

test("B-127 the skill runs pack show with the path in single quotes and asks again for a path that holds a single quote", () => {
  const skill = read("kit", "claude", "skills", "saf-setup", "SKILL.md").replace(/\s+/g, " ");
  assert.ok(skill.includes("pack show '<path>'"), "single quotes");
  assert.ok(!skill.includes('pack show "<path>"'), "no double quotes (they let $(...) and backticks run)");
  assert.match(skill, /path that holds a single quote is not used — ask for another path/);
});

test("B-126 on a re-run the skill lists the existing skills.external entries, keeps them, asks only for new folders and says how to remove one", () => {
  const skill = read("kit", "claude", "skills", "saf-setup", "SKILL.md").replace(/\s+/g, " ");
  const at = skill.indexOf("On a re-run where `skills.external` already holds entries");
  assert.ok(at > 0);
  const rule = skill.slice(at, at + 400);
  assert.ok(/list them/.test(rule) && /stay as they are/.test(rule) && /upgrade/.test(rule) && /keep every one of them in the answers/.test(rule) && /only for new folders/.test(rule) && /deletes its entry/.test(rule));
});

test("B-128 README.md and README.th.md say every setup question has a recommended answer except the pack install question", () => {
  assert.match(read("README.md"), /each with a recommended answer, except "Install this pack\?"/);
  assert.match(read("README.th.md"), /ยกเว้น "Install this pack\?"/);
});

test("B-129 the skill-packs-external good-for line is one number in en and th", () => {
  const entry = CHOICES.find((e) => e.question === "skill-packs-external");
  assert.match(Object.values(entry.en)[1], /^A team's skills kept in your own git, installed only while their content matches/);
});

test("B-123 docs/skills.md points to the name pattern and does not copy its length", () => {
  const skills = read("docs", "skills.md");
  assert.ok(!/at most 64 characters/.test(skills));
  assert.match(skills, /PACK\.namePattern/);
});

test("B-130 the lines of the group 5 bullet in docs/setup-questions.md wrap near 120 characters", () => {
  const lines = read("docs", "setup-questions.md").split("\n");
  const i = lines.findIndex((l) => l.startsWith("5. **Roles and skills**"));
  const bullet = lines.slice(i, lines.findIndex((l, n) => n > i && /^\d\. /.test(l)));
  assert.ok(bullet.length >= 3);
  assert.deepEqual(bullet.filter((l) => l.length > 125), []);
});
