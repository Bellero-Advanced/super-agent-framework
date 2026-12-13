import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { after, test } from "node:test";
import { REPO, card as cardFile, cleanup, lib, milestone, planRepo, tmp, write } from "../helpers.mjs";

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
    async newContext(opts) {
      rec({ context: opts });
      let route = null, ws = null;
      const listeners = [];
      const emit = (url) => listeners.forEach((l) => l({ url: () => url }));
      const ctx = {
        async route(pattern, h) { rec({ route: pattern }); route = h; },
        on(name, l) { if (name === "request") listeners.push(l); },
        async newPage() {
          return {
            async goto(url) {
              rec({ goto: url });
              const base = url.slice(0, url.indexOf("/docs/design"));
              for (const u of ["https://cdn.example/x.css", "http://x.example/", "data:text/plain,hi", "file:///etc/passwd", base + "/.env", base + "/.git/config", base + "/package.json", url]) {
                await route({ request: () => ({ url: () => u }), abort: async () => rec({ aborted: u }), continue: async () => rec({ continued: u }) });
                if (!u.startsWith("file:")) emit(u);
              }
              if (ws) await ws({ close: () => rec({ wsClosed: true }) });
              if (process.env.STUB_POPUP) {
                await route({ request: () => ({ url: () => "file:///etc/passwd" }), abort: async () => rec({ popupAborted: true }), continue: async () => rec({ popupContinued: true }) });
                emit("file:///etc/passwd");
              }
            },
            async screenshot(o) { rec({ shot: o.path, fullPage: o.fullPage, type: o.type }); if (++shots === failAt) throw new Error("screenshot failed"); fs.writeFileSync(o.path, "PNG"); },
            async close() {},
          };
        },
        async close() { rec({ contextClosed: true }); },
      };
      if (!process.env.STUB_NO_WS) ctx.routeWebSocket = async (pattern, h) => { rec({ wsRoute: String(pattern) }); ws = h; };
      return ctx;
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
  assert.match(r.stdout, new RegExp(`task[: ]approve (?:-- )?${CARD} --pick 'a' --files '${MOCKS}/a/index\\.html' --said '`));
  assert.match(r.stdout, new RegExp(`task[: ]approve (?:-- )?${CARD} --pick 'b' --files '${MOCKS}/b/index\\.html' --said '`));
  assert.deepEqual(pngs(root), []);
  assert.equal(checkMocks(root, CARD).options.length, 2);
});

test("UXL-AC-02 the pick command names every file of the option", async () => {
  const root = await project();
  write(root, `${MOCKS}/a/style.css`, "p{color:red}\n");
  write(root, `${MOCKS}/a/390.png`, "PNG");
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`--pick 'a' --files '${MOCKS}/a/390.png,${MOCKS}/a/index.html,${MOCKS}/a/style.css' --said`), r.stdout);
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

