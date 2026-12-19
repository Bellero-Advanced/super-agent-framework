import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, posix, win32 } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, git, lib, planRepo, tmp, write } from "../helpers.mjs";

/** docs/specs/extension-points.md rules 10-15: the edit-time touch guard (`saf hook pre-edit`) and the mandatory text of docs:check. */
const { generate, refreshKitFiles, HOOKS } = await lib("generate.mjs");
const { runDocsCheck, AGENT_REQUIRED_TEXT } = await lib("docs.mjs");
const { editDecision, insideOf } = await lib("editguard.mjs");
const { resolveConfig, validateConfig } = await lib("config.mjs");
after(cleanup);

const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const CARD = { id: "T-M1-01", touch: ["src/a/**"], dontTouch: ["src/a/gen/**"] };
const EVIDENCE = { id: "T-M1-01", milestone: "M1", status: "in_progress", started: { at: "2026-12-16T03:31:23.332Z", base: "x", dirty: {} }, attempts: 0 };

/** What Claude Code sends to the hook, run as the real command from `cwd`. */
const edit = (cwd, file, extra = {}, tool = "Edit") =>
  spawnSync(process.execPath, [SAF, "hook", "pre-edit"], { cwd, encoding: "utf8", input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: { [tool === "NotebookEdit" ? "notebook_path" : "file_path"]: file }, cwd, ...extra }) });
const lines = (r) => r.stderr.split("\n").filter(Boolean);

/** A main folder with the card, and a linked worktree (the lane) with the lane label and the card's evidence. */
async function lane(config = {}) {
  const { root } = await planRepo({ config, cards: [CARD] });
  const dir = join(tmp("saf-edit-"), "lane");
  git(root, "worktree", "add", "-q", "-b", "card/T-M1-01", dir);
  write(dir, ".saf-lane.json", { card: "T-M1-01", lane: 1 });
  write(dir, "docs/plan/evidence/T-M1-01.json", { ...EVIDENCE, lane: 1, branch: "card/T-M1-01" });
  return { root, dir };
}

test("EXT-AC-05 in a lane worktree an edit outside touch or inside dont_touch exits 2 naming the card and the list; ok paths, always-allowed paths and the card file pass", async () => {
  const { dir } = await lane();
  const at = (f) => edit(dir, join(dir, f));
  const out = at("src/b.js");
  assert.equal(out.status, 2);
  assert.match(lines(out).join("\n"), /src\/b\.js is outside the touch of card T-M1-01 \(touch: src\/a\/\*\*\)/);
  const gen = at("src/a/gen/x.js");
  assert.equal(gen.status, 2);
  assert.match(lines(gen).join("\n"), /src\/a\/gen\/x\.js is inside the dont_touch of card T-M1-01 \(dont_touch: src\/a\/gen\/\*\*\)/);
  assert.equal(at("src/a/ok.js").status, 0);
  assert.equal(at("docs/plan/friction.md").status, 0);
  assert.equal(at("docs/plan/tasks/M1/T-M1-02.md").status, 2, "another card file is outside touch");
  assert.equal(at("src/a/ok.js").stderr, "", "an allowed edit says nothing");
});

