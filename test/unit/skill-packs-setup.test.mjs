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
  const ask = skill.indexOf('"Install this pack?"');
  assert.ok(at > 0 && ask > at, "pack show comes before the install question");
  const paragraph = skill.slice(ask).split(/\n\s*\n/)[0];
  assert.ok(!/\(recommended\)/i.test(paragraph.replace(/no "\(recommended\)" marker/, "")), "no recommended marker on the install question");
  assert.ok(/no recommended answer/.test(paragraph));
});
