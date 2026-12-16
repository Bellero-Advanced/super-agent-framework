import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import vm from "node:vm";
import { SAF_DIR, EXTENSION_DIR } from "./config.mjs";
import { validate } from "./schema.mjs";

/**
 * The Bash hook's two halves (docs/specs/extension-points.md rules 4-8): the split of a command line into simple commands, each with the folder it runs in,
 * and the project's own rules from `tools/saf-local/bash-rules.json`. Nothing here runs a command, a file of the project or anything from the network:
 * the rules are data (a text pattern and a sentence), matched against the text of each simple command.
 */

/** Data, not logic: the rules file inside EXTENSION_DIR and the schema it is checked with. */
export const RULES_FILE = "bash-rules.json";
export const RULES_SCHEMA = join(SAF_DIR, "schema", "bash-rules.schema.json");

/** Data, not logic: what one rules file and one match may cost (a rule is the project's text, so it is limited like any other input). */
export const RULE_LIMITS = {
  rules: 200, // rules in the file
  pattern: 500, // characters of one pattern
  reason: 300, // characters of one reason
  file: 65536, // bytes of the file
  matchMs: 100, // one pattern on one command
  totalMs: 3000, // all patterns on all commands of one hook call
  depth: 24, // nested ( ), $( ), backticks and bash -c
};

