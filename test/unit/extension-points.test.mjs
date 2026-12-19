import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { REPO, cleanup, commitAll, fakeCtx, git, gitRepo, lib, planRepo, tmp, write } from "../helpers.mjs";

/** docs/specs/extension-points.md rules 1-9: project guards in tools/saf-local/ that saf upgrade never touches, and project rules for the Bash hook. */
const { EXTENSION_DIR, isExtensionPath } = await lib("config.mjs");
const { generate, planSetup, refreshKitFiles } = await lib("generate.mjs");
const guard = await lib("bashguard.mjs");
const lock = await lib("mergelock.mjs");
const task = await lib("task.mjs");
const install = await import(pathToFileURL(join(REPO, "src", "install.mjs")).href);
const refreshScript = await import(pathToFileURL(join(REPO, "scripts", "refresh-copies.mjs")).href);
after(cleanup);

const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const ANSWERS = { stack: { packageManager: "npm" }, workflow: { measure: { enabled: false } }, firstMilestone: { goal: "Ship the first screen. More later." } };
const NOW = new Date("2026-01-02T03:04:05Z");
const RULES = "bash-rules.json";
const NO_FORCE = { id: "no-force", pattern: "git push .*--force", reason: "force-push is never allowed here" };

/** What the hook gets from Claude Code, run as the real command. */
const hook = (cwd, command, extra = {}) =>
  spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd, encoding: "utf8", input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd, ...extra }) });
const lines = (r) => r.stderr.split("\n").filter(Boolean);
const rulesAt = (root, rules) => write(root, `${EXTENSION_DIR}/${RULES}`, typeof rules === "string" ? rules : rules);

/** The main folder (rules committed), a linked worktree (the lane) and an unrelated repository. */
function project(rules, laneFolder = "lane") {
  const root = gitRepo();
  write(root, "a.txt", "a\n");
  if (rules !== undefined) rulesAt(root, rules);
  commitAll(root, "first");
  const lane = join(tmp("saf-lane-"), laneFolder);
  git(root, "worktree", "add", "-q", "-b", "lane", lane);
  const other = gitRepo();
  return { root, lane, other };
}

const holdLock = (root, card = "T-M9-09") => writeFileSync(lock.lockPath(root), `${JSON.stringify({ card, pid: process.pid, at: "2026-12-13T10:00:00.000Z", token: "other" })}\n`);

