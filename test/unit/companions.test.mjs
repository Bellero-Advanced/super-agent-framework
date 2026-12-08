import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, gitRepo, lib, tmp, write } from "../helpers.mjs";

const { COMPANIONS, COMPANION_LIMITS, GUIDE_URL, companionsJson, detectCompanions, formatCompanions } = await lib("companions.mjs");
const { generate } = await lib("generate.mjs");
after(cleanup);

const CLI = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const impeccable = (results) => results.find((r) => r.id === "impeccable");
const graphify = (results) => results.find((r) => r.id === "graphify");
const skill = (dir) => write(dir, "SKILL.md", "---\nname: impeccable\n---\n");
const NOWHERE = { home: "", path: "" };

test("COMP-AC-01 impeccable is found in the project, the home skills, the plugin folder; not nowhere, not behind a link", () => {
  const home = tmp();
  const a = tmp();
  skill(join(a, ".claude", "skills", "impeccable"));
  const ra = impeccable(detectCompanions(a, { home, path: "" }));
  assert.equal(ra.installed, true);
  assert.equal(ra.where, join(".claude", "skills", "impeccable"));

  const b = tmp();
  const homeB = tmp();
  skill(join(homeB, ".claude", "skills", "impeccable"));
  const rb = impeccable(detectCompanions(b, { home: homeB, path: "" }));
  assert.equal(rb.installed, true);
  assert.equal(rb.where, join("~", ".claude", "skills", "impeccable"));

  const homeC = tmp();
  skill(join(homeC, ".claude", "plugins", "x", "y", "impeccable"));
  const rc = impeccable(detectCompanions(tmp(), { home: homeC, path: "" }));
  assert.equal(rc.installed, true);
  assert.equal(rc.where, join("~", ".claude", "plugins", "x", "y", "impeccable"));

  const rd = impeccable(detectCompanions(tmp(), { home: tmp(), path: "" }));
  assert.equal(rd.installed, false);
  assert.equal(rd.where, null);

  const homeE = tmp();
  const real = tmp();
  skill(join(real, "impeccable"));
  mkdirSync(join(homeE, ".claude", "skills"), { recursive: true });
  try {
    symlinkSync(join(real, "impeccable"), join(homeE, ".claude", "skills", "impeccable"), "junction");
  } catch {
    return; // this machine cannot create links: nothing to prove here
  }
  assert.equal(impeccable(detectCompanions(tmp(), { home: homeE, path: "" })).installed, false);
});

test("COMP-AC-01 a missing home skips the home checks", () => {
  const root = tmp();
  skill(join(root, ".claude", "skills", "impeccable"));
  assert.equal(impeccable(detectCompanions(root, NOWHERE)).installed, true);
  assert.equal(impeccable(detectCompanions(tmp(), NOWHERE)).installed, false);
});

test("COMP-AC-07 a plugin folder past the limit gives installed null, not no", () => {
  const home = tmp();
  for (let i = 0; i <= COMPANION_LIMITS.folders; i++) mkdirSync(join(home, ".claude", "plugins", `p${i}`), { recursive: true });
  const results = detectCompanions(tmp(), { home, path: "" });
  const r = impeccable(results);
  assert.equal(r.installed, null);
  assert.equal(r.where, null);
  const text = formatCompanions(results).join("\n");
  assert.match(text, /installed: unknown \(search stopped\)/);
  assert.doesNotMatch(text.split("graphify")[0], /installed: no/);
  assert.equal(companionsJson(results)[0].installed, null);
  const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: tmp() };
  const root = gitRepo();
  write(root, "saf.config.json", {});
  const run = (...a) => execFileSync(process.execPath, [CLI, "companions", ...a], { cwd: root, env, encoding: "utf8" });
  assert.match(run(), /installed: unknown \(search stopped\)/);
  const j = JSON.parse(run("--json"))[0];
  assert.equal(j.installed, null);
  assert.equal(j.where, null);
});

test("COMP-AC-02 graphify report is stale, fresh or absent; the program on PATH is found and never run", () => {
  const root = gitRepo();
  write(root, "a.txt", "x");
  commitAll(root);
  const none = graphify(detectCompanions(root, NOWHERE));
  assert.equal(none.report, null);
  assert.equal(none.installed, false);

  write(root, "graphify-out/GRAPH_REPORT.md", "# report");
  const report = join(root, "graphify-out", "GRAPH_REPORT.md");
  const old = new Date(Date.now() - 3 * 86_400_000);
  utimesSync(report, old, old);
  assert.equal(graphify(detectCompanions(root, NOWHERE)).report.stale, true);
  const fresh = new Date(Date.now() + 60_000);
  utimesSync(report, fresh, fresh);
  const r = graphify(detectCompanions(root, NOWHERE));
  assert.equal(r.report.stale, false);
  assert.equal(r.installed, false, "a report without the program is not installed");
  assert.equal(r.where, null);
  assert.equal(r.program, false);

  const bin = tmp();
  const marker = join(bin, "marker.txt");
  const script = join(bin, "graphify");
  writeFileSync(script, `#!/bin/sh\necho ran > "${marker}"\n`);
  chmodSync(script, 0o755);
  const withProgram = graphify(detectCompanions(tmp(), { home: "", path: bin }));
  assert.equal(withProgram.program, true);
  assert.equal(withProgram.installed, true);
  assert.equal(withProgram.where, script);
  assert.equal(existsSync(marker), false, "the program was not executed");
  assert.equal(graphify(detectCompanions(tmp(), { home: "", path: "" })).program, false);
});

