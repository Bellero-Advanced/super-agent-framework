import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPO, gitRepo, lib } from "../helpers.mjs";

/** Docs and templates for several active milestones and the machine lane room (multi-milestone rule 24, machine-capacity rule 18). */
const { generate } = await lib("generate.mjs");
const { CHOICES } = await lib("choices.mjs");

const read = (p) => readFileSync(join(REPO, p), "utf8").replace(/\r\n/g, "\n");
const flat = (t) => t.replace(/\s+/g, " ");

const render = (language, workflow = {}) => {
  const root = gitRepo();
  generate(root, { stack: { packageManager: "npm" }, people: { docLanguage: language }, workflow }, { now: new Date("2026-01-02T00:00:00Z") });
  return (rel) => read2(root, rel);
};
const read2 = (root, rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

const FACTS = {
  en: [/several (milestones may be `active`|active milestones|milestones may be active|can be active)/i, /dont_touch/, /gate[^.]*main folder|main folder[^.]*gate/i],
  th: [/หลาย/, /dont_touch/, /(ประตู[^.]*โฟลเดอร์หลัก|โฟลเดอร์หลัก[^.]*ประตู)/],
};
const OLD = [/one active milestone at a time/i, /one `?active`? at a time/i, /\(one at a time\)/i, /`active` ได้ทีละอัน/, /\bone at a time\)\. The designer has written/];

test("MMS-AC-18 the plan READMEs, card lifecycle, designer and /saf templates name several active milestones, the dont_touch pairing and the gate waiting for the main folder; none says one active milestone at a time", () => {
  const files = [
    ["kit/tools-saf/templates/en/docs/plan/README.md", "en"],
    ["kit/tools-saf/templates/th/docs/plan/README.md", "th"],
    ["docs/card-lifecycle.md", "en"],
    ["kit/tools-saf/templates/agents/designer.md", "en"],
    ["kit/tools-saf/templates/en/commands/saf.md", "en"],
    ["kit/tools-saf/templates/th/commands/saf.md", "th"],
  ];
  for (const [f, lang] of files) {
    const text = flat(read(f));
    for (const re of FACTS[lang]) assert.match(text, re, `${f}: ${re}`);
    for (const re of OLD) assert.ok(!re.test(text), `${f}: still says ${re}`);
  }
  for (const f of ["docs/plan/README.md", ".claude/agents/designer.md", ".claude/commands/saf.md"]) {
    const text = flat(read(f));
    for (const re of OLD) assert.ok(!re.test(text), `${f}: still says ${re}`);
  }
});

test("MMS-AC-18 the plan README says the pick order, the shared caps, side card versus a second active milestone and the main-folder wait, in en and th", () => {
  for (const [f, words] of [
    ["kit/tools-saf/templates/en/docs/plan/README.md", [/round robin/, /shared/, /side card/, /refuses before any gate command/, /Go per milestone/]],
    ["kit/tools-saf/templates/th/docs/plan/README.md", [/วนเป็นรอบ/, /ใช้ร่วมกัน/, /สายข้าง/, /ไม่ยอมรันก่อนคำสั่งประตู/, /ทีละ milestone/]],
    ["kit/tools-saf/templates/en/commands/saf.md", [/round robin/, /caps shared/, /a side card only lends one card/]],
    ["kit/tools-saf/templates/th/commands/saf.md", [/วนเป็นรอบ/, /ใช้ร่วมกัน/, /การ์ดสายข้างแค่ยืม/]],
    ["docs/card-lifecycle.md", [/round robin/, /Second active milestone or side card/, /`MERGE_LOCK` is held/]],
  ]) {
    const text = flat(read(f));
    for (const re of words) assert.match(text, re, `${f}: ${re}`);
  }
});

test("MMS-AC-18 the rendered plan README (en, th) with default settings has the active-milestone text", () => {
  for (const lang of ["en", "th"]) {
    const get = render(lang);
    const text = flat(get("docs/plan/README.md"));
    for (const re of FACTS[lang]) assert.match(text, re, `${lang}: ${re}`);
  }
});