test("EXT-AC-05 the path is exact: relative paths, .., a path outside the worktree, the main folder, NotebookEdit and a new file", async () => {
  const { root, dir } = await lane();
  assert.equal(edit(dir, "src/a/ok.js").status, 0, "relative to the hook cwd");
  assert.equal(edit(dir, "src/b.js").status, 2, "relative, outside");
  assert.equal(edit(dir, "src/a/../b.js").status, 2, ".. out of touch");
  assert.equal(edit(dir, "src/b/../a/ok.js").status, 0, ".. into touch");
  assert.equal(edit(dir, join(dir, "src", "a", "..", "..", "src", "b.js")).status, 2);
  mkdirSync(join(dir, "src"));
  assert.equal(edit(dir, "src/a/ok.js", { cwd: join(dir, "src") }).status, 2, "a relative path is relative to the input cwd (src/src/a/ok.js)");
  assert.equal(edit(dir, "a/ok.js", { cwd: join(dir, "src") }).status, 0);
  assert.equal(edit(dir, join(dir, "src", "a", "new", "deep", "file.js")).status, 0, "a file and folders that do not exist yet");
  assert.equal(edit(dir, join(dir, "src", "a-evil", "x.js")).status, 2, "src/a-evil is not under src/a");
  // outside the worktree: the main folder and another lane are refused, a temp file is not this guard's business
  assert.equal(edit(dir, join(root, "src", "a", "ok.js")).status, 2, "the same path in the main folder is not this lane's file");
  assert.match(lines(edit(dir, join(root, "src", "a", "ok.js"))).join("\n"), /outside the worktree of this lane/);
  assert.equal(edit(dir, join(tmp("saf-scratch-"), "notes.md")).status, 0);
  assert.equal(edit(dir, "nb/x.ipynb", {}, "NotebookEdit").status, 2, "NotebookEdit names its file in notebook_path");
  assert.equal(edit(dir, "src/a/x.ipynb", {}, "NotebookEdit").status, 0);
  // the hook can be started from a subfolder of the worktree
  assert.equal(edit(join(dir, "src"), join(dir, "src", "b.js")).status, 2);
});

test("EXT-AC-05 a link is followed: a link inside touch to a file outside it is refused, a link to outside the project is not this guard's business", async (t) => {
  const { dir } = await lane();
  mkdirSync(join(dir, "src", "a"), { recursive: true });
  writeFileSync(join(dir, "src", "b.js"), "x\n");
  try {
    symlinkSync(join(dir, "src", "b.js"), join(dir, "src", "a", "link.js"));
    symlinkSync(join(dir, "src", "a", "ok.js"), join(dir, "src", "back.js"));
  } catch {
    t.skip("this system does not allow links");
    return;
  }
  assert.equal(edit(dir, join(dir, "src", "a", "link.js")).status, 2, "the link is in touch, the file it writes is not");
  assert.equal(edit(dir, join(dir, "src", "back.js")).status, 2, "the link is outside touch");
});

test("EXT-AC-05 case: on a file system that ignores case the same file in other letters is the same file", async () => {
  const { dir } = await lane();
  const input = (f) => JSON.stringify({ tool_input: { file_path: join(dir, f) } });
  assert.equal(editDecision(dir, input("SRC/A/ok.js"), { caseInsensitive: true }).code, 0);
  assert.equal(editDecision(dir, input("SRC/A/GEN/x.js"), { caseInsensitive: true }).code, 2, "dont_touch in other letters");
  assert.equal(editDecision(dir, input("SRC/A/ok.js"), { caseInsensitive: false }).code, 2, "case sensitive: another path");
  assert.equal(editDecision(dir, input("DOCS/PLAN/EVIDENCE/REVIEWS/x.json"), { caseInsensitive: true }).code, 2, "the records too");
});

test("EXT-AC-10 in a lane the owner and review records, the card file and the evidence exit 2, from the lane and from the main folder, and after the card's evidence says done", async () => {
  const { root, dir } = await lane();
  const FILES = ["docs/plan/evidence/reviews/T-M1-01.json", "docs/plan/evidence/approvals/M1.json", "docs/plan/evidence/T-M1-01.json", "docs/plan/tasks/M1/T-M1-01.md"];
  const all = () => {
    for (const f of FILES) {
      assert.equal(edit(dir, join(dir, f)).status, 2, `lane: ${f}`);
      assert.equal(edit(root, join(dir, f)).status, 2, `main folder, absolute lane path: ${f}`);
    }
  };
  all();
  const review = edit(dir, join(dir, FILES[0]));
  assert.match(lines(review).join("\n"), /card file or an evidence record of lane card T-M1-01/);
  assert.equal(edit(dir, join(dir, "docs/plan/evidence/approvals/../T-M1-01.json")).status, 2);
  assert.equal(edit(dir, join(dir, "docs/plan/friction.md")).status, 0, "other always-allowed paths still pass");
  write(dir, "docs/plan/evidence/T-M1-01.json", { ...EVIDENCE, lane: 1, branch: "card/T-M1-01", status: "done" });
  all();
});