/** Data, not logic: the words that start a command line without being the command (`then git commit`), and the lines that are only syntax. */
const KEYWORDS = ["!", "{", "}", "if", "then", "else", "elif", "do", "while", "until"];
const SYNTAX_ONLY = ["fi", "done", "esac", "for", "select", "case", "in", "[["];
/** Data, not logic: commands that run the next command (rule 6): the options that take a value, whether `VAR=x` words follow, how many plain words (the `5` of `timeout 5`). */
const WRAPPERS = {
  env: { assign: true, value: ["-u", "-C", "-S"] },
  command: { query: ["-v", "-V"] },
  sudo: { value: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "-r", "-t"] },
  time: {},
  nice: { value: ["-n"] },
  ionice: { value: ["-c", "-n", "-p"] },
  nohup: {},
  exec: { value: ["-a"] },
  timeout: { value: ["-s", "-k"], plain: 1 },
  setsid: {},
  stdbuf: { value: ["-i", "-o", "-e"] },
  builtin: {},
};
/** Data, not logic: shells that run the word after `-c` as a command line. */
const SHELLS = ["bash", "sh", "zsh", "dash", "ksh", "ash"];
/** Data, not logic: words that change the folder the next command runs in. */
const CD = ["cd", "pushd", "popd"];
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
/** A word that makes the target of a `cd` unknown: `~`, a variable, a substitution, a pattern. */
const UNKNOWN_TARGET = /^~|[$`*?[\]]/;

const base = (word) => basename(String(word).replace(/\\/g, "/")).toLowerCase().replace(/\.exe$/, "");

/** The folder after `cd`/`pushd`/`popd` words, or null when it is not known (`cd -`, `cd ~`, `cd $VAR`, a bare `cd`, `popd`, a relative path from an unknown folder). */
function cdTarget(words, cwd) {
  if (base(words[0]) === "popd") return null;
  const args = words.slice(1);
  let k = 0;
  while (k < args.length && args[k].startsWith("-") && args[k] !== "-") if (args[k++] === "--") break;
  const target = args[k];
  if (target === undefined || target === "-" || UNKNOWN_TARGET.test(target)) return null;
  if (isAbsolute(target)) return resolve(target);
  return cwd === null ? null : resolve(cwd, target);
}

/** Where `words` goes on after the wrapper that starts at `at` (`timeout 5`, `env A=1`, `sudo -u x`): an index, or -1 for a query (`command -v git` runs nothing). Only the wrapper's own option words are read. */
function unwrap(words, at, spec) {
  let i = at + 1;
  for (; i < words.length; i++) {
    const w = words[i];
    if (spec.assign && ASSIGN.test(w)) continue;
    if (w === "--") {
      i++;
      break;
    }
    if (!w.startsWith("-") || w === "-") break;
    if (spec.query?.includes(w)) return -1;
    if (spec.value?.includes(w)) i++;
  }
  return Math.min(i + (spec.plain ?? 0), words.length);
}

/** The index of the first word that is not a leading keyword, a `VAR=x` word or the head of a function definition (`function name`). */
function skipLeading(words, at, only = false) {
  let i = at;
  while (i < words.length) {
    if (ASSIGN.test(words[i]) || (!only && KEYWORDS.includes(words[i]))) i++;
    else if (!only && words[i] === "function") i += 2;
    else break;
  }
  return i;
}

/**
 * One command line as a list of `{ words, raw, cwd }` — the simple commands in order of appearance, `words` without the leading keywords, variable
 * assignments and wrappers (`then`, `FOO=1`, `timeout 5`, `exec`), `raw` with the wrappers, and `cwd` the folder it runs in (a path, or null when a
 * `cd -`, `cd ~`, `cd $VAR`, bare `cd` or `popd` made it unknown). A `( … )` group, `$( … )`, backticks and `bash -c "…"` run in a folder of their own:
 * a `cd` inside them does not last after them, and neither does a `cd` that is part of a pipeline or runs in the background. With `strict` off (the default, for project rules) a comment is not a command, nor is the body of a heredoc whose delimiter is certain, and a `#` inside `${ }`, `$[ ]` or `(( ))` is text;
 * `{ strict: true }` skips neither comments nor heredoc bodies — the merge lock uses it, so the only text it does not read as commands is single-quoted text: a refusal of too much costs a retry, text that hid a command costs a merge.
 * Anything it cannot read is kept as words: it never throws.
 */
export function commandsOf(line, cwd = null, { strict = false } = {}) {
  const ctx = { out: [], strict };
  if (typeof line === "string") run(line, 0, cwd ?? null, "", 0, ctx);
  return ctx.out;
}

/** Data, not logic: the characters that end a heredoc delimiter in the shell's own grammar, and the only characters a delimiter may hold for its end line to be found for certain. */
const HEREDOC_WORD_END = " \t\n;&|<>";
const HEREDOC_SURE = /^[A-Za-z0-9_.-]+$/;

/**
 * The delimiter word after `<<`, unquoted as the shell does (`E"O"F`, `'EO'F`, `\\EOF` and `E\\<newline>OF` are all `EOF`; inside double quotes a backslash goes only before `$`, a backtick, `"`, `\\` or a newline).
 * → `{ word, end, sure }`. `sure` is true only when the word holds nothing but letters, digits, `_`, `.` and `-` and a character of HEREDOC_WORD_END (or the end of the text) follows it:
 * anything else (`${`, a backtick, `( … )`, `$'…'`, a blank other than space and tab, a quote that never closes) is not worked out, and the caller then skips no body, so no text after it is hidden.
 */
function heredocWord(text, from) {
  let word = "";
  let k = from;
  while (k < text.length && !HEREDOC_WORD_END.includes(text[k])) {
    const c = text[k];
    if (c === "'") {
      const end = text.indexOf("'", k + 1);
      if (end < 0) return { word, end: k, sure: false };
      word += text.slice(k + 1, end);
      k = end + 1;
    } else if (c === '"') {
      for (k++; k < text.length && text[k] !== '"'; k++) {
        if (text[k] === "\\" && k + 1 < text.length && "$`\"\\\n".includes(text[k + 1])) k++;
        if (text[k] !== "\n" || text[k - 1] !== "\\") word += text[k];
      }
      if (k >= text.length) return { word, end: from, sure: false };
      k++;
    } else if (c === "\\" && k + 1 < text.length) {
      if (text[k + 1] !== "\n") word += text[k + 1];
      k += 2;
    } else {
      word += c;
      k++;
    }
  }
  return { word, end: k, sure: HEREDOC_SURE.test(word) };
}

/** Where the text goes on after the body of a heredoc that starts at `from`; with no end line the body is not skipped: what follows is read as commands (the lock must not be lost to a missing delimiter). */
function afterHeredoc(text, from, delim, dash) {
  let i = from;
  while (i < text.length) {
    let lineEnd = text.indexOf("\n", i);
    if (lineEnd < 0) lineEnd = text.length;
    const line = text.slice(i, lineEnd);
    i = Math.min(lineEnd + 1, text.length);
    if ((dash ? line.replace(/^\t+/, "") : line) === delim) return i;
  }
  return from;
}

function run(text, start, startCwd, closer, depth, ctx, arith = false) {
  let cwd = startCwd;
  let words = [];
  let word = "";
  let has = false;
  let prevOp = "";
  const heredocs = [];
  let brackets = 0; // inside $[ … ]: the [ ] of an index inside it
  let braces = 0; // inside ${ … }: a << there is text, not a heredoc
  let i = start;

  const endWord = () => {
    if (has) words.push(word);
    word = "";
    has = false;
  };
  /** Run `src` as a command line of its own from the folder `at`; the folder it ends in is returned. */
  const nested = (src, at, close, from = 0, inArith = false) => (depth < RULE_LIMITS.depth ? run(src, from, at, close, depth + 1, ctx, inArith) : null);

  const emit = (op) => {
    const persists = prevOp !== "|" && op !== "|" && op !== "&";
    let at = skipLeading(words, 0);
    const raw = at ? words.slice(at) : words;
    for (;;) {
      const spec = at < words.length ? WRAPPERS[base(words[at])] : undefined;
      if (!spec) break;
      const next = unwrap(words, at, spec);
      if (next < 0) {
        at = words.length;
        break;
      }
      at = skipLeading(words, next, true);
    }
    const w = at ? words.slice(at) : words;
    if (!w.length || SYNTAX_ONLY.includes(w[0])) return;
    ctx.out.push({ words: w, raw, cwd });
    const head = base(w[0]);
    if (CD.includes(w[0])) {
      const next = cdTarget(w, cwd);
      if (persists) cwd = next;
    } else if (SHELLS.includes(head)) {
      const flag = w.findIndex((x, k) => k > 0 && /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
      const script = flag > 0 ? w.slice(flag + 1).find((x) => !x.startsWith("-")) : undefined;
      if (script !== undefined) nested(script, cwd, "");
    } else if (head === "eval" && w.length > 1) {
      const res = nested(w.slice(1).join(" "), cwd, "");
      if (res && persists) cwd = res.cwd;
    }
  };
  const endCommand = (op) => {
    endWord();
    if (words.length) emit(op);
    words = [];
    prevOp = op;
  };
  /** A `$( … )`, backtick or `<( … )` that starts at `from` (the first character after its opener): the text through its end is part of the word. */
  const substitution = (from, close, wordFrom, inArith = false) => {
    const res = nested(text, cwd, close, from, inArith);
    if (!res) return false;
    word += text.slice(wordFrom, res.i);
    has = true;
    i = res.i;
    return true;
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (closer === "]" && ch === "[") brackets++;
    else if (ch === closer && closer === "]" && brackets > 0) brackets--;
    else if (ch === closer && (closer === ")" || closer === "`" || closer === "]")) {
      endCommand("");
      return { i: i + 1, cwd };
    }
    if (ch === "\\") {
      if (next === "\n") i += 2;
      else if (next !== undefined) {
        word += next;
        has = true;
        i += 2;
      } else i++;
    } else if (ch === "'") {
      const end = text.indexOf("'", i + 1);
      word += text.slice(i + 1, end < 0 ? text.length : end);
      has = true;
      i = end < 0 ? text.length : end + 1;
    } else if (ch === "$" && next === "'") {
      i += 2;
      while (i < text.length && text[i] !== "'") {
        word += text[i] === "\\" && i + 1 < text.length ? text[++i] : text[i];
        i++;
      }
      has = true;
      i++;
    } else if (ch === '"') {
      has = true;
      i++;
      while (i < text.length && text[i] !== '"') {
        const c = text[i];
        if (c === "\\" && i + 1 < text.length) {
          if (text[i + 1] !== "\n") word += text[i + 1];
          i += 2;
        } else if (c === "$" && text[i + 1] === "(" && substitution(i + 2, ")", i, text[i + 2] === "(")) continue;
        else if (c === "`" && substitution(i + 1, "`", i)) continue;
        else word += text[i++];
      }
      i++;
    } else if (ch === "`") {
      if (!substitution(i + 1, "`", i)) {
        word += ch;
        has = true;
        i++;
      }
    } else if (ch === "$" && next === "[") {
      if (!substitution(i + 2, "]", i, true)) {
        word += ch;
        has = true;
        i++;
      }
    } else if (ch === "$" && next === "(") {
      if (!substitution(i + 2, ")", i, text[i + 2] === "(")) {
        word += ch;
        has = true;
        i++;
      }
    } else if ((ch === "<" || ch === ">") && next === "(" && !arith) {
      word += ch;
      has = true;
      if (!substitution(i + 2, ")", i + 1)) i++;
    } else if (ch === "$" && next === "{") {
      word += "${";
      has = true;
      braces++;
      i += 2;
    } else if (ch === "}" && braces > 0) {
      word += ch;
      has = true;
      braces--;
      i++;
    } else if (ch === "<" && next === "<" && text[i + 2] !== "<" && braces === 0 && !arith && !ctx.strict) {
      let j = i + 2;
      const dash = text[j] === "-";
      if (dash) j++;
      while (text[j] === " " || text[j] === "\t") j++;
      const token = heredocWord(text, j);
      if (token.sure) heredocs.push({ delim: token.word, dash });
      i = token.sure ? token.end : j; // a delimiter that is not certain skips no body and hides nothing: its text is read as words
    } else if (ch === "<" && next === "<" && text[i + 2] === "<" && braces === 0 && !arith && !ctx.strict) {
      word += "<<<";
      has = true;
      i += 3;
    } else if (ch === "#" && !has && word === "" && braces === 0 && !arith && !ctx.strict) {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (ch === "\n") {
      endCommand("\n");
      i++;
      for (const { delim, dash } of heredocs.splice(0)) i = afterHeredoc(text, i, delim, dash);
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      endWord();
      i++;
    } else if (ch === ";") {
      endCommand(";");
      i++;
    } else if (ch === "&") {
      if (next === "&") {
        endCommand("&&");
        i += 2;
      } else if (text[i - 1] === ">" || text[i - 1] === "<" || next === ">") {
        word += ch;
        has = true;
        i++;
      } else {
        endCommand("&");
        i++;
      }
    } else if (ch === "|") {
      if (next === "|") {
        endCommand("||");
        i += 2;
      } else if (text[i - 1] === ">") {
        word += ch;
        has = true;
        i++;
      } else {
        endCommand("|");
        i += next === "&" ? 2 : 1;
      }
    } else if (ch === "(") {
      // `((` wherever it stands (after `if`, `while`, `for`, `!`, `time` …) and every ( inside arithmetic is an arithmetic part: no heredoc inside, `$( )` and backticks still read
      if ((arith || next === "(") && substitution(i + 1, ")", i, true)) continue;
      if (!has && words.length === 0) {
        const res = nested(text, cwd, ")", i + 1, false);
        if (res) {
          i = res.i;
          prevOp = ";";
          continue;
        }
      }
      endCommand(";");
      i++;
    } else if (ch === ")") {
      endCommand(";");
      i++;
    } else {
      word += ch;
      has = true;
      i++;
    }
  }
  endCommand("");
  return { i, cwd };
}

// ── the project's rules (docs/specs/extension-points.md rules 4-5) ───────────

const MSG = {
  prefix: "saf hook pre-bash:",
  invalid: (file, why) => `${file} (${why}) — project rules were not applied`,
  skipped: (file, id, why) => `${file}: rule "${id}" skipped — ${why}`,
  badPattern: (why) => `the pattern is not a valid regular expression (${why})`,
  slow: (ms) => `it took longer than ${ms} ms`,
  failed: (why) => `it could not be run (${why})`,
  stopped: (file, ms) => `${file}: project rules stopped after ${ms} ms — the rest of the command was not checked by them`,
};

/** The rules file of the project at `root`. */
export const rulesPath = (root) => join(root, ...EXTENSION_DIR.split("/"), RULES_FILE);
/** The same, as the project-relative path the messages name. */
export const RULES_REL = `${EXTENSION_DIR}/${RULES_FILE}`;
/** Does the project have a rules file? (one stat: the hook asks it on every Bash call) */
export const hasRules = (root) => existsSync(rulesPath(root));

/** A line of the hook's stderr: one plain line (control characters become spaces). */
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

/** Why the rules file is not to be read, or null: it must be a plain file inside the project, not larger than the limit. */
function unreadable(root, abs) {
  let real;
  let realRoot;
  try {
    real = realpathSync(abs);
    realRoot = realpathSync(root);
  } catch (e) {
    return `cannot be read: ${e?.code ?? "unknown error"}`;
  }
  if (real !== realRoot && !real.startsWith(realRoot + sep)) return "it is outside the project";
  try {
    const st = statSync(real);
    if (!st.isFile()) return "it is not a file";
    if (st.size > RULE_LIMITS.file) return `larger than ${RULE_LIMITS.file} bytes`;
  } catch (e) {
    return `cannot be read: ${e?.code ?? "unknown error"}`;
  }
  return null;
}

/**
 * Read and check `tools/saf-local/bash-rules.json` of the project at `root` (never throws).
 * → `{ present, rules: [{ id, pattern, reason, where }], problems: [line…] }` — a file that is not valid gives no rules and one problem line naming the file and the field;
 * a rule whose pattern is not a regular expression is left out with one problem line of its own.
 */
export function loadRules(root) {
  const abs = rulesPath(root);
  const out = { present: false, rules: [], problems: [] };
  try {
    lstatSync(abs);
  } catch {
    return out;
  }
  out.present = true;
  const bad = (why) => ((out.rules = []), out.problems.push(`${MSG.prefix} ${MSG.invalid(RULES_REL, why)}`), out);
  const why = unreadable(root, abs);
  if (why) return bad(why);
  let data;
  try {
    data = JSON.parse(readFileSync(abs, "utf8"));
  } catch (e) {
    return bad(`not valid JSON: ${oneLine(e?.message ?? "unreadable")}`);
  }
  let errors;
  try {
    errors = validate(JSON.parse(readFileSync(RULES_SCHEMA, "utf8")), data);
  } catch {
    return bad("the schema of this file could not be read");
  }
  if (errors.length) return bad(oneLine(errors[0]));
  if (data.length > RULE_LIMITS.rules) return bad(`$: more than ${RULE_LIMITS.rules} rules`);
  const seen = new Set();
  for (const [n, r] of data.entries()) {
    if (r.pattern.length > RULE_LIMITS.pattern) return bad(`$[${n}].pattern: longer than ${RULE_LIMITS.pattern} characters`);
    if (r.reason.length > RULE_LIMITS.reason) return bad(`$[${n}].reason: longer than ${RULE_LIMITS.reason} characters`);
    if (seen.has(r.id)) return bad(`$[${n}].id: "${r.id}" is used twice`);
    seen.add(r.id);
  }
  for (const r of data) {
    try {
      new RegExp(r.pattern);
    } catch (e) {
      out.problems.push(`${MSG.prefix} ${MSG.skipped(RULES_REL, r.id, MSG.badPattern(oneLine(e?.message ?? "")))}`);
      continue;
    }
    out.rules.push({ id: r.id, pattern: r.pattern, reason: oneLine(r.reason), where: r.where ?? "any" });
  }
  return out;
}

/**
 * Match the rules against the simple commands of one Bash call: the first rule (in file order) whose pattern matches the text of a command wins.
 * A rule with `where: "main-folder"` looks only at commands whose folder `inMain(cwd)` says is the main folder (an unknown folder, null, counts).
 * Each match runs in its own context with a time limit, so a pattern that backtracks for ever is cut off, named and skipped instead of hanging the hook.
 * → `{ hit: { rule, text } | null, problems: [line…] }`. A rule can only refuse: there is no way to allow a command from here.
 */
export function matchRules(rules, commands, { inMain = () => true, now = Date.now } = {}) {
  const problems = [];
  const sandbox = vm.createContext(Object.create(null));
  const script = new vm.Script("new RegExp(pattern).test(text)");
  const started = now();
  const dead = new Set();
  for (const command of commands) {
    const texts = [...new Set([command.words.join(" "), command.raw.join(" ")])];
    for (const rule of rules) {
      if (dead.has(rule.id) || (rule.where === "main-folder" && !inMain(command.cwd))) continue;
      const left = RULE_LIMITS.totalMs - (now() - started);
      if (left <= 0) {
        problems.push(`${MSG.prefix} ${MSG.stopped(RULES_REL, RULE_LIMITS.totalMs)}`);
        return { hit: null, problems };
      }
      for (const text of texts) {
        sandbox.pattern = rule.pattern;
        sandbox.text = text;
        try {
          if (script.runInContext(sandbox, { timeout: Math.min(RULE_LIMITS.matchMs, left) })) return { hit: { rule, text }, problems };
        } catch (e) {
          dead.add(rule.id);
          const why = e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ? MSG.slow(RULE_LIMITS.matchMs) : MSG.failed(oneLine(e?.message ?? "unknown error"));
          problems.push(`${MSG.prefix} ${MSG.skipped(RULES_REL, rule.id, why)}`);
          break;
        }
      }
    }
  }
  return { hit: null, problems };
}
