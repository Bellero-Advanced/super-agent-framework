import { currentFileApprovals } from "./approvals.mjs";
import { UI_PATHS, hasUiRule } from "./config.mjs";
import { rowsForCard } from "./backlog.mjs";
import { diskIo } from "./plan.mjs";
import { listRepoFiles } from "./git.mjs";
import { isAgentLoaded } from "./docs.mjs";
import { expandBraces, globToRegExp, matchesAny, toGlob, touchOverlaps } from "./glob.mjs";
import { codeSpans, findSection, sections } from "./markdown.mjs";
import { parseSpecScenarios } from "./matrix.mjs";
import { BRIEF_DIR, CRITERIA_HEADINGS, OWNER_QUESTION_HEADINGS, OWNER_WAIT_RULES, RISK_TRIGGER, criteriaCommands, hasRiskTrigger, riskItems, tastePicked } from "./plan.mjs";
import { isTestFile } from "./scenarios.mjs";

/**
 * Card lint — docs/specs/card-lint.md (D-027). Static checks of a card before it starts: the card, the files it names
 * and the plan are read; no command is ever run and nothing is written. `task:start` refuses a card with an error.
 * Files are read through `io` ({ has(rel), read(rel), list(rel), files() }) — `lintIo(root)` is the project on disk.
 */

/** Rules 2-11 and 12: id → level and message. A finding line is `<card id> <level> <rule>: <message>`. Data, not logic. */
export const LINT_RULES = {
  "dont-touch-shadow": { level: "error", message: (touch, dont) => `touch "${touch}" is fully covered by dont_touch "${dont}" — the card could never change it` },
  "script-missing": { level: "error", message: (cmd, script) => `\`${cmd}\` runs the script "${script}", which package.json does not have` },
  "script-new": { level: "warn", message: (cmd, script) => `\`${cmd}\` runs the script "${script}", which package.json does not have yet — the card adds it (package.json is in touch)` },
  "file-missing": { level: "error", message: (cmd, file) => `\`${cmd}\` names ${file}, which does not exist and no touch entry covers` },
  "test-alone": { level: "error", message: (cmd, files) => `\`${cmd}\` names several files and ${files.join(", ")} does not exist yet — node --test skips a missing file and still exits 0; give each new test file its own command` },
  pipe: { level: "error", message: (cmd, unreadable) => (unreadable ? `\`${cmd}\`: cannot read the quoting — close every quote` : `\`${cmd}\` has a | outside quotes — the exit code is the last command's, so a failure on the left is hidden (and | head can close the pipe early)`) },
  "spec-missing": { level: "error", message: (spec) => `spec ${spec} does not exist` },
  "scenario-unknown": { level: "error", message: (id) => `scenario ${id} is in the acceptance table of none of the card's specs` },
  "scenario-no-spec": { level: "warn", message: () => "the card has scenarios but no spec: — the ids cannot be checked" },
  "touch-tests": { level: "warn", message: (list) => `these tests read files this card changes — add them to touch if the change breaks them: ${list}` },
  "touch-docs": { level: "warn", message: (list) => `these docs and test helpers name files this card changes — add them to touch if the change makes them wrong: ${list}` },
  "backlog-open": { level: "warn", message: (row) => `open review-backlog row ${row.id} on ${row.file} (${row.note}) — fold it in and name ${row.id} in the card, or leave it open` },
  "approved-file": { level: "warn", message: (path, a) => `${path} has a current owner approval (${a.target} #${a.n}) — changing it needs a new owner approval` },
  "live-order": { level: "warn", message: () => "role release-operator without live: true — a card that acts on a live system sets live: true and names the active allow orders in orders: (docs/plan/orders.md)" },
  "brief-missing": { level: "warn", message: (mid) => `milestone ${mid} has no brief: — write ${BRIEF_DIR}/${mid}.md from ${BRIEF_DIR}/_template.md (who it is for, the job, one outcome signal) and set brief: in the milestone file` },
  "risk-trigger": { level: "warn", message: (mid, item) => `a risk of ${mid} names no "${RISK_TRIGGER.en}:" — add what fires it and what we do: "${item.length > 60 ? `${item.slice(0, 60)}…` : item}"` },
  "ready-pick": { level: "error", message: (taste) => `depends on taste card ${taste}, which has no recorded owner pick — the owner picks an option first, then task:approve ${taste} --files <mock files> --pick <option> --said "<words>"` },
  "ready-question": { level: "error", message: (n) => `the card has ${n} unanswered item(s) under "## ${OWNER_QUESTION_HEADINGS[0]}" — the owner answers, then tick each item ([x])` },
  "ready-scenarios": { level: "warn", message: (spec, n) => `spec ${spec} lists ${n} acceptance scenario(s) but the card has no scenarios: — name the ones it builds so each gets a test` },
  "dev-server": { level: "warn", message: (why) => `${why} — add dev_server: required (the agent starts the dev server on the lane's port), allowed or none to the card's frontmatter` },
  "path-requires": { level: "warn", message: (why, need) => `${why} — ${need}` }, // the level is the entry's own (workflow.lintRequires, rule 14)
  "package-unreadable": { level: "warn", message: () => "package.json cannot be read as JSON — the script checks of \"Done when\" are skipped" },
  "risk-missing": { level: "warn", message: (why) => `${why} — add risk: high to the card's frontmatter (the stronger builder and a fresh reviewer, docs/specs/model-pairing.md)` },
  "lint-mark": { level: "error", message: (text) => text },
  "card-unlisted": { level: "error", message: (file, id) => `no milestone lists this card yet — add the line "  - ${id}" under cards: in ${file}, then run task:state --check` }, // spec parallel-sessions rule 5
};

