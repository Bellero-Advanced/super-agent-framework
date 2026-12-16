import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { SECRET_PATTERNS } from "./secrets.mjs";

/**
 * Idea bank — docs/specs/idea-bank.md (rules 1-6). One append-only file of ideas that wait outside the plan: each idea has the
 * same fixed criteria (IDEA_FIELDS), is rejected with a reason, or is promoted into the brief of a milestone with the owner's
 * words. This module reads the file and appends lines; it never rewrites or removes a line and never commits (promote also adds
 * one line to a brief). Same approach as backlog.mjs and orders.mjs (lock file, read-back check before the write).
 * No dependency on plan.mjs.
 */

export const IDEAS_FILE = "docs/plan/ideas.md";
export const IDEAS_MARKER = "<!-- ideas: append only -->";
export const IDEA_STATUSES = ["open", "rejected", "promoted"];
/** The criteria every idea carries (spec rule 2), in line order: `key` is the field name in the line, `flag` the option of `add`, `required` false = may be left out (written as `-`). */
export const IDEA_FIELDS = [
  { key: "problem", flag: "--problem", required: true },
  { key: "who", flag: "--who", required: true },
  { key: "signal", flag: "--signal", required: true },
  { key: "source", flag: "--source", required: false },
];
/** Longest text per field, in characters (spec rule 6). */
export const IDEA_LIMITS = { title: 120, problem: 300, who: 200, signal: 300, source: 200, why: 300, said: 300 };
/** The section of a brief that `promote` adds its line to, per document language (created when missing). */
export const PROMOTED_HEADINGS = { en: "Ideas promoted", th: "ไอเดียที่เลื่อนขั้น" };

const SEP = " · ";
const NONE = "-";
const ID = /^I-\d{3,}$/;
const MILESTONE = /^M\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROW_START = /^- I-\d+ · /;
const CLOSING = /^- (I-\d{3,}) → (rejected|promoted) · (\d{4}-\d{2}-\d{2}) · (.+)$/;
const ANY_ID = /^- I-(\d+)\b/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 15000;
const LOCK_POLL_MS = 25;
const ROW_SHAPE = `- I-<nnn> · <date> · open · <title> · ${IDEA_FIELDS.map((f) => `${f.key}: <text>`).join(" · ")}`;

export class IdeaError extends Error {}

const linesOf = (text) => text.replace(/^﻿/, "").split(/\r?\n/);

/**
 * Parse the file. Below the marker every non-blank line must be a row or a closing line; anything else is an issue with its line number.
 * → { ideas: [{ id, date, title, problem, who, signal, source, status, line, why, milestone, said, closeLine }], issues, hasMarker }
 */
export function parseIdeas(text) {
  const ideas = [];
  const issues = [];
  const byId = new Map();
  const at = (line, msg) => issues.push(`${IDEAS_FILE}:${line}: ${msg}`);
  const lines = linesOf(text ?? "");
  const mark = lines.findIndex((l) => l.trim() === IDEAS_MARKER);
  if (mark < 0) {
    if ((text ?? "").trim()) at(1, `the marker line ${IDEAS_MARKER} is missing — ideas cannot be read`);
    return { ideas, issues, hasMarker: false };
  }
  let highest = 0;
  for (let i = mark + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const line = i + 1;
    const close = raw.match(CLOSING);
    if (close) {
      const [, id, status, date, rest] = close;
      const idea = byId.get(id);
      const parts = rest.split(SEP);
      const ok = status === "rejected" ? parts.length === 1 && parts[0].startsWith("why: ") && parts[0].slice(5).trim() : parts.length === 2 && MILESTONE.test(parts[0]) && parts[1].startsWith("said: ") && parts[1].slice(6).trim();
      if (!idea) at(line, `closing line for ${id}, which has no idea above it`);
      else if (idea.status !== "open") at(line, `${id} is already ${idea.status} — a second closing line is not allowed`);
      else if (!ok) at(line, status === "rejected" ? `a rejection reads \`- ${id} → rejected · <date> · why: <reason>\` (no ·, a reason)` : `a promotion reads \`- ${id} → promoted · <date> · M<n> · said: <owner words>\` (the owner's words are required, no extra ·)`);
      else {
        idea.status = status;
        idea.closeLine = line;
        if (status === "rejected") idea.why = parts[0].slice(5).trim();
        else Object.assign(idea, { milestone: parts[0], said: parts[1].slice(6).trim() });
      }
      continue;
    }
    if (!ROW_START.test(raw)) {
      at(line, `not an idea or a closing line (expected \`${ROW_SHAPE}\`)`);
      continue;
    }
    const f = raw.slice(2).split(SEP);
    const [id, date, status, title, ...crit] = f;
    const want = IDEA_FIELDS.map((x) => `${x.key}: `);
    const fieldsOk = crit.length === want.length && crit.every((c, k) => c.startsWith(want[k]) && c.slice(want[k].length).trim());
    if (f.length > 4 + want.length) {
      at(line, `an idea has exactly ${4 + want.length} fields — a text field must not contain ·`);
      continue;
    }
    if (!ID.test(id ?? "") || !DATE.test(date ?? "") || status !== "open" || !title || !fieldsOk) {
      at(line, `not a valid idea (expected \`${ROW_SHAPE}\`)`);
      continue;
    }
    const n = Number(id.slice(2));
    if (byId.has(id)) at(line, `duplicate id ${id}`);
    else if (n <= highest) at(line, `id ${id} does not increase (the highest so far is I-${String(highest).padStart(3, "0")})`);
    highest = Math.max(highest, n);
    if (byId.has(id)) continue;
    const idea = { id, date, title: title.trim(), status: "open", line, why: null, milestone: null, said: null, closeLine: null };
    IDEA_FIELDS.forEach((x, k) => {
      const v = crit[k].slice(want[k].length).trim();
      idea[x.key] = v === NONE && !x.required ? null : v;
    });
    byId.set(id, idea);
    ideas.push(idea);
  }
  return { ideas, issues, hasMarker: true };
}