/** Every file under `dir` with its bytes, to compare before and after. */
function snapshot(dir) {
  const out = {};
  const walk = (d, prefix) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${prefix}${e.name}/`);
      else out[`${prefix}${e.name}`] = readFileSync(join(d, e.name)).toString("base64");
    }
  };
  if (existsSync(dir)) walk(dir, "");
  return out;
}

test("EXT-AC-01 setup again with adopt, saf upgrade and the settings refresh leave tools/saf-local/ byte for byte, and the manifest never lists it", async () => {
  assert.equal(EXTENSION_DIR, "tools/saf-local");
  assert.equal(isExtensionPath("tools/saf-local/bash-rules.json"), true);
  assert.equal(isExtensionPath("tools/saf-local"), true);
  assert.equal(isExtensionPath("./tools/saf-local/../saf-local/x"), true, "a spelling with dots is the same folder");
  assert.equal(isExtensionPath("tools\\saf-local\\x"), true, "a Windows spelling is the same folder");
  assert.equal(isExtensionPath("tools/saf-local-other/x"), false, "a folder that only starts with the name is not it");
  assert.equal(isExtensionPath("tools/saf/x"), false);
  const root = gitRepo();
  await install.init(root, { answers: ANSWERS, now: NOW });
  const dir = join(root, EXTENSION_DIR);
  mkdirSync(join(dir, "sub"), { recursive: true });
  writeFileSync(join(dir, "bash-rules.json"), `[${JSON.stringify(NO_FORCE)}]\r\n`);
  writeFileSync(join(dir, "docs-rules.json"), '[{"file":"CLAUDE.md","mustContain":["never force-push"]}]\n');
  writeFileSync(join(dir, "sub", "mine.bin"), Buffer.from([0, 255, 1, 2, 13, 10]));
  const before = snapshot(dir);
  assert.equal(Object.keys(before).length, 3);
  const manifestFile = join(root, ".saf", "manifest.json");
  // a manifest that lists a project file there (an old or hand-edited one): setup and the refresh drop the entry, never the file
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.files[`${EXTENSION_DIR}/bash-rules.json`] = "0".repeat(40);
  manifest.files[`${EXTENSION_DIR}/gone.json`] = "1".repeat(40);
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const listed = () => Object.keys(JSON.parse(readFileSync(manifestFile, "utf8")).files).filter(isExtensionPath);
  assert.ok(!planSetup(root, ANSWERS, { adopt: true }).actions.some((a) => isExtensionPath(a.path)), "the dry run never plans a path there");
  generate(root, ANSWERS, { adopt: true, now: NOW });
  assert.deepEqual(listed(), [], "setup run again drops the entries");
  assert.deepEqual(snapshot(dir), before, "setup run again with adopt");
  manifest.files[`${EXTENSION_DIR}/bash-rules.json`] = "0".repeat(40);
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const report = refreshKitFiles(root);
  assert.deepEqual(listed(), [], "the refresh drops the entries too");
  assert.deepEqual([...report.written, ...report.removed, ...report.kept, ...report.archived].filter(isExtensionPath), []);
  assert.deepEqual(snapshot(dir), before, "the settings refresh");
  const logged = [];
  await install.upgrade(root, { log: (l) => logged.push(l) });
  assert.deepEqual(snapshot(dir), before, "saf upgrade");
  assert.deepEqual(listed(), []);
  assert.ok(logged.some((l) => l.includes(`${EXTENSION_DIR}/`) && /left as it is/.test(l)), logged.join("\n"));
  assert.equal(existsSync(join(root, "docs", "archive", "pre-saf", ...EXTENSION_DIR.split("/"))), false, "nothing from there was archived");
  const again = [];
  await install.upgrade(root, { log: (l) => again.push(l) });
  assert.deepEqual(snapshot(dir), before, "saf upgrade twice");
});

test("EXT-AC-01 saf upgrade says nothing about the folder when the project has none", async () => {
  const root = gitRepo();
  await install.init(root, { answers: ANSWERS, now: NOW });
  const logged = [];
  await install.upgrade(root, { log: (l) => logged.push(l) });
  assert.ok(!logged.some((l) => l.includes(EXTENSION_DIR)), logged.join("\n"));
  assert.equal(existsSync(join(root, EXTENSION_DIR)), false, "upgrade does not create it");
});

test("EXT-AC-01 saf:refresh never writes, restores or deletes anything under the example's tools/saf-local/", async () => {
  const EX = "examples/todo-api";
  const { root, config } = await planRepo({ cards: [{ id: "T-M1-01", touch: ["src/**"] }] });
  for (const [kit, copy] of refreshScript.TABLE.pairs) for (const d of [kit, copy]) write(root, `${d}/a.mjs`, "same\n");
  for (const d of ["kit/tools-saf", "tools/saf"]) write(root, `${d}/x.mjs`, "engine\n");
  write(root, `${EX}/README.md`, "readme\n");
  write(root, `${EX}/.saf/manifest.json`, "{}\n");
  write(root, `${EX}/${EXTENSION_DIR}/${RULES}`, "mine\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "example");
  task.startCard(fakeCtx(root, config), "T-M1-01");
  const out = [];
  const example = join(root, EX, EXTENSION_DIR);
  let rewrite = false;
  const spawn = (cmd, args) => {
    if (args[3] === join(root, EX)) {
      if (rewrite) {
        writeFileSync(join(example, RULES), "changed by something else\n");
        writeFileSync(join(example, "new.json"), "[]\n");
      }
      mkdirSync(join(root, EX, "tools/saf"), { recursive: true });
      writeFileSync(join(root, EX, "tools/saf/x.mjs"), "engine\n");
    }
    return 0;
  };
  const before = snapshot(example);
  assert.equal((await refreshScript.refresh({ root, spawn, out: (l) => out.push(l), err: (l) => out.push(l) })), 0, out.join("\n"));
  assert.deepEqual(snapshot(example), before, "the example's files there are byte for byte what they were");
  rewrite = true; // something else changes them during the refresh: the refresh neither puts them back nor removes the new one
  assert.equal((await refreshScript.refresh({ root, spawn, out: (l) => out.push(l), err: (l) => out.push(l) })), 0, out.join("\n"));
  assert.equal(readFileSync(join(example, RULES), "utf8"), "changed by something else\n");
  assert.equal(readFileSync(join(example, "new.json"), "utf8"), "[]\n");
  assert.deepEqual(out.filter((l) => l.includes("saf-local")), [], "the refresh names nothing there: it did not restore or remove it");
});

test("EXT-AC-02 a rule in bash-rules.json refuses a matching command with <id>: <reason> and lets the others through, with no merge lock held", () => {
  const { root } = project([NO_FORCE]);
  const hit = hook(root, "git push --force origin x");
  assert.equal(hit.status, 2, hit.stderr);
  assert.equal(hit.stderr.trim(), "no-force: force-push is never allowed here");
  const ok = hook(root, "git push origin x");
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr, "", "an allowed command costs no word");
  for (const command of ["echo hi && git push --force", "(git push --force)", 'bash -c "git push --force origin x"', "timeout 5 git push --force", "echo $(git push --force)", "if true; then git push --force; fi"]) {
    assert.equal(hook(root, command).status, 2, command);
  }
  assert.equal(hook(root, 'echo "git push --force"').status, 2, "the pattern is matched against the text of each command, as the project wrote it");
  assert.equal(hook(root, "cat <<EOF\ngit push --force\nEOF").status, 0, "a heredoc body is not a command");
  // a commit message in a heredoc: its lines are text, not commands (a rule that is anchored with ^ sees none of them)
  const anchored = project([{ id: "no-force", pattern: "^git push .*--force", reason: "no" }]).root;
  const message = (delim) => `git commit -m "$(cat <<${delim}\ngit push --force\nEOF\n)"`;
  for (const delim of ["'EOF'", "EOF", '"EOF"']) assert.equal(hook(anchored, message(delim)).status, 0, `a commit message heredoc with ${delim} is not a command`);
  assert.equal(hook(anchored, `${message("EOF")}\ngit push --force`).status, 2, "a command after it is still seen");
  holdLock(anchored);
  assert.equal(hook(anchored, "cat <<'EOF'\nhi\nEOF").status, 0, "with a lock held a heredoc that runs nothing passes");
  assert.equal(hook(anchored, "echo hi # x; git commit -m x").status, 2, "with a lock held a comment is read as commands too: what follows its ; is a command");
  assert.equal(hook(anchored, "echo 'hi # git commit -m x'").status, 0, "single-quoted text is the only text not read as commands");
});

test("EXT-AC-02 where main-folder applies in the main folder and where the folder is unknown, never in a lane; where any applies everywhere; the first rule in the file names the refusal", () => {
  const { root, lane } = project([
    { id: "no-pkill", pattern: "^pkill\\b", reason: "pkill would stop the other lanes' servers", where: "main-folder" },
    { id: "no-rm-r", pattern: "^rm -r", reason: "rm -r is not allowed", where: "any" },
    { id: "also-pkill", pattern: "pkill", reason: "second" },
  ]);
  assert.match(hook(root, "pkill -f vite").stderr, /^no-pkill: /);
  assert.equal(hook(root, "pkill -f vite").status, 2);
  assert.equal(hook(root, "timeout 5 pkill -f vite").status, 2, "a wrapper is looked through");
  assert.equal(hook(lane, "pkill -f vite").status, 2, "the second rule has where any");
  assert.match(hook(lane, "pkill -f vite").stderr, /^also-pkill: /, "in a lane the main-folder rule does not apply");
  assert.equal(hook(lane, `cd ${JSON.stringify(root)} && pkill -f vite`).stderr.split(":")[0], "no-pkill", "cd into the main folder brings it back");
  assert.match(hook(lane, "cd $SOMEWHERE && pkill -f vite").stderr, /^no-pkill: /, "an unknown folder counts as the main folder");
  assert.equal(hook(lane, "rm -r build").status, 2);
  assert.equal(hook(root, "ls").status, 0);
});

test("EXT-AC-02 the merge lock is checked first and a project rule never allows what the lock refuses; with a lock held and no rules file the answer is as before", () => {
  const { root } = project([{ id: "matches-commit", pattern: "^git commit", reason: "the project's own line" }]);
  holdLock(root);
  const r = hook(root, "git commit -m x");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /merge of T-M9-09 is running/, "the lock's line, not the rule's");
  assert.doesNotMatch(r.stderr, /matches-commit/);
  const rule = hook(root, "git commit --amend");
  assert.match(rule.stderr, /merge of T-M9-09/);
  const free = hook(root, "git status");
  assert.equal(free.status, 0);
  const second = project([]);
  holdLock(second.root);
  assert.equal(hook(second.root, "git commit -m x").status, 2, "an empty rule list adds nothing and removes nothing");
  assert.equal(hook(second.root, "npm test").status, 0);
});

test("EXT-AC-02 with neither a lock nor a rules file the input is not read; with a rules file it is read once", () => {
  const plain = gitRepo();
  let read = 0;
  assert.deepEqual(lock.preBash(plain, () => (read++, "{}")), { code: 0 });
  assert.equal(read, 0);
  const { root } = project([NO_FORCE]);
  assert.deepEqual(lock.preBash(root, () => (read++, JSON.stringify({ tool_input: { command: "git push origin x" } }))), { code: 0 });
  assert.equal(read, 1);
  assert.equal(lock.preBash(root, () => JSON.stringify({ tool_input: { command: "git push --force" } })).code, 2);
});

test("EXT-AC-03 with the lock held, a cd that did not last, cd -, cd ~, cd $VAR, a bare cd, bash -c and git add still reach the main folder and exit 2", () => {
  const { root, lane, other } = project(undefined, "lane with spaces");
  holdLock(root);
  const q = (value) => `"${value.replace(/[\\"$`]/g, "\\$&")}"`;
  // a # that is not a comment in the shell (inside ${ }, $[ ] and (( ))) must hide nothing, with the lock held and for the rules
  const hiddenByComment = ["echo ${x:- #}; git commit -m x", "echo $[ 1 # ]; git commit -m x", "(( x = 1 # )); git commit -m x", "echo $(( 1 # )); git commit -m x", "echo ${x:-a #b}; git commit -m x", 'echo "${x:- #}"; git commit -m x'];
  const refused = [
    `(cd ${q(other)} && git pull); git commit -m x`,
    "(cd other && git pull); git commit -m x",
    `(cd ${q(lane)}); git commit -m x`,
    `cd ${q(lane)} | cat; git commit -m x`,
    `cd ${q(lane)} & git commit -m x`,
    "cd -; git commit -m x",
    "cd ~; git commit -m x",
    "cd ~/work && git commit -m x",
    "cd $LANE; git commit -m x",
    "cd ${LANE}/x; git commit -m x",
    "cd; git commit -m x",
    "cd `pwd`/x; git commit -m x",
    'bash -c "git commit -m x"',
    `bash -c ${q(`cd ${q(root)} && git commit -m x`)}`,
    "sh -c 'git commit -m x'",
    "bash -lc 'git commit -m x'",
    "env FOO=1 bash -c 'git commit -m x'",
    'bash -c "echo hi; git commit -m x"',
    'eval "git commit -m x"',
    "git add .",
    "git rm a.txt",
    "git mv a.txt b.txt",
    "git restore a.txt",
    "git apply fix.diff",
    "if true; then git commit -m x; fi",
    "for f in a b; do git commit -m x; done",
    "while false; do :; done; git commit -m x",
    "! git commit -m x",
    "exec git commit -m x",
    "timeout 5 git commit -m x",
    "timeout -s KILL 5 git commit -m x",
    "nohup git commit -m x &",
    "echo $(git commit -m x)",
    'echo "$(git commit -m x)"',
    "echo `git commit -m x`",
    "diff <(git add .) b",
    "git \\\ncommit -m x",
    "git commit \\\n -m x",
    "cat <<EOF\nhi\nEOF\ngit commit -m x",
    "cat <<'EOF'\n$(git commit)\nEOF\ngit add .",
    "{ git commit -m x; }",
    "true | git commit -m x",
    "true &&\ngit commit -m x",
    "FOO=1 git commit -m x",
    `git commit -m "$(cat <<'EOF'\nfix: don't (break) this\nEOF\n)"`,
    `git -C ${q(root)} add .`,
    `cd ${q(lane)}; cd ${q(root)}; git commit -m x`,
    "command git commit -v -m x",
    "command -p git commit -m x",
    "function f { git commit -m x; }; f",
    "function f() { git commit -m x; }; f",
    "f() { git commit -m x; }; f",
    "echo $(( $(git add .) ))",
    "echo $(( `git add .` ))",
    'echo "$(( $(git add .) ))"',
    'cat <<E"O"F\nx\nEOF\ngit commit -m x',
    "cat <<'EO'F\nx\nEOF\ngit commit -m x",
    "cat <<\\EOF\nx\nEOF\ngit commit -m x",
    "echo ${x:-<<EOF}\ngit commit -m x",
    `cat <<${"a".repeat(1000)}\nx\ngit commit -m x`,
    "cat <<EOF\ngit commit -m x",
    "cat <<A <<B\nx\nA\ny\nB\ngit add .",
    'cat <<"E\\OF"\nx\nE\\OF\ngit commit -m x\nEOF',
    "cat <<$(x)\nhi\n$(x)\ngit commit -m x\n$",
    "cat <<E\\\nOF\nx\nEOF\ngit commit -m x",
    "cat <<$'E\\x4fF'\nx\nEOF\ngit commit -m x",
    "cat <<$\"EOF\"\nx\nEOF\ngit commit -m x",
    "cat <<(\nx\nEOF\ngit commit -m x",
    "cat <<EOF\rX\nhi\nEOF\rX\ngit commit -m x\nEOF",
    "cat <<EOF\u00a0\nhi\nEOF\u00a0\ngit commit -m x",
    "cat <<EOF\vX\nhi\nEOF\vX\ngit commit -m x",
    "cat <<${x:- a}\nhi\n${x:- a}\ngit commit -m x\n${x:-",
    "cat <<`echo EOF`\nhi\n`echo EOF`\ngit commit -m x",
    '<<$(echo ")") cat\nhi\n$(echo ")")\ngit commit -m x',
    'cat <<$(echo ")")\nhi\n$(echo ")")\ngit commit -m x\n$(echo ")")',
    "(cat <<EOF)\nx\nEOF\ngit commit -m x",
    "cat <<EO-F.1_x/y\nx\nEO-F.1_x/y\ngit commit -m x",
    "echo $((1 <<2\n))\ngit commit -m x\n2",
    "(( x = 1 << 2\n))\ngit commit -m x\n2",
    "$[1 <<2\n]\ngit commit -m x\n2",
    "echo $[1 <<2\n]\ngit commit -m x\n2",
    "echo $[a[1] <<2\n]\ngit commit -m x\n2",
    'echo "$((1 <<2\n))"\ngit commit -m x\n2',
    "echo $(( (1 <<2\n) ))\ngit commit -m x\n2",
    "echo $(( $(git add .) <<2\n))",
    "echo $((1 <<2\n))\ncat <<EOF\nx\nEOF\ngit commit -m x",
    "if ((1<<2\n)); then git commit -m x; fi\n2",
    "for ((i=0; i<(1<<2\n); i++)); do git commit -m x; done\n2",
    "while ((1<<2\n)); do git commit -m x; done\n2",
    "until ((1<<2\n)); do git commit -m x; done\n2",
    "if false; then :; elif ((1<<2\n)); then git commit -m x; fi\n2",
    "! ((1<<2\n)); git commit -m x\n2",
    "time ((1<<2\n)); git commit -m x\n2",
    "echo ((1<<2\n)); git commit -m x\n2",
    ...hiddenByComment,
  ];
  for (const command of refused) {
    const r = hook(root, command);
    assert.equal(r.status, 2, `${JSON.stringify(command)}: ${r.stderr}`);
    assert.equal(lines(r).length, 1, "one line");
  }
  const nestedLane = `bash -c ${q(`cd ${q(lane)} && git commit -m x`)}`;
  const nestedGit = guard.commandsOf(nestedLane, root, { strict: true }).find(({ words }) => words[0] === "git");
  assert.deepEqual(nestedGit?.words, ["git", "commit", "-m", "x"]);
  assert.equal(nestedGit.cwd, lane, "the nested commit must actually target the lane");
  const allowed = [
    'echo "git commit"',
    "echo git commit -m x",
    "# git commit -m x",
    "echo hi # git commit -m x",
    "git status && git log --oneline | head && git diff",
    `cd ${q(lane)} && git commit -m x`,
    `(cd ${q(lane)} && git commit -m x); git status`,
    nestedLane,
    `cd ${q(lane)}; git add .`,
    `cd ${q(other)} && git add . && git commit -m x`,
    `git -C ${q(lane)} add .`,
    "echo 2>&1 hi; git status",
    "git diff HEAD~1",
    "command -v git commit",
  ];
  for (const command of allowed) {
    const r = hook(root, command);
    assert.equal(r.status, 0, `${JSON.stringify(command)}: ${r.stderr}`);
    assert.equal(r.stderr, "", "allowed without a word");
  }
  // a heredoc body is read as commands while a lock is held (the accepted over-refusal), and skipped for the project's rules when no lock is held
  const skippable = [
    "cat <<EOF\ngit commit -m x\nEOF",
    "cat <<'EOF'\ngit add .\nEOF",
    "cat <<-EOF\n\tgit commit\n\tEOF",
    "cat <<E\"O\"F\ngit commit\nEOF",
    "echo ${x:-a} <<EOF\ngit commit -m x\nEOF",
    "cat <<A <<B\ngit commit\nA\ngit add .\nB",
    "cat <<E\\\nOF\ngit commit\nEOF",
    "cat <<'EOF';\ngit commit\nEOF",
    'cat <<"EOF" | cat\ngit commit\nEOF',
    "cat <<EOF>out\ngit commit\nEOF",
    "cat <<A.b-c_1\ngit commit\nA.b-c_1",
    "echo $((1 << 2))\ncat <<EOF\ngit commit\nEOF",
    "(( x = 1 << 2 ))\ncat <<EOF\ngit commit\nEOF",
    "echo $[1 << 2]\ncat <<EOF\ngit commit\nEOF",
    "echo $(( $(cat <<EOF\ngit commit\nEOF\n) ))",
  ];
  const rulesOnly = project([{ id: "no-write", pattern: "^git +(commit|add)\\b", reason: "no" }]).root;
  for (const command of skippable) {
    const held = hook(root, command);
    assert.equal(held.status, 2, `with the lock held ${JSON.stringify(command)}: ${held.stderr}`);
    const free = hook(rulesOnly, command);
    assert.equal(free.status, 0, `with no lock ${JSON.stringify(command)}: ${free.stderr}`);
  }
  for (const command of hiddenByComment) assert.equal(hook(rulesOnly, command).status, 2, `with no lock ${JSON.stringify(command)} hides nothing`);
  for (const command of refused.filter((c) => c.includes("<<") && /git (commit|add)/.test(c))) assert.equal(hook(rulesOnly, command).status, 2, `with no lock ${JSON.stringify(command)} hides nothing`);
  // a lane: its own writes pass, the main folder through cd - / a variable does not
  assert.equal(hook(lane, "git add . && git commit -m x").status, 0);
  assert.equal(hook(lane, "cd -; git commit -m x").status, 2);
  assert.equal(hook(lane, 'bash -c "git add ."').status, 0);
  assert.equal(hook(lane, `(cd ${q(root)} && git status); git commit -m x`).status, 0, "the cd inside the subshell did not last: the lane commit passes");
  assert.equal(hook(lane, `(cd ${q(root)} && git commit -m x)`).status, 2);
});