/** `listed`: how many test names `touch-tests` prints before "and <n> more". */
export const LINT_LIMITS = { listed: 8 };

/** Rule 15 of docs/specs/sdlc-artifacts.md: the rules about the card as a whole that a "Done when" line can silence with `— lint ok: <rule>: <reason>` (`ready-pick` and `ready-question` cannot — only the owner's answer clears them, and a mark naming one is a `lint-mark` error). */
export const LINT_SILENCEABLE = ["dev-server", "path-requires", "ready-scenarios", "package-unreadable", "touch-docs"];

/** Rule 9: file names so common that a test mentioning one says nothing about the card (`touch-tests` leaves them out). */
export const LINT_COMMON_NAMES = ["package.json", "package-lock.json", "CLAUDE.md", "README.md", "CHANGELOG.md", "LICENSE", ".gitignore", "index.js", "index.mjs", "index.ts"];

/** Rule 9: where a project's test files are when `stack.commands.testFiles` holds no glob. */
export const LINT_TEST_GLOBS = ["test/**", "**/*.test.*"];

/** Rule 15: Markdown files `touch-docs` leaves out — the designer owns the plan, the archive and the specs, and the card already edits the changelog. */
export const LINT_DOC_SKIP = ["docs/plan/**", "docs/archive/**", "docs/specs/**", "CHANGELOG.md"];

/** Rule 4: words of a package manager's own commands that are not a script name (`pnpm install` is not a script). */
const PM_COMMANDS = ["install", "i", "add", "remove", "rm", "update", "up", "exec", "dlx", "init", "publish", "pack", "link", "unlink", "audit", "outdated", "list", "ls", "why", "cache", "config", "create", "workspace", "workspaces", "global", "info", "login", "logout", "version"];

/** Rule 5: `node` options that take the next word as their value (`--flag=value` is one word and needs no entry). */
const NODE_VALUE_FLAGS = ["-r", "--require", "--import", "--loader", "--experimental-loader", "--conditions", "-C", "--env-file", "--test-name-pattern", "--test-reporter", "--test-reporter-destination", "--test-concurrency", "--test-timeout", "--test-skip-pattern"];
/** Rule 5: options after which the next word is code, not a file. */
const NODE_CODE_FLAGS = ["-e", "-p", "--eval", "--print", "-pe", "-ep"];

