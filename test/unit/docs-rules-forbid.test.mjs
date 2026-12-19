import assert from "node:assert/strict";
import { test } from "node:test";
import { lib } from "../helpers.mjs";

const { runDocsCheck } = await lib("docs.mjs");
const { resolveConfig } = await lib("config.mjs");

const CONFIG = resolveConfig({ version: 1, stack: { packageManager: "none" } });
const RULES = "tools/saf-local/docs-rules.json";
function docs(files) {
  const all = { "CLAUDE.md": "# x\n`claude --model claude-opus-5-5`\n", ...files };
  const r = runDocsCheck({ files: Object.keys(all), read: (f) => all[f], exists: (f) => f in all, scripts: {}, config: CONFIG });
  return r.issues.map((i) => `${i.file}: ${i.message}`).filter((i) => !/missing agent for enabled role|required by SAF/.test(i));
}

test("EXT-AC-11 mustNotContain fails docs:check naming the file and each forbidden text it holds, CRLF included; an entry with neither list is one issue", () => {
  const rules = JSON.stringify([
    { file: "docs/a.md", mustNotContain: ["more than 40 links"] },
    { file: "docs/b.md", mustContain: ["keep"], mustNotContain: ["two or three"] },
  ]);
  const found = docs({ [RULES]: rules, "docs/a.md": "# a\r\n\r\nmore than 40\r\nlinks\n", "docs/b.md": "# b\n\nkeep two or three\n" });
  assert.deepEqual(found.filter((i) => /must not/.test(i)), ['docs/b.md: contains the text that must not be there "two or three"']);
  const first = docs({ [RULES]: JSON.stringify([{ file: "docs/a.md", mustNotContain: ["more than 40 links"] }]), "docs/a.md": "# a\r\n\r\nmore than 40 links\r\n" });
  assert.deepEqual(first, ['docs/a.md: contains the text that must not be there "more than 40 links"']);
  const only = docs({ [RULES]: JSON.stringify([{ file: "nope.md", mustNotContain: ["x"] }]) });
  assert.match(only.join("\n"), /nope\.md: named in .* its forbidden text was not checked/);
  const crlf = docs({ [RULES]: JSON.stringify([{ file: "docs/a.md", mustNotContain: ["more than 40\nlinks"] }]), "docs/a.md": "# a\r\n\r\nmore than 40\r\nlinks\n" });
  assert.deepEqual(crlf, ['docs/a.md: contains the text that must not be there "more than 40\nlinks"']);
  assert.deepEqual(docs({ [RULES]: rules, "docs/a.md": "# a\n\nmore than 40 links\n", "docs/b.md": "# b\n\nkeep two or three\n" }).sort(), [
    'docs/a.md: contains the text that must not be there "more than 40 links"',
    'docs/b.md: contains the text that must not be there "two or three"',
  ]);
  assert.deepEqual(docs({ [RULES]: rules, "docs/a.md": "# a\n", "docs/b.md": "# b\n\nkeep\n" }), []);
  const none = docs({ [RULES]: JSON.stringify([{ file: "docs/a.md" }]), "docs/a.md": "# a\n" });
  assert.equal(none.length, 1);
  assert.match(none[0], /^tools\/saf-local\/docs-rules\.json: \$\[0\]: needs mustContain or mustNotContain/);
  assert.equal(docs({ [RULES]: JSON.stringify([{ file: "docs/a.md", mustNotContain: [] }]), "docs/a.md": "# a\n" }).length, 1);
});