export function readIdeas(root) {
  const file = join(root, IDEAS_FILE);
  return existsSync(file) ? parseIdeas(readFileSync(file, "utf8")) : { ideas: [], issues: [], hasMarker: false };
}

export const countByStatus = (ideas) => Object.fromEntries(IDEA_STATUSES.map((s) => [s, ideas.filter((x) => x.status === s).length]));

/** One line of the listing for an idea: open ones show every criterion, rejected ones the reason. */
export const ideaLine = (x) => {
  if (x.status === "rejected") return [x.id, x.title, `why: ${x.why}`].join(SEP);
  if (x.status === "promoted") return [x.id, x.title, `${x.milestone} · said: ${x.said}`].join(SEP);
  return [x.id, x.title, ...IDEA_FIELDS.map((f) => `${f.key}: ${x[f.key] ?? NONE}`)].join(SEP);
};

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const badText = (v) => v.includes(SEP) || CONTROL.test(v) || v.startsWith("·") || v.endsWith("·");
const norm = (v) => v.toLowerCase().replace(/\s+/g, " ");
/** `extra`: the project's policies.secrets.extraPatterns (regular expression sources), checked with the built-in patterns. */
const secretIn = (v, extra = []) => [...SECRET_PATTERNS, ...extra.map((p, i) => [`custom pattern ${i + 1}`, new RegExp(p)])].find(([, re]) => re.test(v))?.[0];

function checkText(name, v, limit, extra) {
  if (!v) throw new IdeaError(`${name} is empty`);
  if (badText(v)) throw new IdeaError(`${name} must not contain "${SEP.trim()}", a line break or a control character`);
  if (v.length > limit) throw new IdeaError(`${name} is ${v.length} characters — at most ${limit}`);
  const kind = secretIn(v, extra);
  if (kind) throw new IdeaError(`${name} looks like a secret (${kind}) — never write secret values`);
}

function nextId(text) {
  let top = 0;
  for (const l of linesOf(text)) {
    const m = l.trim().match(ANY_ID);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `I-${String(top + 1).padStart(3, "0")}`;
}

function withLock(file, fn) {
  const lock = `${file}.lock`;
  const start = Date.now();
  for (;;) {
    try {
      closeSync(openSync(lock, "wx"));
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true });
      } catch {
        // the other process just released it
      }
      if (Date.now() - start > LOCK_WAIT_MS) throw new IdeaError(`${IDEAS_FILE} is locked by another command (${lock}) — wait and retry`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_POLL_MS);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
}

/**
 * Append one line under the lock; `pick(text)` returns the value `line(value)` turns into the line; `verify(line, value)` throws when it
 * would not read back; `before(value)` (optional) runs after the checks and before the write — a throw there writes nothing here.
 */