const GLOB_CHARS = /[*?[{]/;
const MARK = /lint ok:\s*(.*)$/i;

// ── the shell, read without running it ───────────────────────────────────────

/**
 * Reads a command line the way a shell would split it, without running anything: single quotes, double quotes and
 * backslash escapes are honoured. → { tokens: [{ word } | { op }], unreadable } — `op` is `|` `||` `&&` `;` `&` or a
 * redirect (`>` `<`; its target word and a leading file number are dropped). An unclosed quote sets `unreadable`.
 */
export function shellTokens(cmd) {
  const tokens = [];
  let cur = null;
  let quote = null;
  let skip = false; // the word after a redirect is its target
  const flush = () => {
    if (cur === null) return;
    if (skip) skip = false;
    else tokens.push({ word: cur });
    cur = null;
  };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else cur += ch;
    } else if (quote === '"') {
      if (ch === "\\" && i + 1 < cmd.length) cur += cmd[++i];
      else if (ch === '"') quote = null;
      else cur += ch;
    } else if (ch === "\\") {
      cur = (cur ?? "") + (i + 1 < cmd.length ? cmd[++i] : ch);
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      cur ??= "";
    } else if (/\s/.test(ch)) {
      flush();
    } else if (ch === "|" || ch === "&" || ch === ";") {
      flush();
      const two = cmd.slice(i, i + 2);
      if (two === "||" || two === "&&") {
        tokens.push({ op: two });
        i++;
      } else {
        tokens.push({ op: ch });
      }
    } else if (ch === ">" || ch === "<") {
      if (cur !== null && /^\d+$/.test(cur)) cur = null; // `2>` — the file number belongs to the redirect
      flush();
      while (/[<>&]/.test(cmd[i + 1] ?? "")) i++;
      tokens.push({ op: ch });
      skip = true;
    } else {
      cur = (cur ?? "") + ch;
    }
  }
  flush();
  return { tokens, unreadable: quote !== null };
}

/** Rule 7: `{ pipe, unreadable }` — a `|` outside quotes that is not part of `||`; `unreadable` when a quote is never closed. */
export function unquotedPipe(cmd) {
  const { tokens, unreadable } = shellTokens(cmd);
  return { pipe: tokens.some((t) => t.op === "|"), unreadable };
}

/** The simple commands of a line: the words between control operators. */
function segments(tokens) {
  const out = [[]];
  for (const t of tokens) {
    if (t.op === "<" || t.op === ">") continue;
    if (t.op) out.push([]);
    else out[out.length - 1].push(t.word);
  }
  return out.filter((s) => s.length);
}

const strip = (words) => {
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  return words.slice(i);
};
const clean = (p) => p.replace(/^\.\//, "");

/** Rule 4: the package script a simple command runs, or null. */
function scriptOf(words, pm) {
  const [exe, a] = words;
  if (exe !== pm) return null;
  const firstWord = (list) => list.find((w) => !w.startsWith("-"));
  if (pm === "npm") {
    if (["test", "t", "tst"].includes(a)) return "test";
    return ["run", "run-script", "rum", "urn"].includes(a) ? firstWord(words.slice(2)) ?? null : null;
  }
  if (pm === "bun") return a === "run" ? firstWord(words.slice(2)) ?? null : null;
  if (a === "test") return "test";
  if (a === "run") return firstWord(words.slice(2)) ?? null;
  return a && !a.startsWith("-") && !PM_COMMANDS.includes(a) ? a : null;
}

/** Rules 5-6: `node <file>` or `node --test <file>…` → { test, files } with the files as written, or null for anything else. */
function nodeFiles(words) {
  if (words[0] !== "node") return null;
  let test = false;
  const files = [];
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (NODE_CODE_FLAGS.includes(w)) return { test, files: [] };
    if (w === "--test") test = true;
    else if (NODE_VALUE_FLAGS.includes(w)) i++;
    else if (w.startsWith("-")) continue;
    else {
      files.push(w);
      if (!test) break; // after the script file the words are the script's own arguments
    }
  }
  return { test, files };
}

// ── the card ─────────────────────────────────────────────────────────────────

/** The "Done when" items of a card text: the command and the `lint ok` mark that follows it (`{ rule, reason }` or null). */
function doneItems(src) {
  const out = [];
  for (const l of findSection(sections(src), CRITERIA_HEADINGS) ?? []) {
    if (l.inFence) continue;
    const [cmd] = criteriaCommands([l]);
    if (!cmd) continue;
    const item = l.text.match(/^\s*[-*]\s+(.+)$/)?.[1]?.trim() ?? "";
    const first = codeSpans(item)[0];
    const rest = first && first.start === 0 ? item.slice(first.end) : "";
    const said = rest.match(MARK)?.[1].trim();
    let mark = null;
    if (said !== undefined) {
      const m = said.match(/^([^\s:]+)\s*:\s*(\S.*)$/);
      mark = m ? { rule: m[1], reason: m[2].trim(), raw: said } : { rule: said.split(/[\s:]/)[0] ?? "", reason: "", raw: said };
    }
    out.push({ cmd, mark });
  }
  return out;
}

const fixedPrefix = (p) => {
  const at = p.search(/[*?]/);
  return at < 0 ? p : p.slice(0, at);
};