test("UXL-AC-03 the w3.org address is exempt only as the value of an xmlns attribute", async () => {
  const root = await project({ options: { a: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink='http://www.w3.org/1999/xlink'></svg>${HTML}`, b: HTML } });
  const r = run(root, [CARD]);
  assert.equal(r.status, 0);
  assert.ok(!/block the network/.test(r.stdout + r.stderr));
  const linked = await project({ options: { a: `<a href="http://www.w3.org/TR/">spec</a>${HTML}`, b: HTML } });
  const w = run(linked, [CARD]);
  assert.equal(w.status, 0);
  assert.equal((w.stdout.match(/block the network/g) ?? []).length, 1);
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

test("UXL-AC-05 --shots writes one PNG per option and width, offline in a context that blocks service workers, and aborts every request that is not a visible file inside the project", async () => {
  const root = await project();
  write(root, ".env", "KEY=value\n");
  const log = withStub(root);
  const before = files(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const widths = MOCK_VIEWPORTS.map((v) => v.width);
  const expected = ["a", "b"].flatMap((o) => widths.map((w) => `${MOCKS}/${o}/${w}.png`)).sort();
  assert.deepEqual(pngs(root), expected);
  assert.deepEqual(files(root).filter((f) => !f.endsWith(".png")), before, "nothing else written");
  const events = logOf(log);
  const shots = events.filter((e) => e.shot);
  assert.equal(shots.length, expected.length);
  assert.ok(shots.every((e) => e.fullPage === true && e.type === "png"));
  assert.ok(shots.every((e) => basename(e.shot).startsWith(".") && !expected.some((x) => x.endsWith(`/${basename(e.shot)}`))), "each shot is written to a hidden temporary name first");
  const contexts = events.filter((e) => e.context).map((e) => e.context);
  assert.deepEqual(contexts.map((c) => c.viewport.width).sort((x, y) => x - y), [...widths].sort((x, y) => x - y));
  assert.ok(contexts.every((c) => c.offline === true && c.serviceWorkers === "block"));
  assert.equal(events.filter((e) => e.route).length, widths.length, "the route is on the context, not on a page");
  const aborted = new Set(events.filter((e) => e.aborted).map((e) => e.aborted));
  const base = events.find((e) => e.goto).goto.split("/docs/design")[0];
  for (const u of ["https://cdn.example/x.css", "http://x.example/", "data:text/plain,hi", "file:///etc/passwd", `${base}/.env`, `${base}/.git/config`]) assert.ok(aborted.has(u), `${u} aborted`);
  const continued = events.filter((e) => e.continued).map((e) => e.continued);
  assert.ok(continued.includes(`${base}/package.json`) && continued.every((u) => u.startsWith(base)), "only visible files of the project pass");
  assert.ok(!continued.some((u) => aborted.has(u)));
  assert.equal(events.filter((e) => e.closed).length, 1, "the browser is closed");
  assert.equal(events.filter((e) => e.contextClosed).length, widths.length);
  assert.ok(widths.every((w) => r.stdout.includes(`${w}.png`)), "the output lists the PNG files");
});

test("UXL-AC-05 every WebSocket is closed when the browser can route them, and the run still works when it cannot", async () => {
  const root = await project();
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_WS: "1" });
  assert.equal(r.status, 0, r.stderr);
  const events = logOf(log);
  assert.ok(events.some((e) => e.wsRoute), "a WebSocket route is set");
  assert.ok(events.some((e) => e.wsClosed), "the socket is closed");
  const plain = await project();
  const log2 = withStub(plain);
  const q = run(plain, [CARD, "--shots"], { STUB_LOG: log2, STUB_NO_WS: "1" });
  assert.equal(q.status, 0, q.stderr);
  assert.equal(pngs(plain).length, 2 * MOCK_VIEWPORTS.length);
});

test("UXL-AC-05 a request for a file outside the allowed set (a popup, say) fails the run and leaves no PNG", async () => {
  const root = await project();
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_POPUP: "1" });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /outside the allowed set/);
  assert.deepEqual(pngs(root), []);
  const events = logOf(log);
  assert.ok(events.some((e) => e.popupAborted) && !events.some((e) => e.popupContinued), "the context route aborts it too");
  assert.equal(events.filter((e) => e.closed).length, 1);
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
  write(root, "saf.config.json", { version: 1, stack: { packageManager: "none" } });
  write(root, "docs/plan/milestones/M1.md", milestone({ cards: [CARD] }));
  write(root, `docs/plan/tasks/M1/${CARD}.md`, cardFile({ id: CARD }));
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

test("UXL-AC-06 a PNG target that is a symbolic link is refused before any shot: one line, exit 1, nothing written", async (t) => {
  const root = await project();
  const outside = join(tmp("saf-outside-"), "victim.png");
  write(dirname(outside), basename(outside), "KEEP");
  const width = MOCK_VIEWPORTS[0].width;
  try {
    symlinkSync(outside, join(root, MOCKS, "a", `${width}.png`));
  } catch {
    t.skip("symbolic links are not available here");
    return;
  }
  const log = withStub(root);
  const r = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(r.status, 1);
  assert.equal((r.stderr.match(new RegExp(`${MOCKS}/a/${width}\\.png exists and is not a plain file`, "g")) ?? []).length, 1, r.stderr);
  assert.deepEqual(logOf(log), [], "the browser never started");
  assert.equal(readFileSync(outside, "utf8"), "KEEP");
  assert.ok(lstatSync(join(root, MOCKS, "a", `${width}.png`)).isSymbolicLink());
});

test("UXL-AC-06 an earlier good PNG survives a failed run, and a good run replaces it", async () => {
  const root = await project();
  const target = `${MOCKS}/a/${MOCK_VIEWPORTS[0].width}.png`;
  write(root, target, "GOOD");
  const log = withStub(root);
  const failed = run(root, [CARD, "--shots"], { STUB_LOG: log, STUB_FAIL_SHOT: "3" });
  assert.equal(failed.status, 1);
  assert.equal(readFileSync(join(root, target), "utf8"), "GOOD", "the earlier PNG is neither overwritten nor deleted");
  assert.deepEqual(pngs(root), [target]);
  const ok = run(root, [CARD, "--shots"], { STUB_LOG: log });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(readFileSync(join(root, target), "utf8"), "PNG");
  assert.equal(pngs(root).length, 2 * MOCK_VIEWPORTS.length);
});

test("UXL-AC-02 the printed pick command quotes every value for a POSIX shell; names with a comma are a problem; control characters print escaped", async (t) => {
  const odd = "a b$(x)";
  const quote = "it's";
  const root = await project({ options: { [odd]: HTML, [quote]: HTML } });
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`--pick '${odd}' --files '${MOCKS}/${odd}/index.html' --said`), r.stdout);
  assert.ok(r.stdout.includes(`--pick 'it'\\''s' --files '${MOCKS}/it'\\''s/index.html' --said`), r.stdout);
  const comma = await project({ options: { "x,y": HTML, b: HTML } });
  const c = run(comma, [CARD]);
  assert.equal(c.status, 1);
  assert.match(c.stderr, /x,y.*comma/);
  assert.ok(!/--pick/.test(c.stdout));
  const withFile = await project();
  write(withFile, `${MOCKS}/a/f,g.css`, "p{}");
  const f = run(withFile, [CARD]);
  assert.equal(f.status, 1);
  assert.match(f.stderr, /f,g\.css.*comma/);
  let esc;
  try {
    esc = await project({ options: { a: HTML, "b\u001b[31m": HTML } });
  } catch {
    t.skip("this file system does not allow control characters in names");
    return;
  }
  const e = run(esc, [CARD]);
  assert.equal(e.status, 0, e.stderr);
  assert.ok(!e.stdout.includes("\u001b") && e.stdout.includes("\\x1b[31m"), JSON.stringify(e.stdout));
});

test("UXL-AC-02 a hidden folder in the card's mock folder is not an option", async () => {
  const root = await project();
  write(root, `${MOCKS}/.cache/index.html`, HTML);
  write(root, `${MOCKS}/a/.scratch/note.txt`, "x");
  const r = run(root, [CARD]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(checkMocks(root, CARD).options.length, 2);
  assert.ok(!r.stdout.includes(".cache") && !r.stdout.includes(".scratch"));
});