test("EXT-AC-05 the lane is found from the edited file, not from the folder the hook runs in, and stays guarded whatever the card's status says", async () => {
  const { root, dir } = await lane();
  const fromMain = (f) => edit(root, join(dir, f));
  assert.equal(fromMain("src/b.js").status, 2, "outside touch, hook started in the main folder (the settings hook does this)");
  assert.equal(fromMain("src/a/gen/x.js").status, 2);
  assert.equal(fromMain("src/a/ok.js").status, 0);
  assert.match(fromMain("src/b.js").stderr, /card T-M1-01/);
  for (const status of ["done", "failed", "todo"]) {
    write(dir, "docs/plan/evidence/T-M1-01.json", { ...EVIDENCE, lane: 1, branch: "card/T-M1-01", status });
    assert.equal(fromMain("src/b.js").status, 2, `status ${status}: main-started`);
    assert.equal(edit(dir, join(dir, "src/b.js")).status, 2, `status ${status}: lane-started`);
    assert.equal(fromMain("src/a/ok.js").status, 0, `status ${status}: a file in touch`);
  }
  // the main folder's own editGuard is not what judges a lane file: off in the main folder, the lane is still guarded
  const off = await lane({ workflow: { editGuard: "off" } });
  assert.equal(edit(off.root, join(off.dir, "src/b.js")).status, 2);
  assert.equal(edit(off.root, join(off.root, "src/b.js")).status, 0, "and the main folder is off");
});

test("EXT-AC-05 a lane session may not edit the main folder or another lane, also when worktreeDir is outside the main folder", async () => {
  const wtDir = join(tmp("saf-wtdir-"), "wt");
  const { root, dir } = await lane({ workflow: { worktreeDir: wtDir } });
  const other = join(wtDir, "other");
  git(root, "worktree", "add", "-q", "-b", "card/other", other);
  assert.equal(edit(dir, join(other, "src", "a", "ok.js")).status, 2, "a worktree outside the main folder");
  assert.match(lines(edit(dir, join(other, "x.js"))).join("\n"), /outside the worktree of this lane/);
  write(other, ".saf-lane.json", { card: "T-M1-01", lane: 2 });
  assert.equal(edit(dir, join(other, "src", "a", "ok.js")).status, 2, "a labelled one too");
  assert.equal(edit(dir, join(root, "src", "a", "ok.js")).status, 2);
  assert.equal(edit(dir, join(tmp("saf-scratch-"), "x.js")).status, 0, "a file outside the project");
});

test("EXT-AC-05 letters of the root in other case are compared in lower case when the file system ignores case", () => {
  for (const [path, volume] of [[posix, "/"], [win32, "C:/"], [win32, "//server/share/"]]) {
    const root = path.normalize(`${volume}Work/Lane`);
    const same = path.normalize(`${volume}WORK/lane`);
    assert.equal(insideOf(root, `${same}/Src/b.js`, true, path), "Src/b.js", "the suffix keeps its case");
    assert.equal(insideOf(root, `${same}/Src/b.js`, false, path), null, "explicit case sensitivity");
    assert.equal(insideOf(root, `${root}/Src/b.js`, false, path), "Src/b.js", "exact root matches");
    assert.equal(insideOf(root, `${same}-2/x`, true, path), null, "require a folder boundary");
    assert.equal(insideOf(root, `${same}/../x`, true, path), null, "reject paths that resolve outside");
    assert.equal(insideOf(root, same, true, path), "");
    assert.equal(insideOf(volume, root, true, path), "Work/Lane", "volume roots contain their descendants");
  }
  assert.equal(insideOf("C:/Work/Lane", "D:/Work/Lane/Src/b.js", true, win32), null);
  assert.equal(insideOf("//server/share/Work", "//server/other/Work/Src/b.js", true, win32), null);
});