/** Rule 3: does `dont` fully cover `touch`? Same pattern · a literal path the glob matches · a glob whose fixed prefix is inside a folder glob. */
function shadows(touch, dont) {
  if (touch === dont) return true;
  const ts = expandBraces(toGlob(touch));
  const ds = expandBraces(toGlob(dont));
  if (!ts || !ds) return false;
  return ts.every((t) =>
    ds.some((d) => {
      if (t === d || d === "**") return true;
      if (!/[*?]/.test(t)) return globToRegExp(d).test(t);
      const folder = d.match(/^([^*?]*)\/\*\*$/)?.[1];
      return folder !== undefined && fixedPrefix(t).startsWith(`${folder}/`);
    }),
  );
}

/** Does `text` mention the file `name` as a whole name (not the tail of another name)? */
function mentions(text, name) {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (!/[A-Za-z0-9_.-]/.test(text[at - 1] ?? "") && !/[A-Za-z0-9_-]/.test(text[at + name.length] ?? "")) return true;
  }
  return false;
}

const testGlobs = (config) => {
  const own = String(config?.stack?.commands?.testFiles ?? "").split(/\s+/).filter((w) => /[*?]/.test(w));
  return own.length ? own : LINT_TEST_GLOBS;
};

/** Rules 9 and 15: the file names of the non-test, non-glob entries of the card's touch that a text can name (`LINT_COMMON_NAMES` left out). */
function changedNames(plan, card) {
  return card.touch
    .filter((t) => !/[*?{]/.test(t) && !t.endsWith("/") && !isTestFile(t) && !matchesAny(t, testGlobs(plan.config)))
    .map((t) => t.split("/").pop())
    .filter((n) => !LINT_COMMON_NAMES.includes(n));
}

const ownTestGlobs = (config) => String(config?.stack?.commands?.testFiles ?? "").split(/\s+/).filter((w) => /[*?]/.test(w));

const readOrNull = (io) => (rel) => {
  try {
    return io.read(rel);
  } catch {
    return null;
  }
};

/**
 * Rule 9 (`touch-tests`): the test files outside the card's touch that name a file the card's touch lists — all of them, in
 * the order of `io.files()`. `task:verify --quick` (docs/specs/fix-rounds.md rule 1) runs them with the card's own tests.
 */
export function touchTests(plan, card, io, read = readOrNull(io)) {
  const names = changedNames(plan, card);
  if (!names.length || !io.files) return [];
  const own = ownTestGlobs(plan.config);
  const tests = io.files().filter((f) => (isTestFile(f) || matchesAny(f, own)) && !matchesAny(f, card.touch) && !matchesAny(f, card.dontTouch));
  return tests.filter((f) => {
    const text = read(f);
    return text !== null && names.some((n) => mentions(text, n));
  });
}

/**
 * Rule 15 (`touch-docs`): the Markdown files (outside `LINT_DOC_SKIP`) and the test helpers outside the card's touch and
 * dont_touch that name a file the card's touch lists — agent-loaded docs first, then the order of `io.files()`. Reads only.
 */
export function touchDocs(plan, card, io, read = readOrNull(io)) {
  const names = changedNames(plan, card);
  if (!names.length || !io.files) return [];
  const globs = testGlobs(plan.config);
  const own = ownTestGlobs(plan.config);
  const hits = io.files().filter((f) => {
    if (matchesAny(f, card.touch) || matchesAny(f, card.dontTouch)) return false;
    const doc = f.endsWith(".md") && !matchesAny(f, LINT_DOC_SKIP);
    const helper = !f.endsWith(".md") && matchesAny(f, globs) && !isTestFile(f) && !matchesAny(f, own);
    if (!doc && !helper) return false;
    const text = read(f);
    return text !== null && names.some((n) => mentions(text, n));
  });
  return [...hits.filter(isAgentLoaded), ...hits.filter((f) => !isAgentLoaded(f))];
}

/**
 * Lint one card. → findings `{ id, level, rule, message }` in the order: shadows · "Done when" items · specs ·
 * touch-tests · backlog · approvals. Never throws for a file it cannot read — that rule finds nothing.
 */
export function lintCard(plan, card, io) {
  const out = [];
  const add = (rule, ...args) => out.push({ id: card.id, level: LINT_RULES[rule].level, rule, message: LINT_RULES[rule].message(...args) });
  const read = (rel) => {
    try {
      return io.read(rel);
    } catch {
      return null;
    }
  };

  for (const t of card.touch) {
    const d = card.dontTouch.find((x) => shadows(t, x));
    if (d) add("dont-touch-shadow", t, d);
  }

  const src = read(card.file) ?? "";
  const items = doneItems(src);
  const silenced = new Set(items.filter((i) => i.mark?.reason && Object.hasOwn(LINT_RULES, i.mark.rule)).map((i) => i.mark.rule));
  const addCard = (rule, ...args) => {
    if (!(LINT_SILENCEABLE.includes(rule) && silenced.has(rule))) add(rule, ...args);
  };
  const pm = plan.config?.stack?.packageManager ?? "npm";
  let scripts = null;
  if (io.has("package.json")) {
    try {
      const text = read("package.json");
      if (text === null) throw new Error("package.json cannot be read"); // an unreadable file is not an empty one: no script check at all
      scripts = JSON.parse(text).scripts ?? {};
    } catch {
      if (pm !== "none") addCard("package-unreadable");
    }
  }
  const covered = (file) => matchesAny(file, card.touch);
  for (const item of items) {
    const found = [];
    const note = (rule, ...args) => found.push([rule, args]);
    const { tokens, unreadable } = shellTokens(item.cmd);
    if (unreadable || tokens.some((t) => t.op === "|")) note("pipe", item.cmd, unreadable);
    let moved = false; // after `cd` the paths are not the project's
    for (const raw of segments(tokens)) {
      const words = strip(raw);
      if (words[0] === "cd") moved = true;
      const script = scripts && pm !== "none" && !moved ? scriptOf(words, pm) : null; // after `cd` the package.json is not the project's
      if (script && !Object.hasOwn(scripts, script)) note(covered("package.json") ? "script-new" : "script-missing", item.cmd, script);
      const node = nodeFiles(words);
      if (!node || moved) continue;
      const files = node.files.filter((f) => !GLOB_CHARS.test(f) && !f.startsWith("..") && !/^([A-Za-z]:|\/)/.test(f)).map(clean);
      const missing = files.filter((f) => !io.has(f));
      for (const f of missing) if (!covered(f)) note("file-missing", item.cmd, f);
      if (node.test && files.length >= 2 && missing.length) note("test-alone", item.cmd, missing);
    }
    const bad = item.mark && !Object.hasOwn(LINT_RULES, item.mark.rule) ? "names no lint rule" : item.mark && !item.mark.reason ? "needs a reason" : item.mark?.rule === "lint-mark" ? "cannot silence lint-mark" : OWNER_WAIT_RULES.includes(item.mark?.rule) ? `cannot silence ${item.mark.rule} — only the owner's answer clears it` : null;
    if (bad) {
      add("lint-mark", `"— lint ok: ${item.mark.raw}" ${bad} — write \`— lint ok: <rule>: <reason>\` with a rule of: ${Object.keys(LINT_RULES).filter((r) => r !== "lint-mark").join(", ")}`);
    }
    for (const [rule, args] of found) if (bad || item.mark?.rule !== rule) add(rule, ...args);
  }

  const specs = card.spec.map((s) => s.split("#")[0] ?? s);
  const present = specs.filter((s) => io.has(s));
  for (const s of specs) if (!present.includes(s)) add("spec-missing", s);
  if (card.scenarios.length && !specs.length) add("scenario-no-spec");
  if (card.scenarios.length && present.length) {
    const known = new Set(present.flatMap((s) => parseSpecScenarios(read(s) ?? "", s).scenarios.map((x) => x.id)));
    for (const id of card.scenarios) if (!known.has(id)) add("scenario-unknown", id);
  }

  // rules 9-11: ready — a card waits for the owner's pick, the owner's answers, and names the scenarios its spec lists
  for (const d of card.depends) if (plan.cards.get(d)?.taste && !tastePicked(plan, d)) add("ready-pick", d);
  if (card.openQuestions) add("ready-question", card.openQuestions);
  if (!card.scenarios.length) {
    for (const s of present) {
      const n = parseSpecScenarios(read(s) ?? "", s).scenarios.length;
      if (n) {
        addCard("ready-scenarios", s, n);
        break;
      }
    }
  }

  // rule 12: a UI card (its touch overlaps the UI rule's paths) or a taste card says whether the agent starts the dev server
  if (!card.devServer) {
    if (card.taste) addCard("dev-server", "a taste card is judged by sight");
    else if (plan.config && hasUiRule(plan.config) && touchOverlaps(card.touch, UI_PATHS).length) addCard("dev-server", "the card touches UI files");
  }

  // rule 14: the project's own demands (workflow.lintRequires) on a card whose touch overlaps an entry's glob
  for (const e of plan.config?.workflow?.lintRequires ?? []) {
    if (silenced.has("path-requires") || !touchOverlaps(card.touch, [e.touch]).length) continue;
    const needs = [];
    if (e.command && !items.some((i) => i.cmd.includes(e.command))) needs.push(`a "Done when" command with \`${e.command}\``);
    if (e.file && !covered(e.file)) needs.push(`${e.file} in touch`);
    if (needs.length) out.push({ id: card.id, level: e.level, rule: "path-requires", message: LINT_RULES["path-requires"].message(e.why, `the card touches ${e.touch} and needs ${needs.join(" and ")}`) });
  }

  const hits = touchTests(plan, card, io, read);
  if (hits.length) {
    const shown = hits.slice(0, LINT_LIMITS.listed);
    add("touch-tests", `${shown.join(", ")}${hits.length > shown.length ? `, and ${hits.length - shown.length} more` : ""}`);
  }

  const docs = touchDocs(plan, card, io, read);
  if (docs.length) {
    const shown = docs.slice(0, LINT_LIMITS.listed);
    addCard("touch-docs", `${shown.join(", ")}${docs.length > shown.length ? `, and ${docs.length - shown.length} more` : ""}`);
  }

  for (const row of rowsForCard(card, plan.backlog?.rows ?? [])) if (!new RegExp(`(?<![\\w-])${row.id}(?!\\d)`).test(src)) add("backlog-open", row);

  if (card.role === "release-operator" && !card.live) add("live-order");

  // model-pairing rule 6: a live card, or one touching workflow.riskPaths, that does not say risk: high
  if (card.risk !== "high") {
    const riskPaths = plan.config?.workflow?.riskPaths ?? [];
    const hit = riskPaths.length ? touchOverlaps(card.touch, riskPaths)[0]?.[0] : undefined;
    if (card.live) add("risk-missing", "the card is live: true");
    else if (hit) add("risk-missing", `touch ${hit} is in workflow.riskPaths`);
  }

  const m = plan.milestones.find((x) => x.id === card.milestone);
  if (m && (m.status === "planned" || m.status === "active")) {
    if (!m.brief) add("brief-missing", m.id);
    for (const item of riskItems(m)) if (!hasRiskTrigger(item)) add("risk-trigger", m.id, item);
  }

  if (plan.approvals) {
    for (const [path, a] of [...currentFileApprovals(plan.approvals)].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      if (covered(path) && !matchesAny(path, card.dontTouch)) add("approved-file", path, a);
    }
  }
  return out;
}

/** The ids `task:lint` takes with no argument: cards without evidence in the active milestone and in every planned one. */
export function defaultLintIds(plan) {
  const ids = [];
  for (const m of plan.milestones) {
    if (m.status !== "active" && m.status !== "planned") continue;
    for (const id of m.cards) if (plan.cards.has(id) && !plan.evidence.has(id) && !ids.includes(id)) ids.push(id);
  }
  return [...ids, ...[...(plan.unlisted?.keys() ?? [])].sort()];
}

/** Rule 5 of parallel-sessions: the one finding of a card file no milestone lists yet. */
export const unlistedFinding = (plan, card) => ({ id: card.id, level: "error", rule: "card-unlisted", message: LINT_RULES["card-unlisted"].message(plan.milestones.find((m) => m.id === card.milestone)?.file ?? `docs/plan/milestones/${card.milestone}.md`, card.id) });

/** Lint the named cards (no ids → `defaultLintIds`). → { ids, findings, errors, warnings } */
export function lintPlan(plan, ids, io) {
  const cache = new Map();
  const cached = { ...io, read: (rel) => (cache.has(rel) ? cache.get(rel) : cache.set(rel, io.read(rel)).get(rel)) };
  const picked = ids?.length ? ids : defaultLintIds(plan);
  const findings = picked.flatMap((id) => (plan.cards.has(id) ? lintCard(plan, plan.cards.get(id), cached) : plan.unlisted?.has(id) ? [unlistedFinding(plan, plan.unlisted.get(id))] : []));
  return { ids: picked, findings, errors: findings.filter((f) => f.level === "error").length, warnings: findings.filter((f) => f.level === "warn").length };
}

/** Rule 1: one printable line per finding. */
export const lintLine = (f) => `${f.id} ${f.level === "error" ? "error" : "warn"} ${f.rule}: ${f.message}`;

/** The project on disk as `lintCard` reads it: the plan's `io` plus the project's files (tracked and not ignored). */
export const lintIo = (root) => ({ ...diskIo(root), files: () => listRepoFiles(root) });