function appendLine(root, line, header, pick, verify, before) {
  const file = join(root, IDEAS_FILE);
  mkdirSync(dirname(file), { recursive: true });
  return withLock(file, () => {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const fresh = !text.trim();
    if (!fresh && !linesOf(text).some((l) => l.trim() === IDEAS_MARKER)) throw new IdeaError(`${IDEAS_FILE} has no marker line ${IDEAS_MARKER} — nothing appended`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const made = pick(fresh ? "" : text);
    verify(line(made), made);
    before?.(made);
    let lead = "";
    if (fresh) lead = `${(header ?? `# Ideas\n\n${IDEAS_MARKER}`).replace(/\r?\n/g, eol)}${eol}`;
    else if (!text.endsWith("\n")) lead = eol;
    appendFileSync(file, `${lead}${line(made)}${eol}`);
    return made;
  });
}

/**
 * Append one idea (spec rule 2). `fields`: { title, problem, who, signal, source }. `opts`: { today, header, extraPatterns }.
 * Refuses (IdeaError, nothing written) a missing required field (naming it), an over-long or unsafe text, and a title that
 * an idea of any status already has — so a re-run adds nothing twice. Returns the new id.
 */
export function addIdea(root, fields, opts = {}) {
  const title = clean(fields.title);
  checkText("--title", title, IDEA_LIMITS.title, opts.extraPatterns);
  const values = {};
  for (const f of IDEA_FIELDS) {
    const v = clean(fields[f.key]);
    if (!v && !f.required) continue;
    checkText(f.flag, v, IDEA_LIMITS[f.key], opts.extraPatterns);
    values[f.key] = v;
  }
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new IdeaError("no date for the idea");
  const body = IDEA_FIELDS.map((f) => `${f.key}: ${values[f.key] ?? NONE}`).join(SEP);
  const verify = (l, id) => {
    const got = parseIdeas(`${IDEAS_MARKER}\n${l}`);
    const x = got.ideas[0];
    if (got.issues.length || !x || x.id !== id || x.date !== today || x.title !== title || IDEA_FIELDS.some((f) => (x[f.key] ?? undefined) !== values[f.key])) throw new IdeaError("the line would not read back as the same fields");
  };
  const pick = (text) => {
    const same = parseIdeas(text).ideas.find((x) => norm(x.title) === norm(title));
    if (same) throw new IdeaError(`${same.id} already has this title (${same.status}) — an idea is added once; nothing written`);
    return nextId(text);
  };
  return appendLine(root, (id) => `- ${id}${SEP}${today}${SEP}open${SEP}${title}${SEP}${body}`, opts.header, pick, verify);
}

/** The id of an open idea in `text`, or an IdeaError that says what is wrong (unknown, already closed). */
function openIdea(text, id) {
  const x = parseIdeas(text).ideas.find((i) => i.id === id);
  if (!x) throw new IdeaError(`no idea ${id} in ${IDEAS_FILE}`);
  if (x.status !== "open") throw new IdeaError(`${id} is already ${x.status} — an idea is closed once and a closed idea is never reopened`);
  return x;
}

/** Append one rejection (spec rule 3). Refuses an unknown id, an idea already closed, an empty or unsafe reason. Returns the id. */
export function rejectIdea(root, id, whyText, opts = {}) {
  const why = clean(whyText);
  checkText("--why", why, IDEA_LIMITS.why, opts.extraPatterns);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new IdeaError("no date for the rejection");
  if (!existsSync(join(root, IDEAS_FILE))) throw new IdeaError(`no idea ${id} — ${IDEAS_FILE} does not exist`);
  return appendLine(
    root,
    () => `- ${id} → rejected${SEP}${today}${SEP}why: ${why}`,
    null,
    (text) => openIdea(text, id).id,
    (l, made) => {
      const got = parseIdeas(`${IDEAS_MARKER}\n- ${made}${SEP}2000-01-01${SEP}open${SEP}t${SEP}${IDEA_FIELDS.map((f) => `${f.key}: x`).join(SEP)}\n${l}`);
      if (got.issues.length || got.ideas[0]?.why !== why) throw new IdeaError("the line would not read back as the same fields");
    },
  );
}

/** Why `brief` (the `brief:` of a milestone) may not be written to by `promote`, or null: it must be a file under `dir` (BRIEF_DIR of plan.mjs), with no `..`, that resolves inside the project. */
export function briefPathProblem(root, brief, dir) {
  if (typeof brief !== "string" || !brief.startsWith(`${dir}/`) || brief.split(/[\\/]/).includes("..") || isAbsolute(brief)) return `its brief ${brief} is not a file under ${dir}/`;
  const rel = relative(resolve(root, dir), resolve(root, brief));
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return `its brief ${brief} is not inside ${dir}/`;
  return null;
}

/** Add `line` to the `heading` section of a brief text (the section is created at the end when missing); the text is unchanged when a line for `id` is already there. */
export function addToBrief(text, heading, id, line) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines.some((l) => new RegExp(`^\\s*[-*] ${id}\\b`).test(l))) return text;
  const at = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (at < 0) {
    const body = text.replace(/(\r?\n)*$/, "");
    return `${body}${eol}${eol}## ${heading}${eol}${eol}${line}${eol}`;
  }
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) if (/^#{1,2} /.test(lines[i])) { end = i; break; }
  let last = end - 1;
  while (last > at && !lines[last].trim()) last--;
  lines.splice(last + 1, 0, ...(last === at ? ["", line] : [line]));
  return lines.join(eol);
}

