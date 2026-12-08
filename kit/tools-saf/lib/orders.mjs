import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { SECRET_PATTERNS } from "./secrets.mjs";

/**
 * Standing orders — docs/specs/standing-orders.md (D-028, rules 1-3, 6-7). One append-only file of the owner's orders: what is
 * allowed or forbidden, with its exceptions in the owner's words. This module reads the file and appends lines; it never
 * rewrites or removes a line and never commits. Same approach as backlog.mjs (lock file, read-back check before the write).
 * No dependency on plan.mjs.
 */

export const ORDERS_FILE = "docs/plan/orders.md";
export const ORDERS_MARKER = "<!-- orders: append only -->";
export const ORDER_KINDS = ["allow", "forbid"];

const SEP = " · ";
const ID = /^O-\d{3,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ORDER_START = /^- O-\d+ · /;
const REVOKING = /^- (O-\d{3,}) → revoked · (\d{4}-\d{2}-\d{2}) · said:(.*)$/;
const ANY_ID = /^- O-(\d+)\b/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 15000;
const LOCK_POLL_MS = 25;
const ORDER_SHAPE = "- O-<nnn> · <date> · <allow|forbid> · <action> · except: <exceptions or none> · said: <owner words>";

export class OrderError extends Error {}

const linesOf = (text) => text.replace(/^﻿/, "").split(/\r?\n/);

/**
 * Parse the file. Below the marker every non-blank line must be an order or a revocation; anything else is an issue with its line number.
 * → { orders: [{ id, date, kind, action, except, said, line, revoked: { date, said, line } | null }], issues, hasMarker }
 */
export function parseOrders(text) {
  const orders = [];
  const issues = [];
  const byId = new Map();
  const at = (line, msg) => issues.push(`${ORDERS_FILE}:${line}: ${msg}`);
  const lines = linesOf(text ?? "");
  const mark = lines.findIndex((l) => l.trim() === ORDERS_MARKER);
  if (mark < 0) {
    if ((text ?? "").trim()) at(1, `the marker line ${ORDERS_MARKER} is missing — orders cannot be read`);
    return { orders, issues, hasMarker: false };
  }
  let highest = 0;
  for (let i = mark + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const line = i + 1;
    if (CONTROL.test(raw)) {
      at(line, "a line must not hold a control or escape character");
      continue;
    }
    const rev = raw.match(REVOKING);
    if (rev) {
      const [, id, date, said] = rev;
      const o = byId.get(id);
      if (!said.trim()) at(line, `revocation of ${id} has an empty said: — the owner's words are required`);
      else if (said.includes(SEP)) at(line, "text fields must not contain ·");
      else if (!o) at(line, `revocation of ${id}, which has no order above it`);
      else if (o.revoked) at(line, `${id} is already revoked (line ${o.revoked.line})`);
      else o.revoked = { date, said: said.trim(), line };
      continue;
    }
    if (!ORDER_START.test(raw)) {
      at(line, `not an order or a revocation (expected \`${ORDER_SHAPE}\`)`);
      continue;
    }
    const f = raw.slice(2).split(SEP);
    const [id, date, kind, action, except, said] = f;
    if (f.length !== 6 || !ID.test(id) || !DATE.test(date) || !ORDER_KINDS.includes(kind) || !action || !except?.startsWith("except: ") || !except.slice(8).trim() || !said?.startsWith("said: ") || !said.slice(6).trim()) {
      at(line, f.length > 6 ? "an order has exactly 6 fields — a text field must not contain ·" : `not a valid order (expected \`${ORDER_SHAPE}\`)`);
      continue;
    }
    const n = Number(id.slice(2));
    if (byId.has(id)) at(line, `duplicate id ${id}`);
    else if (n <= highest) at(line, `id ${id} does not increase (the highest so far is O-${String(highest).padStart(3, "0")})`);
    highest = Math.max(highest, n);
    if (byId.has(id)) continue;
    const order = { id, date, kind, action: action.trim(), except: except.slice(8).trim(), said: said.slice(6).trim(), line, revoked: null };
    byId.set(id, order);
    orders.push(order);
  }
  return { orders, issues, hasMarker: true };
}

export function readOrders(root) {
  const file = join(root, ORDERS_FILE);
  return existsSync(file) ? parseOrders(readFileSync(file, "utf8")) : { orders: [], issues: [], hasMarker: false };
}

/** Orders no revocation names. */
export const activeOrders = (orders) => orders.filter((o) => !o.revoked);

/** Rule 7: what is wrong with the orders a live card names (an empty list = fine). `orders`: the parsed list. */
export function liveOrderProblems(card, orders) {
  if (!card.live) return [];
  if (!card.orders?.length) return ["it names no order"];
  return card.orders.flatMap((id) => {
    const o = orders.find((x) => x.id === id);
    if (!o) return [`${id} does not exist`];
    if (o.revoked) return [`${id} was revoked on ${o.revoked.date}`];
    if (o.kind !== "allow") return [`${id} is a ${o.kind} order, not an allow order`];
    return [];
  });
}

/** One line of the listing for an order. */
export const orderLine = (o) => [o.id, o.kind, o.action, `except: ${o.except}`, `said: ${o.said}`].join(SEP);

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const badText = (v) => v.includes(SEP) || CONTROL.test(v) || v.startsWith("·") || v.endsWith("·");
/** `extra`: the project's policies.secrets.extraPatterns (regular expression sources), checked with the built-in patterns. */
const secretIn = (v, extra = []) => [...SECRET_PATTERNS, ...extra.map((p, i) => [`custom pattern ${i + 1}`, new RegExp(p)])].find(([, re]) => re.test(v))?.[0];

function nextId(text) {
  let top = 0;
  for (const l of linesOf(text)) {
    const m = l.trim().match(ANY_ID);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `O-${String(top + 1).padStart(3, "0")}`;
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
      if (Date.now() - start > LOCK_WAIT_MS) throw new OrderError(`${ORDERS_FILE} is locked by another command (${lock}) — wait and retry`);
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
  const file = join(root, ORDERS_FILE);
  mkdirSync(dirname(file), { recursive: true });
  return withLock(file, () => {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const fresh = !text.trim();
    if (!fresh && !linesOf(text).some((l) => l.trim() === ORDERS_MARKER)) throw new OrderError(`${ORDERS_FILE} has no marker line ${ORDERS_MARKER} — nothing appended`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const made = pick(fresh ? "" : text);
    verify(line(made), made);
    let lead = "";
    if (fresh) lead = `${(header ?? `# Standing orders\n\n${ORDERS_MARKER}`).replace(/\r?\n/g, eol)}${eol}`;
    else if (!text.endsWith("\n")) lead = eol;
    appendFileSync(file, `${lead}${line(made)}${eol}`);
    return made;
  });
}

function checkText(name, v, extra) {
  if (!v) throw new OrderError(`${name} is empty`);
  if (badText(v)) throw new OrderError(`${name} must not contain "${SEP.trim()}", a line break or a control character`);
  const kind = secretIn(v, extra);
  if (kind) throw new OrderError(`${name} looks like a secret (${kind}) — never write secret values`);
}

/**
 * Append one order (rule 3). `fields`: { kind: allow|forbid, action, except, said }. `opts`: { today, header, extraPatterns }.
 * Refuses (OrderError, nothing written). Returns the new id.
 */
export function appendOrder(root, fields, opts = {}) {
  const kind = clean(fields.kind);
  if (!ORDER_KINDS.includes(kind)) throw new OrderError("give exactly one of --allow and --forbid");
  const action = clean(fields.action);
  const except = clean(fields.except);
  const said = clean(fields.said);
  checkText("--action", action, opts.extraPatterns);
  checkText("--except", except, opts.extraPatterns);
  checkText("--said", said, opts.extraPatterns);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new OrderError("no date for the order");
  const verify = (l, id) => {
    const o = parseOrders(`${ORDERS_MARKER}\n${l}`).orders[0];
    if (!o || o.id !== id || o.date !== today || o.kind !== kind || o.action !== action || o.except !== except || o.said !== said || parseOrders(`${ORDERS_MARKER}\n${l}`).issues.length) throw new OrderError("the line would not read back as the same fields");
  };
  return appendLine(root, (id) => `- ${id}${SEP}${today}${SEP}${kind}${SEP}${action}${SEP}except: ${except}${SEP}said: ${said}`, opts.header, nextId, verify);
}

/** Append one revocation (rule 3). Refuses an unknown or already revoked id. Returns the id. */
export function revokeOrder(root, id, saidText, opts = {}) {
  const said = clean(saidText);
  checkText("--said", said, opts.extraPatterns);
  const today = opts.today;
  if (!DATE.test(today ?? "")) throw new OrderError("no date for the revocation");
  if (!existsSync(join(root, ORDERS_FILE))) throw new OrderError(`no order ${id} — ${ORDERS_FILE} does not exist`);
  return appendLine(
    root,
    () => `- ${id} → revoked${SEP}${today}${SEP}said: ${said}`,
    null,
    (text) => {
      const o = parseOrders(text).orders.find((x) => x.id === id);
      if (!o) throw new OrderError(`no order ${id} in ${ORDERS_FILE}`);
      if (o.revoked) throw new OrderError(`${id} is already revoked — a mistake is corrected with a new order`);
      return id;
    },
    (l, made) => {
      const got = parseOrders(`${ORDERS_MARKER}\n- ${made}${SEP}2000-01-01${SEP}allow${SEP}a${SEP}except: n${SEP}said: s\n${l}`);
      if (got.issues.length || got.orders[0]?.revoked?.date !== today || got.orders[0].revoked.said !== said) throw new OrderError("the line would not read back as the same fields");
    },
  );
}