test("B-148 the plan README renders in all four lanes and measure combinations (en, th) with section numbers 1..n and no gap", () => {
  for (const lang of ["en", "th"]) {
    for (const worktrees of [true, false]) {
      for (const measure of [true, false]) {
        const text = render(lang, { worktrees, measure: { enabled: measure } })("docs/plan/README.md");
        const nums = [...text.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
        assert.ok(nums.length >= 5, `${lang} lanes ${worktrees} measure ${measure}: sections found`);
        assert.deepEqual(nums, nums.map((_, i) => i + 1), `${lang} lanes ${worktrees} measure ${measure}: ${nums}`);
        assert.equal(/^## .*\{\{|\{\{|\}\}/m.test(text), false, `${lang}: a placeholder is left`);
      }
    }
  }
});

test("B-043 the Thai plan README lanes line has no separator dot before (ไม่เกิน", () => {
  const text = read("kit/tools-saf/templates/th/docs/plan/README.md");
  assert.ok(!/·\s*\(ไม่เกิน/.test(text));
  assert.match(text, /saf\.config\.local\.json` \(ไม่เกิน `LANE_CEILING`/);
});

test("B-158 the /saf lane review-fail paragraph (en, th) says task:review … fail, not the usage line", () => {
  for (const f of ["kit/tools-saf/templates/en/commands/saf.md", "kit/tools-saf/templates/th/commands/saf.md"]) {
    const text = read(f);
    assert.ok(text.includes("`task:review … fail`"), f);
  }
});

test("B-154 card-lifecycle.md names the fail-fast file check in the verify step and the Owner approvals section", () => {
  const text = read("docs/card-lifecycle.md");
  assert.match(flat(text), /Some failures come before any command runs \(fail fast\)/);
  assert.match(flat(text), /before any command runs \(fail fast, like the file and size checks of the verify step\)/);
});

test("CAP-AC-10 the config reference, card lifecycle, plan README templates, setup skill and choices say what \"auto\" reads and that task:doctor shows it", () => {
  for (const f of ["docs/config-reference.md", "docs/card-lifecycle.md", "kit/tools-saf/templates/en/docs/plan/README.md", "kit/tools-saf/templates/th/docs/plan/README.md", "kit/claude/skills/saf-setup/SKILL.md", "kit/claude/skills/saf-setup/questions.md"]) {
    const text = flat(read(f));
    assert.match(text, /`?"?auto"?`?/, `${f}: auto`);
    assert.match(text, /CPU/, `${f}: CPU`);
    assert.match(text, /free memory|หน่วยความจำว่าง/, `${f}: memory`);
    assert.match(text, /free disk|ดิสก์ว่าง/, `${f}: disk`);
    assert.match(text, /task:doctor|taskDoctor/, `${f}: task:doctor`);
  }
  const auto = CHOICES.find((e) => e.question === "lanes" && e.values.includes("auto"));
  for (const lang of ["en", "th"]) {
    const words = Object.values(auto[lang]).join(" ");
    assert.match(words, /CPU/, `choices ${lang}: CPU`);
    assert.match(words, /auto|ตัวเลข|number|integer/i, `choices ${lang}`);
  }
  assert.match(Object.values(auto.en).join(" "), /CPU cores, free memory and free disk/);
});

test("CAP-AC-10 the setup skill recommends auto and this repository's saf.config.json uses it", () => {
  assert.match(flat(read("kit/claude/skills/saf-setup/SKILL.md")), /recommend `auto`/);
  assert.match(flat(read("kit/claude/skills/saf-setup/questions.md")), /on with `auto` for standard\/strict/);
  assert.equal(JSON.parse(read("saf.config.json")).workflow.lanes.code, "auto");
});

test("CAP-AC-10 a project with lanes.code auto gets the README words auto — from this machine (en, th)", () => {
  for (const lang of ["en", "th"]) {
    const text = render(lang, { lanes: { code: "auto", main: 1 } })("docs/plan/README.md");
    assert.match(text, /auto — (from this machine|คำนวณจากเครื่องนี้)/, lang);
  }
});