test("EXT-AC-03 MERGE_LOCK_GIT adds add, rm, mv, restore and apply to the sub-commands that write the main folder", () => {
  for (const sub of ["add", "rm", "mv", "restore", "apply"]) assert.ok(lock.MERGE_LOCK_GIT.includes(sub), sub);
  assert.deepEqual(lock.MERGE_LOCK_GIT, ["commit", "merge", "rebase", "stash", "reset", "checkout", "switch", "cherry-pick", "revert", "pull", "am", "add", "rm", "mv", "restore", "apply"]);
});

test("EXT-AC-03 the command split gives each simple command the folder it runs in: null when it is unknown", () => {
  const here = tmp("saf-split-");
  const where = (cwd) => (cwd === here ? "here" : cwd === null ? "?" : cwd.startsWith(here + sep) ? cwd.slice(here.length) : cwd);
  const s = (line) => guard.commandsOf(line, here).map((c) => [c.words.join(" "), where(c.cwd)]);
  const x = `${sep}x`;
  assert.deepEqual(s("a; b && c || d | e\nf"), [["a", "here"], ["b", "here"], ["c", "here"], ["d", "here"], ["e", "here"], ["f", "here"]]);
  assert.deepEqual(s("cd x && a; b"), [["cd x", "here"], ["a", x], ["b", x]]);
  assert.deepEqual(s("(cd x && a); b"), [["cd x", "here"], ["a", x], ["b", "here"]]);
  assert.deepEqual(s("cd - && a; cd y; b"), [["cd -", "here"], ["a", "?"], ["cd y", "?"], ["b", "?"]], "a relative cd from an unknown folder stays unknown");
  if (process.platform !== "win32") assert.deepEqual(s("cd - && cd /tmp && a").at(-1), ["a", "/tmp"], "an absolute cd makes it known again");
  assert.deepEqual(s("if x; then a; else b; fi"), [["x", "here"], ["a", "here"], ["b", "here"]]);
  assert.deepEqual(s("timeout 5 nohup env A=1 exec a b"), [["a b", "here"]]);
  assert.deepEqual(s('bash -c "a; b"; c'), [["bash -c a; b", "here"], ["a", "here"], ["b", "here"], ["c", "here"]]);
  assert.deepEqual(s("echo $(a; b) c"), [["a", "here"], ["b", "here"], ["echo $(a; b) c", "here"]]);
  assert.deepEqual(s("cat <<EOF\nnot a command\nEOF\nz"), [["cat", "here"], ["z", "here"]]);
  assert.deepEqual(s("a \\\n b"), [["a b", "here"]]);
  assert.deepEqual(s("a '\n' b; c"), [["a \n b", "here"], ["c", "here"]]);
  assert.deepEqual(s("a 2>&1; b"), [["a 2>&1", "here"], ["b", "here"]], "2>&1 is a redirection, not a background operator");
  assert.deepEqual(s("pushd x; a; popd; b"), [["pushd x", "here"], ["a", x], ["popd", x], ["b", "?"]]);
  assert.deepEqual(s(""), []);
  assert.deepEqual(s("FOO=1"), []);
  assert.deepEqual(s("command -v git"), []);
});