test("EXT-AC-05 links: a link that cannot be followed within the limit is refused, a dangling relative link is resolved from the folder it really is in, a link out of the project is not this guard's business", async (t) => {
  const { dir } = await lane();
  const outside = tmp("saf-outside-");
  writeFileSync(join(outside, "t.js"), "x\n");
  mkdirSync(join(dir, "src", "a"), { recursive: true });
  mkdirSync(join(dir, "deep", "x"), { recursive: true });
  try {
    symlinkSync(join(outside, "t.js"), join(dir, "src", "a", "out.js"));
    symlinkSync(join(dir, "deep", "x"), join(dir, "src", "a", "lnk"));
    symlinkSync("../b2.js", join(dir, "deep", "x", "dl.js"));
    let prev = join(dir, "src", "a", "chain0.js");
    for (let i = 1; i <= 45; i++) {
      const next = join(dir, "src", "a", `chain${i}.js`);
      symlinkSync(next, prev);
      prev = next;
    }
  } catch {
    t.skip("this system does not allow links");
    return;
  }
  assert.equal(edit(dir, join(dir, "src", "a", "out.js")).status, 0, "a link to a file outside the project");
  const dangling = edit(dir, join(dir, "src", "a", "lnk", "dl.js"));
  assert.equal(dangling.status, 2, "the link is in touch, the file it will create (deep/b2.js) is not");
  assert.match(dangling.stderr, /deep\/b2\.js is outside the touch/);
  const chain = edit(dir, join(dir, "src", "a", "chain0.js"));
  assert.equal(chain.status, 2, "more links than the limit");
  assert.match(chain.stderr, /more than 40 links/);
});

test("EXT-AC-06 in the main folder editGuard warn prints the line and exits 0, strict exits 2, off exits 0 silent; a main-folder card in progress is needed", async () => {
  const run = async (mode) => {
    const { root } = await planRepo({ config: mode ? { workflow: { editGuard: mode } } : {}, cards: [CARD] });
    write(root, "docs/plan/evidence/T-M1-01.json", EVIDENCE);
    return root;
  };
  const warn = await run(undefined);
  const w = edit(warn, join(warn, "src", "b.js"));
  assert.equal(w.status, 0);
  assert.equal(lines(w).length, 1);
  assert.match(w.stderr, /src\/b\.js is outside the touch of card T-M1-01/);
  assert.equal(edit(warn, join(warn, "src", "a", "ok.js")).stderr, "");
  assert.equal(edit(await run("warn"), join(warn, "x")).status, 0);
  const strictRoot = await run("strict");
  assert.equal(edit(strictRoot, join(strictRoot, "src", "b.js")).status, 2);
  assert.equal(edit(strictRoot, join(strictRoot, "src", "a", "gen", "x.js")).status, 2);
  assert.equal(edit(strictRoot, join(strictRoot, "src", "a", "ok.js")).status, 0);
  assert.equal(edit(strictRoot, join(strictRoot, "docs", "plan", "evidence", "reviews", "T-M1-01.json")).status, 0, "the main session writes the records");
  const offRoot = await run("off");
  const o = spawnSync(process.execPath, [SAF, "hook", "pre-edit"], { cwd: offRoot, encoding: "utf8", input: "{not json" });
  assert.deepEqual([o.status, o.stderr], [0, ""], "off returns before it reads the input");
  // no card in progress in the main folder: nothing to guard
  const { root: idle } = await planRepo({ config: { workflow: { editGuard: "strict" } }, cards: [CARD] });
  assert.deepEqual([edit(idle, join(idle, "src", "b.js")).status, edit(idle, join(idle, "src", "b.js")).stderr], [0, ""]);
  // a lane card started from the main folder is the lane's, not the main folder's
  const { root: started } = await planRepo({ config: { workflow: { editGuard: "strict" } }, cards: [CARD] });
  write(started, "docs/plan/evidence/T-M1-01.json", { ...EVIDENCE, lane: 1 });
  assert.equal(edit(started, join(started, "src", "b.js")).status, 0);
});

