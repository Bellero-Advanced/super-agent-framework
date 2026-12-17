import { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { SECRET_PATTERNS } from "./secrets.mjs";

/**
 * The live-action log and the AI decision log — docs/specs/audit-logs.md (rules 1-4, 6). Two append-only files, one row per live
 * action (`L-`) or per decision the AI took on its own (`A-`). This module reads the files and appends lines; it never rewrites or
 * removes a line and never commits. Same approach as backlog.mjs (lock file, read-back check before the write), and it refuses
 * to write through a link. No dependency on plan.mjs.
 */

export const LOG_KINDS = ["live", "decision"];
export const LOG_FILES = { live: "docs/plan/live-log.md", decision: "docs/plan/decision-log.md" };
export const LOG_MARKERS = { live: "<!-- live log: append only -->", decision: "<!-- decision log: append only -->" };
const PREFIX = { live: "L", decision: "A" };
/** The text fields of a row after the card (and, for a live row, its orders), in line order: `key` in the arguments, `label` in the line, `flag` of the command. */
export const LOG_FIELDS = {
  live: [
    { key: "dryRun", label: "dry run", flag: "--dry-run", required: true },
    { key: "result", label: "result", flag: "--result", required: true },
    { key: "rollback", label: "rollback", flag: "--rollback", required: true },
  ],
  decision: [
    { key: "what", label: "what", flag: "--what", required: true },
    { key: "why", label: "why", flag: "--why", required: true },
    { key: "undo", label: "undo", flag: "--undo", required: false },
  ],
};
/** Longest text per field, in characters (spec rule 4), and how many rows of each log the listing shows (rule 6). */
export const LOG_LIMITS = { dryRun: 300, result: 300, rollback: 300, what: 300, why: 300, undo: 300, list: 10 };

const SEP = " · ";
const NONE = "-";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CARD = /^T-M\d+-\d{2,3}$/;
const ORDER_ID = /^O-\d{3,}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 15000;
const LOCK_POLL_MS = 25;

export class AuditLogError extends Error {}

const linesOf = (text) => text.replace(/^﻿/, "").split(/\r?\n/);
const idPattern = (kind) => new RegExp(`^${PREFIX[kind]}-\\d{3,}$`);
const startPattern = (kind) => new RegExp(`^- ${PREFIX[kind]}-\\d+ · `);
const anyId = (kind) => new RegExp(`^- ${PREFIX[kind]}-(\\d+)\\b`);
const shape = (kind) =>
  `- ${PREFIX[kind]}-<nnn> · <date> · <card>${kind === "live" ? " · orders: <O-id,…>" : ""}${LOG_FIELDS[kind].map((f) => ` · ${f.label}: <text>`).join("")}`;

/**
 * Parse one log. Below the marker every non-blank line must be a row; anything else is an issue with its line number.
 * → { rows: [{ id, date, card, orders (live only), <field key>…, line }], issues, hasMarker }
 */
export function parseLog(kind, text) {
  const file = LOG_FILES[kind];
  const rows = [];
  const issues = [];
  const at = (line, msg) => issues.push(`${file}:${line}: ${msg}`);
  const lines = linesOf(text ?? "");
  const mark = lines.findIndex((l) => l.trim() === LOG_MARKERS[kind]);
  if (mark < 0) {
    if ((text ?? "").trim()) at(1, `the marker line ${LOG_MARKERS[kind]} is missing — rows cannot be read`);
    return { rows, issues, hasMarker: false };
  }
  const fields = LOG_FIELDS[kind];
  const want = 3 + (kind === "live" ? 1 : 0) + fields.length;
  const seen = new Set();
  let highest = 0;
  for (let i = mark + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const line = i + 1;
    if (!startPattern(kind).test(raw)) {
      at(line, `not a row (expected \`${shape(kind)}\`)`);
      continue;
    }
    const f = raw.slice(2).split(SEP);
    if (f.length !== want) {
      at(line, f.length > want ? `a row has exactly ${want} fields — a text field must not contain ·` : `not a valid row (expected \`${shape(kind)}\`)`);
      continue;
    }
    const [id, date, card, ...rest] = f;
    const row = { id, date, card, line };
    let ok = idPattern(kind).test(id) && DATE.test(date) && CARD.test(card);
    if (kind === "live") {
      const field = rest.shift();
      const orders = field.startsWith("orders: ") ? field.slice("orders: ".length).split(",") : [];
      row.orders = orders;
      ok = ok && orders.length > 0 && orders.every((o) => ORDER_ID.test(o));
    }
    fields.forEach((fd, k) => {
      const prefix = `${fd.label}: `;
      const v = rest[k].startsWith(prefix) ? rest[k].slice(prefix.length).trim() : "";
      row[fd.key] = v;
      ok = ok && Boolean(v);
    });
    if (!ok) {
      at(line, `not a valid row (expected \`${shape(kind)}\`)`);
      continue;
    }
    const n = Number(id.slice(2));
    if (seen.has(id)) at(line, `duplicate id ${id}`);
    else if (n <= highest) at(line, `id ${id} does not increase (the highest so far is ${PREFIX[kind]}-${String(highest).padStart(3, "0")})`);
    highest = Math.max(highest, n);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push(row);
  }
  return { rows, issues, hasMarker: true };
}

export function readLog(root, kind) {
  const file = join(root, LOG_FILES[kind]);
  return existsSync(file) ? parseLog(kind, readFileSync(file, "utf8")) : { rows: [], issues: [], hasMarker: false };
}

/** One line of the listing for a row. */
export const logLine = (kind, r) => [r.id, r.date, r.card, ...(kind === "live" ? [`orders: ${r.orders.join(",")}`] : []), ...LOG_FIELDS[kind].map((f) => `${f.label}: ${r[f.key]}`)].join(SEP);

/** Rule 5: the ids of `cardIds` that no row of the live log names. */
export const cardsWithoutLiveRow = (cardIds, rows) => cardIds.filter((id) => !rows.some((r) => r.card === id));

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const badText = (v) => v.includes(SEP) || CONTROL.test(v) || v.startsWith("·") || v.endsWith("·");
/** `extra`: the project's policies.secrets.extraPatterns (regular expression sources), checked with the built-in patterns. */
const secretIn = (v, extra = []) => [...SECRET_PATTERNS, ...extra.map((p, i) => [`custom pattern ${i + 1}`, new RegExp(p)])].find(([, re]) => re.test(v))?.[0];

function nextId(kind, text) {
  let top = 0;
  for (const l of linesOf(text)) {
    const m = l.trim().match(anyId(kind));
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `${PREFIX[kind]}-${String(top + 1).padStart(3, "0")}`;
}

/** Every folder of `rel` and the file itself that exists must be a plain folder or file — a link is refused. */
function refuseLinks(root, rel) {
  let p = root;
  const parts = rel.split("/");
  for (let i = 0; i < parts.length; i++) {
    p = join(p, parts[i]);
    let st;
    try {
      st = lstatSync(p);
    } catch (e) {
      if (e.code === "ENOENT") return;
      throw e;
    }
    if (st.isSymbolicLink()) throw new AuditLogError(`${parts.slice(0, i + 1).join("/")} is a link — nothing written (a log is a plain file in the project)`);
    if (i === parts.length - 1 && !st.isFile()) throw new AuditLogError(`${rel} is not a plain file — nothing written`);
  }
}

function withLock(file, label, fn) {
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
      if (Date.now() - start > LOCK_WAIT_MS) throw new AuditLogError(`${label} is locked by another command (${lock}) — wait and retry`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_POLL_MS);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Append one line under the lock, through a handle that refuses a link (O_NOFOLLOW where the system has it); `verify(line, id)` throws when the line would not read back. */
function appendLine(root, kind, line, header, verify) {
  const rel = LOG_FILES[kind];
  const file = join(root, rel);
  refuseLinks(root, rel);
  refuseLinks(root, `${rel}.lock`);
  mkdirSync(join(file, ".."), { recursive: true });
  return withLock(file, rel, () => {
    refuseLinks(root, rel);
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const fresh = !text.trim();
    if (!fresh && !linesOf(text).some((l) => l.trim() === LOG_MARKERS[kind])) throw new AuditLogError(`${rel} has no marker line ${LOG_MARKERS[kind]} — nothing appended`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const id = nextId(kind, fresh ? "" : text);
    const made = line(id);
    verify(made, id);
    let lead = "";
    if (fresh) lead = `${(header ?? `# ${rel}\n\n${LOG_MARKERS[kind]}`).replace(/\r?\n/g, eol)}${eol}`;
    else if (!text.endsWith("\n")) lead = eol;
    const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o644);
    try {
      writeSync(fd, `${lead}${made}${eol}`);
    } finally {
      closeSync(fd);
    }
    return id;
  });
}

function checkFields(kind, fields, extra) {
  const out = {};
  for (const f of LOG_FIELDS[kind]) {
    const v = clean(fields[f.key]);
    if (!v && f.required) throw new AuditLogError(`${f.flag} is empty`);
    const value = v || NONE;
    if (v) {
      if (badText(v)) throw new AuditLogError(`${f.flag} must not contain "${SEP.trim()}", a line break or a control character`);
      if (v.length > LOG_LIMITS[f.key]) throw new AuditLogError(`${f.flag} is ${v.length} characters — at most ${LOG_LIMITS[f.key]}`);
      const secret = secretIn(v, extra);
      if (secret) throw new AuditLogError(`${f.flag} looks like a secret (${secret}) — never write secret values`);
    }
    out[f.key] = value;
  }
  return out;
}

function checkCard(card, opts) {
  const id = clean(card);
  if (!CARD.test(id) || !(opts.cardOf ? opts.cardOf(id) : null)) throw new AuditLogError(`${id || "(no card)"} is not a card of the plan`);
  return id;
}

function checkToday(opts) {
  if (!DATE.test(opts.today ?? "")) throw new AuditLogError("no date for the row");
  return opts.today;
}

function verifyRead(kind, got, id, expect) {
  const row = parseLog(kind, `${LOG_MARKERS[kind]}\n${got}`);
  const r = row.rows[0];
  if (row.issues.length || !r || r.id !== id || Object.entries(expect).some(([k, v]) => (Array.isArray(v) ? v.join(",") !== r[k].join(",") : r[k] !== v))) {
    throw new AuditLogError("the line would not read back as the same fields");
  }
}

/**
 * Rule 2: append one live row. `fields`: { card, orders: [O-id…], dryRun, result, rollback }. `opts`: { today, header, extraPatterns,
 * cardOf (id → { live, orders } | null), orders (the parsed orders of orders.mjs) }. Refuses (AuditLogError, nothing written) a card that is not
 * `live: true`, an order the card does not name, and an order that is not an active allow order. Returns the new id.
 */
export function appendLive(root, fields, opts = {}) {
  const card = checkCard(fields.card, opts);
  const today = checkToday(opts);
  const info = opts.cardOf(card);
  if (!info.live) throw new AuditLogError(`${card} is not a live card (live: true) — only a live card has a live-action row`);
  const orders = fields.orders ?? [];
  if (!orders.length) throw new AuditLogError("--order is empty — name the allow order(s) the action ran under");
  for (const o of orders) {
    if (!ORDER_ID.test(o)) throw new AuditLogError(`${o} is not an order id (O-<nnn>)`);
    if (orders.indexOf(o) !== orders.lastIndexOf(o)) throw new AuditLogError(`${o} is named twice`);
    if (!(info.orders ?? []).includes(o)) throw new AuditLogError(`${card} does not name ${o} in orders:`);
    const order = (opts.orders ?? []).find((x) => x.id === o);
    if (!order) throw new AuditLogError(`${o} does not exist`);
    if (order.revoked) throw new AuditLogError(`${o} was revoked on ${order.revoked.date}`);
    if (order.kind !== "allow") throw new AuditLogError(`${o} is a ${order.kind} order, not an allow order`);
  }
  const f = checkFields("live", fields, opts.extraPatterns);
  const line = (id) => `- ${id}${SEP}${today}${SEP}${card}${SEP}orders: ${orders.join(",")}${LOG_FIELDS.live.map((x) => `${SEP}${x.label}: ${f[x.key]}`).join("")}`;
  return appendLine(root, "live", line, opts.header, (got, id) => verifyRead("live", got, id, { date: today, card, orders, ...f }));
}

/**
 * Rule 3: append one decision row. `fields`: { card, what, why, undo? }. Any card of the plan may log one. Returns the new id.
 */
export function appendDecision(root, fields, opts = {}) {
  const card = checkCard(fields.card, opts);
  const today = checkToday(opts);
  const f = checkFields("decision", fields, opts.extraPatterns);
  const line = (id) => `- ${id}${SEP}${today}${SEP}${card}${LOG_FIELDS.decision.map((x) => `${SEP}${x.label}: ${f[x.key]}`).join("")}`;
  return appendLine(root, "decision", line, opts.header, (got, id) => verifyRead("decision", got, id, { date: today, card, ...f }));
}