test("EXT-AC-03 a hostile command line (deep nesting, a long line, an open quote) is split in bounded time and never throws", () => {
  const here = tmp("saf-split-");
  const lines = ["(".repeat(5000), "nohup ".repeat(100000), "command ".repeat(100000), "FOO=1 ".repeat(100000), "$((".repeat(5000), "$[".repeat(50000), "((".repeat(50000), "<<a ".repeat(50000), "<<(".repeat(50000), "<<$(".repeat(50000), '<<"'.repeat(50001), "<<$'".repeat(50001), "$(".repeat(5000), `${"a ".repeat(200000)}`, `echo '${"x".repeat(100000)}`, '"$(' + "`".repeat(1001), "<<".repeat(3000), "a;".repeat(50000)];
  const started = Date.now();
  for (const line of lines) assert.ok(Array.isArray(guard.commandsOf(line, here)));
  assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
  assert.deepEqual(guard.commandsOf(`${"nohup ".repeat(100000)}git commit`, here).map((c) => c.words), [["git", "commit"]], "100 000 wrappers are looked through in time");
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
});

test("EXT-AC-04 a rules file that is not valid says so in one line naming the file and the field, the hook exits 0, and the merge lock still applies", () => {
  const bad = [
    ["{not json", /bash-rules\.json.*not valid JSON/],
    ["", /bash-rules\.json.*not valid JSON/],
    ['{"id":"x"}', /bash-rules\.json.*\$: expected array/],
    ['[{"id":"a","pattern":"x"}]', /bash-rules\.json.*\$\[0\]: missing required "reason"/],
    ['[{"id":"a","pattern":"x","reason":"r","allow":true}]', /bash-rules\.json.*unknown setting "allow"/],
    ['[{"id":"a","pattern":"x","reason":"r","where":"lane"}]', /bash-rules\.json.*\$\[0\]\.where: must be one of/],
    ['[{"id":"a b","pattern":"x","reason":"r"}]', /bash-rules\.json.*\$\[0\]\.id/],
    ['[{"id":"a","pattern":"","reason":"r"}]', /bash-rules\.json.*\$\[0\]\.pattern/],
    ['[{"id":"a","pattern":"x","reason":"r"},{"id":"a","pattern":"y","reason":"r"}]', /bash-rules\.json.*\$\[1\]\.id: "a" is used twice/],
    [JSON.stringify([{ id: "a", pattern: "x".repeat(guard.RULE_LIMITS.pattern + 1), reason: "r" }]), /bash-rules\.json.*\$\[0\]\.pattern: longer than/],
    [JSON.stringify([{ id: "a", pattern: "x", reason: "r".repeat(guard.RULE_LIMITS.reason + 1) }]), /bash-rules\.json.*\$\[0\]\.reason: longer than/],
    [JSON.stringify(Array.from({ length: guard.RULE_LIMITS.rules + 1 }, (_, i) => ({ id: `r${i}`, pattern: "x", reason: "r" }))), /bash-rules\.json.*more than/],
  ];
  for (const [text, want] of bad) {
    const { root } = project(text);
    const r = hook(root, "git push --force origin x");
    assert.equal(r.status, 0, `${text.slice(0, 60)}: ${r.stderr}`);
    assert.equal(lines(r).length, 1, `${text.slice(0, 60)}: ${r.stderr}`);
    assert.match(r.stderr, want);
    assert.match(r.stderr, /project rules were not applied/);
  }
  const { root } = project("{not json");
  holdLock(root);
  const locked = hook(root, "git commit -m x");
  assert.equal(locked.status, 2, "a broken rules file never loosens the merge lock");
  assert.match(locked.stderr, /merge of T-M9-09 is running/);
  assert.equal(hook(root, "git status").status, 0);
  assert.equal(lines(hook(root, "git status")).length, 1, "the problem is said once per call");
});

