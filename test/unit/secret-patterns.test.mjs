import { test } from "node:test";
import assert from "node:assert/strict";
import { SECRET_PATTERNS } from "../../kit/tools-saf/lib/secrets.mjs";

const kindsOf = (line) => SECRET_PATTERNS.filter(([, re]) => re.test(line)).map(([k]) => k);
const SK = "sk" + "-";
const body = "a".repeat(40);
const slug = "https://example.org/blog/ep" + "sk" + "-" + "some-long-hyphenated-article-title-about-scrum-and-more";

test("T-M6-13 a URL slug with sk- inside a word is not a key", () => {
  assert.deepEqual(kindsOf(slug), []);
  assert.deepEqual(kindsOf("see ab" + SK + "ant-" + body), []);
});

test("T-M6-13 an OpenAI key is still found at a boundary", () => {
  const key = SK + body;
  for (const line of ["OPENAI_API_KEY=" + key, '"' + key + '"', key, "x: " + key]) {
    assert.ok(kindsOf(line).includes("OpenAI key"), line.length + " chars");
  }
});

test("T-M6-13 an Anthropic key is still found at a boundary", () => {
  const key = SK + "ant-" + body;
  for (const line of ["ANTHROPIC_API_KEY=" + key, "'" + key + "'", key, "x: " + key]) {
    assert.ok(kindsOf(line).includes("Anthropic key"), line.length + " chars");
  }
});
