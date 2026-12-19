import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, lib, planRepo, write } from "../helpers.mjs";

const { REVIEW_PAGES, renderReviewPage, parseReviewFile, PAGE_LIMITS } = await lib("design.mjs");
after(cleanup);

const bin = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const AXES = REVIEW_PAGES.ux.axes;
const PNG = "docs/design/mocks/T-M1-01/a/390.png";
const PNG2 = "docs/design/mocks/T-M1-01/a/1280.png";

const row = (axis, result = "pass", words = "fine") => `| ${axis} | ${result} | ${words} |`;
const table = (over = {}) => ["| axis | result | words |", "|---|---|---|", ...AXES.map((a) => row(a, over[a]?.[0], over[a]?.[1]))].join("\n");
function file({ card = "T-M1-01", kind = "ux", subject = "mock", verdict = "pass", axes = table(), images = `- ${PNG} — narrow\n- ${PNG2} — wide`, findings = "- severity 1 · label is low contrast" } = {}) {
  return `---\ncard: ${card}\nkind: ${kind}\nsubject: ${subject}\nverdict: ${verdict}\n---\n\n# review\n\n## Axes\n\n${axes}\n\n## Images\n\n${images}\n\n## Findings\n\n${findings}\n`;
}
async function project() {
  const { root } = await planRepo({ cards: [{ id: "T-M1-01" }] });
  write(root, PNG, "png");
  write(root, PNG2, "png");
  return root;
}
const page = (root, rel) => spawnSync(process.execPath, [bin, "task", "page", rel], { cwd: root, encoding: "utf8" });
const htmlFiles = (root) => readdirSync(join(root, "docs/design/reviews")).filter((f) => f.endsWith(".html"));