/**
 * Append one promotion (spec rule 4) and add one line to the `## Ideas promoted` section of the milestone's brief. `opts`: { today, header,
 * extraPatterns, milestone: { id, status, brief } | undefined, heading, briefTemplate }. The owner's words (`saidText`) are required and stored
 * as given. Refuses an unknown or `done` milestone, a milestone without a brief file, and an idea that is not open — nothing written.
 * The brief is written first and `addToBrief` adds a line once, so a run that stopped between the two writes is finished by the same command.
 */
export function promoteIdea(root, id, milestoneId, saidText, opts = {}) {
  const said = clean(saidText);
  checkText("--said", said, IDEA_LIMITS.said, opts.extraPatterns);
  const m = opts.milestone;
  if (!MILESTONE.test(milestoneId ?? "") || !m || m.id !== milestoneId) throw new IdeaError(`${milestoneId || "(no milestone)"} is not a milestone of the plan`);
  if (m.status === "done") throw new IdeaError(`${m.id} is done — an idea is promoted into a milestone that is not done`);
  const dir = opts.briefDir ?? "docs/plan/briefs";
  const bad = m.brief ? briefPathProblem(root, m.brief, dir) : null;
  if (bad) throw new IdeaError(`${m.id}: ${bad} — nothing written`);
  const briefFile = m.brief ? join(root, m.brief) : null;
  if (!briefFile || !existsSync(briefFile)) throw new IdeaError(`${m.id} has no brief file — write its brief from ${opts.briefTemplate ?? "docs/plan/briefs/_template.md"} first (the file is not created here)`);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new IdeaError("no date for the promotion");
  if (!existsSync(join(root, IDEAS_FILE))) throw new IdeaError(`no idea ${id} — ${IDEAS_FILE} does not exist`);
  let title = "";
  return appendLine(
    root,
    () => `- ${id} → promoted${SEP}${today}${SEP}${m.id}${SEP}said: ${said}`,
    null,
    (text) => {
      title = openIdea(text, id).title;
      return id;
    },
    (l, made) => {
      const got = parseIdeas(`${IDEAS_MARKER}\n- ${made}${SEP}2000-01-01${SEP}open${SEP}t${SEP}${IDEA_FIELDS.map((f) => `${f.key}: x`).join(SEP)}\n${l}`);
      const x = got.ideas[0];
      if (got.issues.length || x?.milestone !== m.id || x.said !== said) throw new IdeaError("the line would not read back as the same fields");
    },
    () => {
      const cur = readFileSync(briefFile, "utf8");
      const kept = cur.split(/\r?\n/).find((l) => new RegExp(`^\\s*[-*] ${id}\\b`).test(l));
      if (kept && !kept.includes(`said: ${said}`)) throw new IdeaError(`${m.brief} already has a line for ${id} from an earlier run, with other words (${kept.trim()}) — run the command again with those words to finish, or fix the brief by hand; nothing written`);
      const next = addToBrief(cur, opts.heading ?? PROMOTED_HEADINGS.en, id, `- ${id}${SEP}${today}${SEP}${title}${SEP}said: ${said}`);
      if (next === cur) return;
      const tmp = `${briefFile}.tmp-${process.pid}`;
      writeFileSync(tmp, next);
      renameSync(tmp, briefFile);
    },
  );
}