test("EXT-AC-06 workflow.editGuard accepts off, warn and strict and nothing else; the default is warn", () => {
  assert.equal(resolveConfig({ version: 1, stack: { packageManager: "none" } }).workflow.editGuard, "warn");
  for (const v of ["off", "warn", "strict"]) assert.equal(resolveConfig({ version: 1, stack: { packageManager: "none" }, workflow: { editGuard: v } }).workflow.editGuard, v);
  for (const v of ["off", "warn", "strict"]) assert.deepEqual(validateConfig({ version: 1, workflow: { editGuard: v } }), []);
  assert.match(validateConfig({ version: 1, workflow: { editGuard: "maybe" } }).join("\n"), /editGuard/);
});

test("EXT-AC-05 the hook never blocks on its own bug: unreadable input, no file, a broken plan or label, no project, an unknown tool field all exit 0 with one line", async () => {
  const { dir } = await lane();
  const raw = (cwd, input) => spawnSync(process.execPath, [SAF, "hook", "pre-edit"], { cwd, encoding: "utf8", input });
  for (const input of ["{not json", "", "{}", JSON.stringify({ tool_input: {} }), JSON.stringify({ tool_input: { file_path: 7 } })]) {
    const r = raw(dir, input);
    assert.equal(r.status, 0, input);
    assert.equal(lines(r).length, 1, `${input}: ${r.stderr}`);
    assert.match(r.stderr, /^saf hook pre-edit: .* — nothing was checked\n$/);
  }
  const unknown = spawnSync(process.execPath, [SAF, "hook", "pre-nothing"], { cwd: dir, encoding: "utf8", input: "{}" });
  assert.equal(unknown.status, 0);
  writeFileSync(join(dir, ".saf-lane.json"), "{broken");
  const label = edit(dir, join(dir, "src", "b.js"));
  assert.equal(label.status, 0);
  assert.match(label.stderr, /lane label/);
  write(dir, ".saf-lane.json", { card: "T-M9-99" });
  assert.equal(edit(dir, join(dir, "src", "b.js")).status, 0, "a label that names no card");
  write(dir, ".saf-lane.json", { card: "T-M1-01", lane: 1 });
  writeFileSync(join(dir, "docs/plan/tasks/M1/T-M1-01.md"), "not a card");
  assert.equal(edit(dir, join(dir, "src", "b.js")).status, 0, "a card file that cannot be read");
  writeFileSync(join(dir, "saf.config.json"), "{broken");
  const cfg = edit(dir, join(dir, "src", "b.js"));
  assert.equal(cfg.status, 0);
  assert.match(cfg.stderr, /the hook failed/);
  const none = raw(tmp("saf-none-"), JSON.stringify({ tool_input: { file_path: "x" } }));
  assert.equal(none.status, 0);
  assert.equal(lines(none).length, 1);
});

test("EXT-AC-07 setup adds both PreToolUse hooks once, saf upgrade adds what an older install lacks once, other hooks stay", () => {
  assert.deepEqual(HOOKS.PreToolUse.map((h) => h.matcher), ["Bash", "Edit|Write|MultiEdit|NotebookEdit"]);
  const root = tmp();
  git(root, "init", "-q");
  generate(root, ANSWERS, { now: new Date("2026-01-02T03:04:05Z") });
  const file = join(root, ".claude/settings.json");
  const settings = () => JSON.parse(readFileSync(file, "utf8"));
  const count = (s, hook) => s.hooks.PreToolUse.filter((g) => g.hooks.some((h) => h.command === hook.command)).length;
  const first = settings();
  assert.deepEqual(HOOKS.PreToolUse.map((h) => count(first, h)), [1, 1]);
  assert.equal(first.hooks.PreToolUse.find((g) => g.hooks[0].command.endsWith("pre-edit")).matcher, "Edit|Write|MultiEdit|NotebookEdit");
  generate(root, ANSWERS, { now: new Date("2026-01-02T03:04:06Z") });
  assert.deepEqual(settings(), first, "setup run again changes nothing");
  // an install that has the Bash hook and one hook of the project's own, but not the edit hook
  const old = settings();
  const own = { matcher: "Edit", hooks: [{ type: "command", command: "echo mine" }] };
  old.hooks.PreToolUse = [own, old.hooks.PreToolUse.find((g) => g.matcher === "Bash")];
  writeFileSync(file, `${JSON.stringify(old, null, 2)}\n`);
  const report = refreshKitFiles(root);
  assert.ok(report.written.some((w) => /settings\.json \(hook PreToolUse added\)/.test(w)), report.written.join(" · "));
  const now = settings();
  assert.deepEqual(now.hooks.PreToolUse.slice(0, 2), old.hooks.PreToolUse, "the project's hook and the Bash hook are untouched");
  assert.deepEqual(HOOKS.PreToolUse.map((h) => count(now, h)), [1, 1]);
  assert.deepEqual([now.hooks.SessionStart, now.hooks.Stop], [first.hooks.SessionStart, first.hooks.Stop]);
  refreshKitFiles(root);
  assert.deepEqual(settings(), now, "upgrade twice adds it once");
});

