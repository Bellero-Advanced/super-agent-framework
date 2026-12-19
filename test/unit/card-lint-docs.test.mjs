import assert from "node:assert/strict";
import { after, test } from "node:test";
import { cleanup, lib, planRepo, write } from "../helpers.mjs";

const lint = await lib("lint.mjs");
const { loadPlan } = await lib("plan.mjs");
after(cleanup);

const cardFile = (done) => `---\nid: T-M1-01\nmilestone: M1\ntitle: card\nsize: M\nrole: implementer\ndev_server: none\nspec: []\ntouch:\n  - "lib/thing.mjs"\ndont_touch:\n  - "docs/other.md"\nscenarios: []\n---\n\n# T-M1-01\n\n## Done when\n\n- ${done}\n`;

const FILES = {
  "lib/thing.mjs": "export const a = 1;\n",
  "CLAUDE.md": "uses thing.mjs\n",
  "docs/guide.md": "see thing.mjs\n",
  "docs/plan/notes/x.md": "thing.mjs\n",
  "docs/specs/thing.md": "thing.mjs\n",
  "CHANGELOG.md": "thing.mjs\n",
  "docs/other.md": "thing.mjs\n",
  "docs/unrelated.md": "nothing here\n",
  "test/helpers.mjs": 'import "../lib/thing.mjs";\n',
  "test/thing.test.mjs": 'import "../lib/thing.mjs";\n',
};

async function project(done = "`true`", files = FILES) {
  const made = await planRepo({ cards: [{ id: "T-M1-01" }], files });
  write(made.root, "docs/plan/tasks/M1/T-M1-01.md", cardFile(done));
  return lint.lintPlan(loadPlan(made.root, made.config), ["T-M1-01"], lint.lintIo(made.root));
}

const one = (r, rule) => r.findings.filter((f) => f.rule === rule);

test("LINT-AC-10 touch-docs: docs and test helpers that name a touched file are listed, agent-loaded first, and touch-tests stays tests only", async () => {
  const r = await project();
  const docs = one(r, "touch-docs");
  assert.equal(docs.length, 1);
  assert.equal(docs[0].level, "warn");
  assert.equal(docs[0].message, "these docs and test helpers name files this card changes — add them to touch if the change makes them wrong: CLAUDE.md, docs/guide.md, test/helpers.mjs");
  const tests = one(r, "touch-tests");
  assert.equal(tests.length, 1);
  assert.ok(tests[0].message.endsWith(": test/thing.test.mjs"), tests[0].message);
  assert.equal(r.errors, 0);
});

test("LINT-AC-11 touch-docs: the list is cut at LINT_LIMITS.listed and a lint ok mark silences it", async () => {
  const more = { ...FILES };
  for (let i = 0; i < 11; i++) more[`docs/more${String(i).padStart(2, "0")}.md`] = "thing.mjs\n";
  const f = one(await project("`true`", more), "touch-docs");
  assert.equal(f.length, 1);
  const list = f[0].message.split(": ").pop();
  const total = 3 + 11; // CLAUDE.md, docs/guide.md, test/helpers.mjs + eleven
  assert.equal(list.split(", ").length, lint.LINT_LIMITS.listed + 1);
  assert.ok(list.endsWith(`and ${total - lint.LINT_LIMITS.listed} more`), list);
  const marked = await project("`true` — lint ok: touch-docs: wording only", more);
  assert.equal(one(marked, "touch-docs").length, 0);
  assert.equal(one(marked, "lint-mark").length, 0);
  assert.equal(one(marked, "touch-tests").length, 1);
});