test("UXL-AC-07 a valid ux review becomes one escaped page with relative images side by side, same bytes twice", async () => {
  const root = await project();
  const rel = "docs/design/reviews/T-M1-01.md";
  write(root, rel, file({ axes: table({ heuristics: ["pass", "<script>alert(1)</script> & more"] }) }));
  const a = page(root, rel);
  assert.equal(a.status, 0, a.stderr);
  const out = join(root, "docs/design/reviews/T-M1-01.html");
  const first = readFileSync(out);
  const html = first.toString("utf8");
  assert.ok(!/<script/i.test(html));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more"));
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
  assert.ok(html.indexOf("Verdict") < html.indexOf("<table"), "verdict comes before the axes table");
  assert.ok(html.indexOf("<table") < html.indexOf("<figure"), "axes before images");
  assert.ok(html.indexOf("<figure") < html.indexOf("label is low contrast"), "images before findings");
  assert.ok(html.includes('src="../mocks/T-M1-01/a/390.png"'));
  assert.ok(!/src="(https?:|file:|\/)/.test(html));
  assert.equal((html.match(/<img /g) ?? []).length, 2);
  const groups = html.match(/<div class="groups">([\s\S]*?)<\/div>\s*<\/section>/)?.[1] ?? "";
  assert.equal((groups.match(/<figure>/g) ?? []).length, 2, "both caption figures sit in one side-by-side container");
  assert.ok(html.includes(".groups{display:flex;flex-wrap:wrap"));
  assert.ok(!/\r/.test(html));
  const th = renderReviewPage(parseReviewFile(readFileSync(join(root, rel), "utf8"), rel, { dir: "docs/design/reviews" }).review, "th");
  assert.ok(th.includes('<html lang="th">') && th.includes("ผลสรุป") && th.includes("ดีไซน์ซิสเต็ม"));
  const b = page(root, rel);
  assert.equal(b.status, 0);
  assert.ok(first.equals(readFileSync(out)), "same file, same bytes");
});

test("UXL-AC-08 each bad review file is refused with its own line and writes no page", async () => {
  const root = await project();
  const cases = {
    "kind.md": [file({ kind: "nope" }), /unknown kind "nope"/],
    "card.md": [file({ card: "T-X-99" }), /unknown card "T-X-99"/],
    "missing.md": [file({ axes: table().split("\n").filter((l) => !l.includes("| states |")).join("\n") }), /axis "states" is missing/],
    "extra.md": [file({ axes: `${table()}\n${row("beauty")}` }), /axis "beauty" is not an axis of kind ux/],
    "repeat.md": [file({ axes: `${table()}\n${row("states")}` }), /axis "states" is repeated/],
    "result.md": [file({ axes: table({ states: ["maybe", "x"] }) }), /result must be pass or fail, not "maybe"/],
    "http.md": [file({ images: "- https://x/y.png — remote" }), /has a scheme/],
    "data.md": [file({ images: "- data:image/png;base64,AAAA — inline" }), /has a scheme/],
    "abs.md": [file({ images: "- /etc/passwd — abs" }), /relative path inside the project/],
    "outside.md": [file({ images: "- ../../outside.png — out" }), /leaves the project/],
    "nofile.md": [file({ images: "- docs/none.png — gone" }), /names no file/],
    "words.md": [file({ axes: table({ states: ["pass", Array(PAGE_LIMITS.words + 1).fill("w").join(" ")] }) }), /words — at most/],
    "sev.md": [file({ findings: "- severity 9 · huge" }), /severity 9 is out of range/],
    "verdict.md": [file({ verdict: "pass", axes: table({ states: ["fail", "no"] }) }), /verdict is pass but .* give fail/],
  };
  for (const [name, [text]] of Object.entries(cases)) write(root, `docs/design/reviews/${name}`, text);
  for (const [name, [, re]] of Object.entries(cases)) {
    const r = page(root, `docs/design/reviews/${name}`);
    assert.equal(r.status, 1, `${name}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, re, name);
  }
  assert.deepEqual(htmlFiles(root), []);
});

test("UXL-AC-09 an extra kind in a test-only pages table renders with its own axes and labels, no other code changes", () => {
  const pages = { ...REVIEW_PAGES, art: { axes: ["style", "palette"], kindLabel: { en: "Art review" }, labels: { en: { style: "Style fits", palette: "Palette fits" } }, blocking: 2, maxSeverity: 2 } };
  const text = `---\ncard: T-M1-01\nkind: art\nsubject: build\nverdict: pass\n---\n\n## Axes\n\n| axis | result | words |\n|---|---|---|\n| style | pass | ok |\n| palette | pass | ok |\n\n## Images\n\nnone\n\n## Findings\n\nnone\n`;
  const r = parseReviewFile(text, "r.md", { pages, cards: new Set(["T-M1-01"]) });
  assert.ok(r.review, JSON.stringify(r.problems));
  const html = renderReviewPage(r.review, "en", pages);
  assert.ok(html.includes("Style fits") && html.includes("Palette fits") && html.includes("Art review"));
  assert.ok(!html.includes("Heuristics"));
  assert.ok(parseReviewFile(text.replace("kind: art", "kind: ux"), "r.md", { cards: new Set(["T-M1-01"]) }).problems, "ux still needs its own axes");
});

test("UXL-AC-08 a symlink image outside the project, a symlinked target page and an unreadable .md are refused in one line", async () => {
  const root = await project();
  const outside = join(root, "..", `outside-${process.pid}.png`);
  write(join(root, ".."), `outside-${process.pid}.png`, "x");
  let linked = true;
  try {
    symlinkSync(outside, join(root, "docs/design/mocks/T-M1-01/a/link.png"));
    symlinkSync(join(root, "docs/plan/README.md"), join(root, "docs/design/reviews/L.html"));
  } catch {
    linked = false; // no symlink right on this machine
  }
  if (linked) {
    write(root, "docs/design/reviews/img.md", file({ images: "- docs/design/mocks/T-M1-01/a/link.png — sneaky" }));
    const a = page(root, "docs/design/reviews/img.md");
    assert.equal(a.status, 1);
    assert.match(a.stderr, /names no file/);
    write(root, "docs/design/reviews/L.md", file());
    const b = page(root, "docs/design/reviews/L.md");
    assert.equal(b.status, 1);
    assert.match(b.stderr, /not a plain file/);
    assert.ok(!readFileSync(join(root, "docs/plan/README.md"), "utf8").includes("<!DOCTYPE"));
  }
  mkdirSync(join(root, "docs/design/reviews/dir.md"), { recursive: true });
  const c = page(root, "docs/design/reviews/dir.md");
  assert.equal(c.status, 2);
  assert.match(c.stderr, /cannot be read/);
  assert.ok(!/\n\s+at /.test(c.stderr), "no stack trace");
  rmSync(outside, { force: true });
});

test("B-163 reports verdict mismatch alongside a malformed image entry", () => {
  const result = parseReviewFile(file({ axes: table({ states: ["fail", "broken"] }), images: "broken line" }), "review.md");
  assert.match(result.problems.join("\n"), /an image is/);
  assert.match(result.problems.join("\n"), /verdict is pass but .* give fail/);
});

test("B-163 checks axis row order and requires explicit Images and Findings sections", () => {
  const original = table().split("\n");
  [original[2], original[3]] = [original[3], original[2]];
  const result = parseReviewFile(file({ axes: original.join("\n") }).replace(/## Images[\s\S]*$/, ""), "review.md");
  const problems = (result.problems ?? []).join("\n");
  assert.match(problems, /axis "heuristics" is out of order/);
  assert.match(problems, /no ## Images section/);
  assert.match(problems, /no ## Findings section/);
});

test("B-163 localizes the fallback name of the review file", () => {
  const { review } = parseReviewFile(file());
  assert.match(renderReviewPage(review, "th"), /ไฟล์รีวิว/);
  assert.doesNotMatch(renderReviewPage(review, "th"), /the review file/);
});