test("COMP-AC-02 a report that is a symbolic link or a folder is not a report", () => {
  const root = gitRepo();
  write(root, "a.txt", "x");
  commitAll(root);
  mkdirSync(join(root, "graphify-out", "GRAPH_REPORT.md"), { recursive: true });
  assert.equal(graphify(detectCompanions(root, NOWHERE)).report, null, "a folder");
  const other = gitRepo();
  write(other, "a.txt", "x");
  commitAll(other);
  const real = tmp();
  write(real, "REAL.md", "# real");
  mkdirSync(join(other, "graphify-out"), { recursive: true });
  try {
    symlinkSync(join(real, "REAL.md"), join(other, "graphify-out", "GRAPH_REPORT.md"));
  } catch {
    return;
  }
  assert.equal(graphify(detectCompanions(other, NOWHERE)).report, null, "a link");
});

test("COMP-AC-02 without a commit freshness is unknown and the text says so", () => {
  const root = gitRepo();
  write(root, "graphify-out/GRAPH_REPORT.md", "# r");
  const r = detectCompanions(root, NOWHERE);
  assert.equal(graphify(r).report.stale, null);
  assert.match(formatCompanions(r).join("\n"), /freshness unknown \(no commit\)/);
});

test("COMP-AC-03 saf companions and --json with nothing installed", () => {
  const root = gitRepo();
  write(root, "saf.config.json", {});
  const env = { ...process.env, HOME: tmp(), USERPROFILE: tmp(), PATH: tmp() };
  const run = (...args) => execFileSync(process.execPath, [CLI, "companions", ...args], { cwd: root, env, encoding: "utf8" });
  const text = run();
  for (const c of COMPANIONS) {
    assert.match(text, new RegExp(`${c.name} — `));
    assert.ok(text.includes(`installed: no — install it yourself: ${c.install} (${GUIDE_URL})`), c.id);
    assert.ok(text.includes(c.privacy), `privacy line of ${c.id}`);
  }
  assert.match(text, /report: none/);
  assert.match(GUIDE_URL, /^https:\/\/github\.com\/.+\/blob\/main\/docs\/companions\.md$/);
  assert.doesNotMatch(text.split(GUIDE_URL).join(""), /docs\/companions\.md/, "no bare local path");
  const json = JSON.parse(run("--json"));
  assert.deepEqual(json.map((j) => j.id), ["impeccable", "graphify"]);
  for (const j of json) assert.deepEqual(Object.keys(j).sort(), ["id", "installed", "program", "report", "where"]);
  assert.ok(json.every((j) => j.installed === false && j.report === null && j.program === false));
  assert.throws(() => run("--bogus"), (e) => e.status === 2);
});

test("COMP-AC-04 companions.mjs has no child_process, spawn, exec, fetch or network import", () => {
  const src = readFileSync(join(REPO, "kit", "tools-saf", "lib", "companions.mjs"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /child_process|\bspawn|\bexec\w*\(|\bfetch\b|node:https?|node:net|node:dns/);
  assert.match(code, /import \{ git \} from "\.\/git\.mjs"/);
});

const INSTALL_WORDS = /pip install|npx skills|\/plugin marketplace|\/graphify/;
test("COMP-AC-05 the rendered designer, implementer and ui-frontend name the companions and carry no install command", () => {
  const root = gitRepo();
  generate(root, { stack: { packageManager: "npm" } }, { now: new Date("2026-01-02T00:00:00Z") });
  const rd = (rel) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");
  const designer = rd(".claude/agents/designer.md");
  const implementer = rd(".claude/agents/implementer.md");
  const ui = readFileSync(join(REPO, "kit", "tools-saf", "templates", "skills", "ui-frontend", "SKILL.md"), "utf8");
  assert.ok(designer && implementer, "agents are rendered");
  assert.match(designer, /graphify-out\/GRAPH_REPORT\.md/);
  assert.match(designer, /not the truth/);
  assert.match(designer, /stale/);
  assert.match(implementer, /impeccable/);
  assert.match(implementer, /GRAPH_REPORT\.md/);
  assert.match(implementer, /not the truth/);
  assert.match(implementer, /stale/);
  assert.match(ui, /impeccable/);
  for (const t of [designer, implementer, ui]) {
    assert.doesNotMatch(t, INSTALL_WORDS);
    assert.doesNotMatch(t.split(GUIDE_URL).join(""), /docs\/companions\.md/, "no bare local path");
  }
});

test("COMP-AC-06 the guide names the privacy and conflict facts; setup runs companions and asks nothing", () => {
  const guide = readFileSync(join(REPO, "docs", "companions.md"), "utf8");
  for (const w of ["Claude API", "graphify-out/", "CLAUDE.md", "PreToolUse", "scripts/context.mjs", "D-013", "/saf-setup", "docs/archive/pre-saf/", "--keep", "pipx install graphifyy"]) assert.ok(guide.includes(w), w);
  assert.doesNotMatch(guide, /saf upgrade[^.\n]*(keep|changes|replaces)[^.\n]*CLAUDE\.md/);
  const setup = readFileSync(join(REPO, "kit", "claude", "skills", "saf-setup", "SKILL.md"), "utf8");
  assert.match(setup, /node tools\/saf\/bin\/saf\.mjs companions/);
  assert.ok(setup.includes(GUIDE_URL), "the full guide address");
  assert.doesNotMatch(setup.split(GUIDE_URL).join(""), /docs\/companions\.md/);
  assert.match(setup, /Ask no question\s+about them/);
  assert.doesNotMatch(setup, /AskUserQuestion[^\n]*compan/i);
});
