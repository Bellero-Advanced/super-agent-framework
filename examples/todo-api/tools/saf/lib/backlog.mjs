import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { matchesAny } from "./glob.mjs";
import { SECRET_PATTERNS } from "./secrets.mjs";

/**
 * Review backlog — docs/specs/review-backlog.md (rules 1-6, 9). One append-only file of low-severity review findings, each
 * with the file it concerns. This module reads the file and appends lines; it never rewrites or removes a line and never
 * commits. Same approach as friction.mjs (lock file, read-back check before the write). No dependency on plan.mjs.
 */

export const BACKLOG_FILE = "docs/plan/review-backlog.md";
export const BACKLOG_MARKER = "<!-- rows: append only -->";
export const CLOSE_STATUSES = ["folded", "dropped"];

const SEP = " · ";
const ID = /^B-\d{3,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CARD = /^T-M\d+-\d{2,3}$/;
const ROW_START = /^- B-\d+ · /;
const CLOSING = /^- (B-\d{3,}) → (folded|dropped) · (\d{4}-\d{2}-\d{2}) · (.+)$/;
const ANY_ID = /^- B-(\d+)\b/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 15000;
const LOCK_POLL_MS = 25;
const ROW_SHAPE = "- B-<nnn> · <date> · <card> · <file> · <lintable|-> · <note>";

export class BacklogError extends Error {}

const linesOf = (text) => text.replace(/^﻿/, "").split(/\r?\n/);

/**
 * Parse the file. Below the marker every non-blank line must be a row or a closing line; anything else is an issue with its line number.
 * → { rows: [{ id, date, card, file, lintable, note, status, line, closes: [{ status, date, ref, line }] }], issues, hasMarker }
 */
export function parseBacklog(text) {
  const rows = [];
  const issues = [];
  const byId = new Map();
  const at = (line, msg) => issues.push(`${BACKLOG_FILE}:${line}: ${msg}`);
  const lines = linesOf(text ?? "");
  const mark = lines.findIndex((l) => l.trim() === BACKLOG_MARKER);
  if (mark < 0) {
    if ((text ?? "").trim()) at(1, `the marker line ${BACKLOG_MARKER} is missing — rows cannot be read`);
    return { rows, issues, hasMarker: false };
  }
  let highest = 0;
  for (let i = mark + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const line = i + 1;
    const close = raw.match(CLOSING);
    if (close) {
      const [, id, status, date, ref] = close;
      const r = byId.get(id);
      if (!r) at(line, `closing line for ${id}, which has no row above it`);
      else r.closes.push({ status, date, ref: ref.trim(), line });
      if (ref.includes(SEP)) at(line, "text fields must not contain ·");
      continue;
    }
    if (!ROW_START.test(raw)) {
      at(line, `not a row or a closing line (expected \`${ROW_SHAPE}\`)`);
      continue;
    }
    const f = raw.slice(2).split(SEP);
    const [id, date, card, file, lint, note] = f;
    if (f.length !== 6 || !ID.test(id) || !DATE.test(date) || !CARD.test(card) || !file || !["lintable", "-"].includes(lint) || !note) {
      at(line, f.length > 6 ? "a row has exactly 6 fields — a text field must not contain ·" : `not a valid row (expected \`${ROW_SHAPE}\`)`);
      continue;
    }
    const n = Number(id.slice(2));
    if (byId.has(id)) at(line, `duplicate id ${id}`);
    else if (n <= highest) at(line, `id ${id} does not increase (the highest so far is B-${String(highest).padStart(3, "0")})`);
    highest = Math.max(highest, n);
    if (byId.has(id)) continue;
    const row = { id, date, card, file, lintable: lint === "lintable", note: note.trim(), status: "open", line, closes: [] };
    byId.set(id, row);
    rows.push(row);
  }
  for (const r of rows) if (r.closes.length) r.status = r.closes[r.closes.length - 1].status;
  return { rows, issues, hasMarker: true };
}

export function readBacklog(root) {
  const file = join(root, BACKLOG_FILE);
  return existsSync(file) ? parseBacklog(readFileSync(file, "utf8")) : { rows: [], issues: [], hasMarker: false };
}

export const countByStatus = (rows) => Object.fromEntries(["open", "folded", "dropped"].map((s) => [s, rows.filter((r) => r.status === s).length]));

/** Rule 10: the open rows whose file is in the card's touch and not in its dont_touch. */
export const rowsForCard = (card, rows) => rows.filter((r) => r.status === "open" && matchesAny(r.file, card.touch ?? []) && !matchesAny(r.file, card.dontTouch ?? []));

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const badText = (v) => v.includes(SEP) || CONTROL.test(v) || v.startsWith("·") || v.endsWith("·");
const secretIn = (v) => SECRET_PATTERNS.find(([, re]) => re.test(v))?.[0];

function nextId(text) {
  let top = 0;
  for (const l of linesOf(text)) {
    const m = l.trim().match(ANY_ID);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `B-${String(top + 1).padStart(3, "0")}`;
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
      if (Date.now() - start > LOCK_WAIT_MS) throw new BacklogError(`${BACKLOG_FILE} is locked by another command (${lock}) — wait and retry`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_POLL_MS);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Append one line under the lock; `pick(text)` returns the value `line(value)` turns into the line; `verify(line, value)` throws when it would not read back. */
function appendLine(root, line, header, pick, verify) {
  const file = join(root, BACKLOG_FILE);
  mkdirSync(dirname(file), { recursive: true });
  return withLock(file, () => {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const fresh = !text.trim();
    if (!fresh && !linesOf(text).some((l) => l.trim() === BACKLOG_MARKER)) throw new BacklogError(`${BACKLOG_FILE} has no marker line ${BACKLOG_MARKER} — nothing appended`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const made = pick(fresh ? "" : text);
    verify(line(made), made);
    let lead = "";
    if (fresh) lead = `${(header ?? `# Review backlog\n\n${BACKLOG_MARKER}`).replace(/\r?\n/g, eol)}${eol}`;
    else if (!text.endsWith("\n")) lead = eol;
    appendFileSync(file, `${lead}${line(made)}${eol}`);
    return made;
  });
}

/**
 * Append one row (rule 4). `fields`: { card, file, note, lintable }. `opts`: { today, header, cards (id → boolean), exists (path → boolean) }.
 * Refuses (BacklogError, nothing written). Returns the new id.
 */
export function appendRow(root, fields, opts = {}) {
  const card = clean(fields.card);
  const file = clean(fields.file);
  const note = clean(fields.note);
  const lint = fields.lintable ? "lintable" : "-";
  if (!note) throw new BacklogError("the note is empty");
  for (const [name, v] of [["card", card], ["file", file], ["note", note]]) {
    if (badText(v)) throw new BacklogError(`${name} must not contain "${SEP.trim()}", a line break or a control character`);
    const kind = secretIn(v);
    if (kind) throw new BacklogError(`${name} looks like a secret (${kind}) — never write secret values`);
  }
  if (!(CARD.test(card) && (opts.cards ? opts.cards(card) : true))) throw new BacklogError(`--card ${card || "(none)"} is not a card of the plan`);
  if (!file || isAbsolute(file) || file.startsWith("/") || /^[A-Za-z]:/.test(file) || file.split(/[\\/]/).includes("..")) throw new BacklogError(`--file ${file || "(none)"} must be a path inside the project (not absolute, no ..)`);
  if (!(opts.exists ? opts.exists(file) : existsSync(join(root, file)))) throw new BacklogError(`--file ${file} does not exist in the project`);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new BacklogError("no date for the row");
  const verify = (l, id) => {
    const got = parseBacklog(`${BACKLOG_MARKER}\n${l}`);
    const r = got.rows[0];
    if (got.issues.length || !r || r.id !== id || r.date !== today || r.card !== card || r.file !== file || r.note !== note || r.lintable !== Boolean(fields.lintable)) throw new BacklogError("the line would not read back as the same fields");
  };
  return appendLine(root, (id) => `- ${id}${SEP}${today}${SEP}${card}${SEP}${file}${SEP}${lint}${SEP}${note}`, opts.header, nextId, verify);
}

/**
 * Append one closing line (rule 5). `status`: folded (ref = a card id of the plan) | dropped (ref = a reason).
 * Refuses an unknown id, a row already closed, an invalid ref. Returns the id.
 */
export function closeRow(root, id, status, ref, opts = {}) {
  const what = clean(ref);
  if (!CLOSE_STATUSES.includes(status)) throw new BacklogError(`status must be one of ${CLOSE_STATUSES.join(", ")}`);
  if (!what) throw new BacklogError(status === "dropped" ? "dropped needs a reason" : "folded needs a card id");
  if (badText(what)) throw new BacklogError(`the ${status === "dropped" ? "reason" : "card id"} must not contain "${SEP.trim()}", a line break or a control character`);
  const kind = secretIn(what);
  if (kind) throw new BacklogError(`the ${status === "dropped" ? "reason" : "card id"} looks like a secret (${kind}) — never write secret values`);
  if (status === "folded" && !(CARD.test(what) && (opts.cards ? opts.cards(what) : true))) throw new BacklogError(`folded needs a card id of the plan (${what} is not one)`);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new BacklogError("no date for the closing line");
  if (!existsSync(join(root, BACKLOG_FILE))) throw new BacklogError(`no row ${id} — ${BACKLOG_FILE} does not exist`);
  return appendLine(
    root,
    () => `- ${id} → ${status}${SEP}${today}${SEP}${what}`,
    null,
    (text) => {
      const r = parseBacklog(text).rows.find((x) => x.id === id);
      if (!r) throw new BacklogError(`no row ${id} in ${BACKLOG_FILE}`);
      if (r.status !== "open") throw new BacklogError(`${id} is already ${r.status} — a mistake is corrected with a new row`);
      return id;
    },
    (l, made) => {
      const got = parseBacklog(`${BACKLOG_MARKER}\n- ${made}${SEP}2000-01-01${SEP}T-M1-01${SEP}a${SEP}-${SEP}n\n${l}`);
      const c = got.rows[0]?.closes[0];
      if (got.issues.length || c?.status !== status || c.date !== today || c.ref !== what) throw new BacklogError("the line would not read back as the same fields");
    },
  );
}

/** One line of the listing / start text for a row. */
export const rowLine = (r) => [r.id, r.card, r.file, r.lintable ? "lintable" : "-", r.note].join(SEP);
