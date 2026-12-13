import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, lib, planRepo, tmp, write } from "../helpers.mjs";

const { MOCK_BRIEF_HEADINGS, MOCK_VIEWPORTS, DESIGN_DIRS, checkMocks } = await lib("design.mjs");
const { TASTE_LIMITS } = await lib("reviews.mjs");
after(cleanup);

const bin = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const CARD = "T-M1-01";
const MOCKS = `${DESIGN_DIRS.mocks}/${CARD}`;
const HTML = "<!doctype html><html><head><title>mock</title></head><body><p>hello</p></body></html>\n";
const BRIEF = `# Brief\n\n${MOCK_BRIEF_HEADINGS.map((h) => `## ${h}\n\ntext\n`).join("\n")}`;

/** A project with one card and the given option folders (name → index.html text, null = no file) plus a brief. */
async function project({ options = { a: HTML, b: HTML }, brief = BRIEF, config = {} } = {}) {
  const { root } = await planRepo({ cards: [{ id: CARD }], config });
  for (const [name, html] of Object.entries(options)) {
    if (html === null) mkdirSync(join(root, MOCKS, name), { recursive: true });
    else write(root, `${MOCKS}/${name}/index.html`, html);
  }
  if (brief !== null) write(root, `${MOCKS}/brief.md`, brief);
  return root;
}
const run = (root, args = [], env = {}) => spawnSync(process.execPath, [bin, "task", "mocks", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, ...env } });
const files = (dir) =>
  readdirSync(dir, { recursive: true })
    .map((f) => String(f).split("\\").join("/"))
    .filter((f) => statSync(join(dir, f)).isFile())
    .sort();
const pngs = (root) => files(root).filter((f) => f.endsWith(".png"));

/** A stand-in for the project's own Playwright: records launches, pages, requests and screenshots into a log outside the project. */
const STUB = `
const fs = require("fs");
const log = process.env.STUB_LOG;
const rec = (e) => fs.appendFileSync(log, JSON.stringify(e) + "\\n");
const failAt = Number(process.env.STUB_FAIL_SHOT || 0);
let shots = 0;
module.exports = { chromium: { async launch() {
  rec({ launch: true });
  if (process.env.STUB_FAIL) throw new Error("Executable doesn't exist at /nowhere/chrome");
  return {
    async newPage(opts) {
      rec({ page: opts && opts.viewport });
      let handler = null;
      return {
        async route(pattern, h) { rec({ route: pattern }); handler = h; },
        async goto(url) {
          rec({ goto: url });
          for (const u of ["https://cdn.example/x.css", "http://x.example/", "data:text/plain,hi", "file:///etc/passwd", url]) {
            await handler({ request: () => ({ url: () => u }), abort: async () => rec({ aborted: u }), continue: async () => rec({ continued: u }) });
          }
        },
        async screenshot(o) { rec({ shot: o.path, fullPage: o.fullPage }); if (++shots === failAt) throw new Error("screenshot failed"); fs.writeFileSync(o.path, "PNG"); },
        async close() {},
      };
    },
    async close() { rec({ closed: true }); },
  };
} } };
`;
const withStub = (root, name = "playwright") => {
  write(root, `node_modules/${name}/package.json`, { name, version: "0.0.0-stub", main: "index.js" });
  write(root, `node_modules/${name}/index.js`, STUB);
  return join(tmp("saf-stub-log-"), "log.jsonl");
};
const logOf = (log) => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

test("UXL-AC-02 two valid options exit 0 and print both options with the owner's pick command", async () => {
  const root = await project();
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /\ba\b[^\n]*index\.html/);
  assert.match(r.stdout, /\bb\b[^\n]*index\.html/);
  assert.match(r.stdout, new RegExp(`task[: ]approve (?:-- )?${CARD} --pick a --files ${MOCKS}/a/index\\.html --said "`));
  assert.match(r.stdout, new RegExp(`task[: ]approve (?:-- )?${CARD} --pick b --files ${MOCKS}/b/index\\.html --said "`));
  assert.deepEqual(pngs(root), []);
  assert.equal(checkMocks(root, CARD).options.length, 2);
});

test("UXL-AC-02 the pick command names every file of the option", async () => {
  const root = await project();
  write(root, `${MOCKS}/a/style.css`, "p{color:red}\n");
  write(root, `${MOCKS}/a/390.png`, "PNG");
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`--pick a --files ${MOCKS}/a/390.png,${MOCKS}/a/index.html,${MOCKS}/a/style.css --said`), r.stdout);
});