test("EXT-AC-04 a rule with a pattern that is not a regular expression is skipped with one line naming it; the valid rules still apply", () => {
  const { root } = project([{ id: "broken", pattern: "(", reason: "r" }, { id: "also-broken", pattern: "[", reason: "r" }, NO_FORCE]);
  const hit = hook(root, "git push --force origin x");
  assert.equal(hit.status, 2);
  assert.equal(hit.stderr.trim(), "no-force: force-push is never allowed here", "a refusal is one line: the skipped rules are not mixed in");
  const ok = hook(root, "git push origin x");
  assert.equal(ok.status, 0);
  assert.equal(lines(ok).length, 2, "one line per skipped rule");
  assert.match(ok.stderr, /bash-rules\.json: rule "broken" skipped — the pattern is not a valid regular expression/);
  assert.match(ok.stderr, /rule "also-broken" skipped/);
});

test("EXT-AC-04 a pattern that would backtrack for ever is stopped by a time limit, skipped with a line, and the hook still answers", () => {
  const slow = { id: "slow", pattern: "(a|aa)+$", reason: "r" };
  const { root } = project([slow, NO_FORCE]);
  const started = Date.now();
  const r = hook(root, `echo ${"a".repeat(80)}b`);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
  assert.match(r.stderr, /rule "slow" skipped — it took longer than \d+ ms/);
  assert.equal(lines(r).length, 1, "one line, however many commands it was tried on");
  assert.equal(hook(root, `echo ${"a".repeat(80)}b; git push --force x`).status, 2, "the other rules still apply");
});