test("EXT-AC-07 this repository and the example carry the edit hook in their settings", () => {
  for (const base of [REPO, join(REPO, "examples", "todo-api")]) {
    const s = JSON.parse(readFileSync(join(base, ".claude", "settings.json"), "utf8"));
    for (const h of HOOKS.PreToolUse) assert.equal(s.hooks.PreToolUse.filter((g) => g.hooks.some((x) => x.command === h.command)).length, 1, `${base}: ${h.command}`);
  }
});

/** A file list the way docs:check gets it, with the files the check needs to stay quiet about everything else. */
function docs(files, config) {
  const all = {
    "CLAUDE.md": "# x\n\nnever force-push\n`claude --model claude-opus-5-5`\n",
    "docs/INDEX.md": "# i\n",
    "docs/DECISIONS.md": "# d\n",
    "docs/plan/README.md": "# p\n",
    "saf.config.json": "{}",
    ...files,
  };
  const r = runDocsCheck({ files: Object.keys(all), read: (f) => all[f], exists: (f) => f in all, scripts: {}, config });
  return r.issues.map((i) => `${i.file}: ${i.message}`).filter((i) => !/missing agent for enabled role/.test(i)); // the agents of the roles are not what these tests are about
}
const CONFIG = resolveConfig({ version: 1, stack: { packageManager: "none" } });
const RULES = "tools/saf-local/docs-rules.json";

test("EXT-AC-08 docs-rules.json asking CLAUDE.md for 'never force-push' fails docs:check naming the file and the text once the text is gone", () => {
  const rules = JSON.stringify([{ file: "CLAUDE.md", mustContain: ["never force-push", "never print values"] }]);
  const issues = docs({ [RULES]: rules }, CONFIG).filter((i) => /required text/.test(i));
  assert.deepEqual(issues, ['CLAUDE.md: missing the required text "never print values"']);
  const gone = docs({ [RULES]: rules, "CLAUDE.md": "# x\n`claude --model claude-opus-5-5`\r\n" }, CONFIG).filter((i) => /required text/.test(i));
  assert.deepEqual(gone, ['CLAUDE.md: missing the required text "never force-push"', 'CLAUDE.md: missing the required text "never print values"']);
  assert.deepEqual(docs({ [RULES]: JSON.stringify([{ file: "CLAUDE.md", mustContain: ["never force-push\nx"] }]), "CLAUDE.md": "# x\r\n\r\nnever force-push\r\nx\r\n`claude --model claude-opus-5-5`\n" }, CONFIG), [], "CRLF is tolerated");
});

test("EXT-AC-08 a docs-rules.json that is wrong is one issue naming it and the field; nothing else is skipped, and no file means no check", () => {
  assert.deepEqual(docs({}, CONFIG), []);
  const bad = (text) => docs({ [RULES]: text }, CONFIG);
  assert.deepEqual(bad("{not json").map((i) => i.split(" (")[0]), [`${RULES}: not valid JSON`]);
  assert.match(bad(JSON.stringify([{ file: "CLAUDE.md" }])).join("\n"), new RegExp(`${RULES}: .*mustContain.* — the project's mandatory text was not checked`));
  assert.match(bad(JSON.stringify({ file: "x" })).join("\n"), /tools\/saf-local\/docs-rules\.json/);
  assert.match(bad(JSON.stringify([{ file: "CLAUDE.md", mustContain: [] }])).join("\n"), /mustContain/);
  assert.match(bad(JSON.stringify([{ file: "CLAUDE.md", mustContain: ["x".repeat(1001)] }])).join("\n"), /longer than 1000/);
  assert.match(bad(JSON.stringify([{ file: "nope.md", mustContain: ["x"] }])).join("\n"), /nope\.md: named in tools\/saf-local\/docs-rules\.json but not a file/);
  assert.match(bad(JSON.stringify([{ file: "../outside.md", mustContain: ["x"] }])).join("\n"), /not a file of this project/);
  assert.match(bad(JSON.stringify([{ file: "/etc/passwd", mustContain: ["root"] }])).join("\n"), /not a file of this project/);
});