test("UXL-AC-02 each broken set exits 1 naming its problem and prints no pick command", async () => {
  const cases = [
    ["no folder", { options: {}, brief: null }, /no mock folder/i],
    ["one option", { options: { a: HTML } }, new RegExp(`1 option.*${TASTE_LIMITS.min}`, "i")],
    ["four options", { options: { a: HTML, b: HTML, c: HTML, d: HTML } }, new RegExp(`4 options.*${TASTE_LIMITS.max}`, "i")],
    ["no index.html", { options: { a: HTML, b: null } }, /\bb\b.*index\.html/],
    ["empty index.html", { options: { a: HTML, b: "  \n" } }, /\bb\b.*index\.html/],
    ["no brief", { brief: null }, /brief\.md/],
    ["a heading missing", { brief: BRIEF.replace(`## ${MOCK_BRIEF_HEADINGS[1]}`, "## Something else") }, new RegExp(`"## ${MOCK_BRIEF_HEADINGS[1]}"`)],
  ];
  for (const [name, setup, expected] of cases) {
    const root = await project(setup);
    const r = run(root, [CARD]);
    assert.equal(r.status, 1, `${name}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout + r.stderr, expected, name);
    assert.ok(!/--pick/.test(r.stdout), `${name}: no pick command`);
  }
});

test("UXL-AC-02 a missing or malformed card id is a usage error", async () => {
  const root = await project();
  for (const args of [[], ["../x"], [CARD, "extra"], [CARD, "--nope"]]) assert.equal(run(root, args).status, 2, args.join(" "));
});

test("UXL-AC-03 an option that links an http address exits 0 with one warning naming the file", async () => {
  const root = await project({ options: { a: HTML, b: `<link rel="stylesheet" href="https://cdn.example/x.css">${HTML}` } });
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr);
  const warns = (r.stdout + r.stderr).split("\n").filter((l) => /block the network/.test(l));
  assert.equal(warns.length, 1, r.stdout);
  assert.ok(warns[0].includes(`${MOCKS}/b/index.html`) && !warns[0].includes("/a/"));
});

test("UXL-AC-03 the svg namespace address is not an external address", async () => {
  const root = await project({ options: { a: `<svg xmlns="http://www.w3.org/2000/svg"></svg>${HTML}`, b: HTML } });
  const r = run(root, [CARD]);
  assert.equal(r.status, 0);
  assert.ok(!/block the network/.test(r.stdout + r.stderr));
});

test("UXL-AC-04 --shots in a project without Playwright prints the HTML only line, exits 0 and writes no PNG", async () => {
  const root = await project();
  const before = files(root);
  const r = run(root, [CARD, "--shots"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /HTML only — Playwright is not installed in this project; open index\.html to see the mock/);
  assert.deepEqual(files(root), before);
});

test("UXL-AC-04 --shots fails first when the set is broken: no shots, exit 1", async () => {
  const root = await project({ brief: null });
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 1);
  assert.deepEqual(logOf(log), []);
});

test("UXL-AC-05 --shots writes one PNG per option and width and aborts every request that is not a file inside the project", async () => {
  const root = await project();
  const log = withStub(root);
  const before = files(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const widths = MOCK_VIEWPORTS.map((v) => v.width);
  const expected = ["a", "b"].flatMap((o) => widths.map((w) => `${MOCKS}/${o}/${w}.png`)).sort();
  assert.deepEqual(pngs(root), expected);
  assert.deepEqual(files(root).filter((f) => !f.endsWith(".png")), before, "nothing else written");
  const events = logOf(log);
  assert.equal(events.filter((e) => e.shot).length, expected.length);
  assert.ok(events.filter((e) => e.shot).every((e) => e.fullPage === true));
  assert.deepEqual([...new Set(events.filter((e) => e.page).map((e) => e.page.width))].sort((x, y) => x - y), [...widths].sort((x, y) => x - y));
  const aborted = new Set(events.filter((e) => e.aborted).map((e) => e.aborted));
  for (const u of ["https://cdn.example/x.css", "http://x.example/", "data:text/plain,hi", "file:///etc/passwd"]) assert.ok(aborted.has(u), `${u} aborted`);
  const continued = events.filter((e) => e.continued).map((e) => e.continued);
  assert.ok(continued.length >= expected.length && continued.every((u) => u.startsWith("file:") && u.includes(`${MOCKS}/`)), "only the option's own file passes");
  assert.ok(!continued.some((u) => aborted.has(u)));
  assert.equal(events.filter((e) => e.closed).length, 1, "the browser is closed");
  assert.ok(widths.every((w) => r.stdout.includes(`${w}.png`)), "the output lists the PNG files");
});

test("UXL-AC-05 Playwright is found as @playwright/test when playwright itself is absent", async () => {
  const root = await project();
  const log = withStub(root, "@playwright/test");
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(pngs(root).length, 2 * MOCK_VIEWPORTS.length);
});

test("UXL-AC-05 a Playwright outside the project folder is never used", async () => {
  const outer = tmp("saf-outer-");
  const log = withStub(outer);
  const root = join(outer, "project");
  mkdirSync(root);
  const { root: repo } = await planRepo({ cards: [{ id: CARD }] });
  for (const f of ["saf.config.json", "docs"]) assert.ok(existsSync(join(repo, f)));
  write(root, "saf.config.json", { version: 1, stack: { packageManager: "none" } });
  write(root, "docs/plan/milestones/M1.md", readFileSync(join(repo, "docs/plan/milestones/M1.md"), "utf8"));
  write(root, `docs/plan/tasks/M1/${CARD}.md`, readFileSync(join(repo, `docs/plan/tasks/M1/${CARD}.md`), "utf8"));
  for (const o of ["a", "b"]) write(root, `${MOCKS}/${o}/index.html`, HTML);
  write(root, `${MOCKS}/brief.md`, BRIEF);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /HTML only/);
  assert.deepEqual(logOf(log), []);
});

test("UXL-AC-06 a browser that does not start exits 1 with the reason and the install hint, no PNG left", async () => {
  const root = await project();
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_FAIL: "1" });
  assert.equal(r.status, 1);
  const text = r.stdout + r.stderr;
  assert.match(text, /Executable doesn't exist at \/nowhere\/chrome/);
  assert.match(text, /playwright install/i);
  assert.deepEqual(pngs(root), []);
});

test("UXL-AC-06 a browser that fails after some shots leaves none of this run's PNG files behind", async () => {
  const root = await project();
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_FAIL_SHOT: "3" });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /screenshot failed/);
  assert.ok(logOf(log).filter((e) => e.shot).length >= 3, "the failure came after earlier shots");
  assert.deepEqual(pngs(root), []);
  assert.equal(logOf(log).filter((e) => e.closed).length, 1, "the browser is closed after a failure");
});

test("UXL-AC-06 a PNG that was in the folder before the run and is not this run's stays", async () => {
  const root = await project();
  write(root, `${MOCKS}/a/old.png`, "PNG");
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_FAIL: "1" });
  assert.equal(r.status, 1);
  assert.deepEqual(pngs(root), [`${MOCKS}/a/old.png`]);
});

test("UXL-AC-02 a symbolic link as an option's index.html is not a file of the option", async (t) => {
  const root = await project({ options: { a: HTML, b: null } });
  try {
    symlinkSync(join(root, MOCKS, "a", "index.html"), join(root, MOCKS, "b", "index.html"));
  } catch {
    t.skip("symbolic links are not available here");
    return;
  }
  const r = run(root, [CARD]);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /\bb\b.*index\.html/);
  assert.ok(relative(root, join(root, MOCKS)).length > 0);
});

test("UXL-AC-02 a brief with Windows line endings and headings in other case passes; the lines follow the document language", async () => {
  const root = await project({ brief: BRIEF.replace(/\n/g, "\r\n").replace(`## ${MOCK_BRIEF_HEADINGS[0]}`, `## ${MOCK_BRIEF_HEADINGS[0].toUpperCase()}`), config: { people: { docLanguage: "th" } } });
  assert.equal(run(root, [CARD]).status, 0);
  mkdirSync(join(root, MOCKS, "c"));
  mkdirSync(join(root, MOCKS, "d"));
  const r = run(root, [CARD]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /มี 4 ตัวเลือก/);
});

test("the uxui-producer role and its agent template carry every rule of the spec", async () => {
  const { ROLE_LIBRARY } = await lib("config.mjs");
  assert.deepEqual({ ...ROLE_LIBRARY["uxui-producer"], summary: "" }, { core: false, tier: "builder", lane: "main", effort: "medium", tools: "Read, Grep, Glob, Write, Edit, Bash", summary: "" });
  const t = readFileSync(join(REPO, "kit", "tools-saf", "templates", "agents", "uxui-producer.md"), "utf8");
  for (const needle of ["touch", "never edit product code", "TASTE_LIMITS.min", "TASTE_LIMITS.max", "index.html", "{{uiLanguagesText}}", "loading · empty · error · success · disabled", "MOCK_BRIEF_HEADINGS", "{{cmd.taskMocks}}", "impeccable", "picked", "optional companion", "never ask for it, read it or print it"])
    assert.ok(t.toLowerCase().includes(needle.toLowerCase()), needle);
});