test("EXT-AC-04 the hook never blocks on its own bug: input that is not JSON, has no command or is not an object exits 0 with one line", () => {
  const { root } = project([NO_FORCE]);
  for (const input of ["{not json", "null", "[]", "{}", '{"tool_input":{"command":5}}', '{"tool_input":null}', "", "7"]) {
    const r = spawnSync(process.execPath, [SAF, "hook", "pre-bash"], { cwd: root, encoding: "utf8", input });
    assert.equal(r.status, 0, `${input}: ${r.stderr}`);
    assert.equal(lines(r).length, 1, input);
  }
  assert.equal(guard.commandsOf(undefined, "/x").length, 0);
});

test("EXT-AC-04 the rules are read from the project's own folder only: a link to a file outside the project, or a folder that is a link out, is not followed", (t) => {
  const outside = tmp("saf-outside-");
  write(outside, RULES, [{ id: "outside", pattern: ".", reason: "from outside" }]);
  const a = gitRepo();
  mkdirSync(join(a, "tools"), { recursive: true });
  try {
    symlinkSync(outside, join(a, EXTENSION_DIR), "junction");
  } catch {
    return t.skip("this system does not let the test make a link");
  }
  const viaFolder = hook(a, "ls");
  assert.equal(viaFolder.status, 0, viaFolder.stderr);
  assert.match(viaFolder.stderr, /bash-rules\.json.*outside the project/);
  const b = gitRepo();
  mkdirSync(join(b, EXTENSION_DIR), { recursive: true });
  try {
    symlinkSync(join(outside, RULES), join(b, EXTENSION_DIR, RULES), "file");
  } catch {
    return t.skip("this system does not let the test make a file link");
  }
  const viaFile = hook(b, "ls");
  assert.equal(viaFile.status, 0, viaFile.stderr);
  assert.match(viaFile.stderr, /bash-rules\.json.*outside the project/);
  assert.equal(realpathSync(join(a, EXTENSION_DIR)).startsWith(realpathSync(a) + sep), false);
});