test("EXT-AC-09 an agent file without the completion-contract sentence fails docs:check naming the file, variants included; the shipped templates keep it", () => {
  const agent = (name, extra = "") => `---\nname: ${name}\ndescription: d\nmodel: claude-sonnet-5-5\neffort: high\n---\n${extra}`;
  const sentence = AGENT_REQUIRED_TEXT[0].text;
  assert.match(sentence, /still running is not a report/);
  const missing = (files) => docs(files, CONFIG).filter((i) => /completion-contract/.test(i));
  assert.deepEqual(missing({ ".claude/agents/implementer.md": agent("implementer", `${sentence}\n`) }), []);
  assert.match(missing({ ".claude/agents/implementer.md": agent("implementer") }).join("\n"), /^\.claude\/agents\/implementer\.md: missing the completion-contract sentence/);
  assert.equal(missing({ ".claude/agents/implementer-medium.md": agent("implementer-medium") }).length, 1, "an effort variant is an agent file too");
  assert.equal(missing({ ".claude/agents/qa-runner.md": "x", ".claude/agents/release-operator.md": "x" }).length, 2);
  assert.equal(missing({ ".claude/agents/designer.md": agent("designer") }).length, 0, "designer and spec-reviewer have no report contract");
  for (const f of ["implementer", "qa-runner", "release-operator"]) assert.ok(readFileSync(join(REPO, "kit", "tools-saf", "templates", "agents", `${f}.md`), "utf8").includes(sentence), f);
});

test("EXT-AC-08 a docs-rules.json, or a file it names, that is a link out of the project is skipped with one issue naming it", async (t) => {
  const rules = JSON.stringify([{ file: "CLAUDE.md", mustContain: ["never force-push"] }, { file: "docs/x.md", mustContain: ["y"] }]);
  const files = { "CLAUDE.md": "# x\n`claude --model claude-opus-5-5`\n", "docs/INDEX.md": "# i\n", "docs/DECISIONS.md": "# d\n", "docs/plan/README.md": "# p\n", "saf.config.json": "{}", "docs/x.md": "z\n", [RULES]: rules };
  const check = (outside) => runDocsCheck({ files: Object.keys(files), read: (f) => files[f], exists: (f) => f in files, outside, scripts: {}, config: CONFIG }).issues.map((i) => `${i.file}: ${i.message}`).filter((i) => !/missing agent|completion-contract/.test(i));
  assert.deepEqual(check((f) => f === RULES), [`${RULES}: it is a link to somewhere outside the project — the project's mandatory text was not checked`]);
  assert.deepEqual(check((f) => f === "docs/x.md"), ['CLAUDE.md: missing the required text "never force-push"', "docs/x.md: is a link to somewhere outside the project — its required text was not checked"]);
  // the real thing: docsInputFor
  const { docsInputFor } = await lib("docs.mjs");
  const root = tmp();
  const away = tmp("saf-away-");
  writeFileSync(join(away, "r.json"), rules);
  mkdirSync(join(root, "tools", "saf-local"), { recursive: true });
  try {
    symlinkSync(join(away, "r.json"), join(root, RULES));
  } catch {
    t.skip("this system does not allow links");
    return;
  }
  writeFileSync(join(root, "ok.json"), "{}");
  const input = docsInputFor(root, [], CONFIG);
  assert.equal(input.outside(RULES), true);
  assert.equal(input.outside("ok.json"), false);
  assert.equal(input.outside("missing.json"), false);
});