test("EXT-AC-04 a rules file over the size limit is not read; the reason a refusal prints is one plain line", () => {
  const big = project(JSON.stringify([{ id: "a", pattern: "x", reason: "r", note: "y".repeat(guard.RULE_LIMITS.file) }]));
  const r = hook(big.root, "ls");
  assert.equal(r.status, 0);
  assert.match(r.stderr, /bash-rules\.json.*larger than/);
  const { root } = project([{ id: "nl", pattern: "^zzz", reason: "line one\nline two\u001b[31m red" }]);
  const hit = hook(root, "zzz");
  assert.equal(hit.status, 2);
  assert.equal(lines(hit).length, 1);
  assert.equal(hit.stderr.trim(), "nl: line one line two [31m red");
});

test("EXT-AC-04 a project rule file with no rules, and a project with no extension folder, change nothing", () => {
  const { root } = project([]);
  const r = hook(root, "git push --force");
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  const none = project();
  const n = hook(none.root, "git push --force");
  assert.equal(n.status, 0);
  assert.equal(n.stderr, "");
  assert.equal(guard.loadRules(none.root).present, false);
  assert.deepEqual(guard.loadRules(root).rules, []);
});

test("EXT-AC-04 the example rules of docs/extensions.md are a valid rules file, and each one refuses its command and lets the harmless one through", () => {
  const doc = readFileSync(join(REPO, "docs", "extensions.md"), "utf8").replace(/\r\n/g, "\n");
  const example = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
  assert.ok(example, "the page has a json example");
  const { root } = project(example);
  const loaded = guard.loadRules(root);
  assert.deepEqual(loaded.problems, []);
  const cases = {
    "no-live-db": ["psql -h db.prod.example.com app", "psql -h localhost app_test"],
    "no-yes-on-db-tool": ["prisma migrate reset --yes", "prisma migrate dev"],
    "no-sql-without-where": ['psql app_test -c "DELETE FROM users"', 'psql app_test -c "DELETE FROM users WHERE id = 1"'],
    "no-force-push": ["git push --force origin x", "git push origin x"],
    "no-worktree-prune": ["git worktree prune", "git worktree list"],
    "no-pkill": ["pkill -f vite", "pgrep node"],
    "no-rm-r": ["rm -rf build", "rm -rf /tmp/build"],
  };
  assert.deepEqual(loaded.rules.map((r) => r.id).sort(), Object.keys(cases).sort(), "every example has a case here");
  for (const [id, [refused, fine]] of Object.entries(cases)) {
    const r = hook(root, refused);
    assert.equal(r.status, 2, `${id}: ${refused}`);
    assert.match(r.stderr, new RegExp(`^${id}: `));
    assert.equal(hook(root, fine).status, 0, `${id}: ${fine}`);
  }
});

test("EXT-AC-04 a rule that fails to run says why (not the time limit), and the error text of docs/extensions.md is the one the engine prints", () => {
  const found = guard.matchRules([{ id: "odd", pattern: Symbol("p"), reason: "r", where: "any" }], guard.commandsOf("ls", "/x"));
  assert.equal(found.hit, null);
  assert.equal(found.problems.length, 1);
  assert.match(found.problems[0], /rule "odd" skipped — it could not be run \(/);
  assert.doesNotMatch(found.problems[0], /longer than/);
  const { root } = project('[{"id":"a","pattern":"x"}]');
  const field = /\(([^)]*)\) — project rules were not applied/.exec(guard.loadRules(root).problems[0])[1];
  const doc = readFileSync(join(REPO, "docs", "extensions.md"), "utf8");
  assert.ok(doc.includes(field), `docs/extensions.md shows ${field}`);
  assert.doesNotMatch(doc, /\d+ (KiB|ms|rules|characters)|\d+ seconds/, "the limits live in RULE_LIMITS, not in the page");
});
