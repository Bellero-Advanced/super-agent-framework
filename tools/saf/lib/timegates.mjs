import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { APPROVAL_KINDS } from "./approvals.mjs";
import { git } from "./git.mjs";
import { lockedWhy } from "./mergelock.mjs";
import { EVIDENCE_DIR, MIRROR_FILE, STATE_FILE, briefOutcome, formatTime, loadPlan } from "./plan.mjs";
import { RELEASE_LOG, readReleaseLog } from "./release.mjs";
import { scriptCommand } from "./config.mjs";
import { textFor } from "./text.mjs";

/**
 * Gates that need time after a release — docs/specs/time-gates.md (T-M7-17, D-036).
 *
 * Gate fields (`after: release`, `days`, `expect`, `outcome`) are read by `parseMilestone`; this module checks them, counts the
 * days, and runs `task:watch <M>`. Nothing here sleeps and nothing reads the real date or the real `gh`: the clock (`ctx.now`),
 * the command runner (`ctx.run`) and GitHub (`ctx.gh`) are injected. It imports `plan.mjs` (which imports it back) and uses it
 * only inside functions, never at load time.
 *
 * A day is a calendar day in `people.timeZone`; every instant read from a file, git or GitHub must be a full ISO-8601 time with
 * `Z` or an offset — anything else is refused, never guessed.
 */

/** Data, not logic: every limit and name of the time gates (spec rules 1-6). */
export const TIME_GATE = {
  after: "release", // the only value of the gate field `after`
  pendingWord: "after release", // rule 1: what `task:verify <M>` records for a time gate (`pending: after release`)
  graceHours: 2, // rule 3: hours after `everyHours` before a missing scheduled run fails the day
  postShipId: "post-ship", // rule 5: the gate that holds the after-release items of the cards
  watchSuffix: ".watch.json", // rule 2: docs/plan/evidence/<M>.watch.json
  maxDays: 365,
  maxEveryHours: 24 * 31,
  workflowFile: /^[A-Za-z0-9][A-Za-z0-9._-]*\.ya?ml$/, // rule 3: a file name in .github/workflows, never a path or an option
  releaseVersion: /^\d+\.\d+\.\d+$/,
  tagPrefix: "v",
  ghTimeoutMs: 60_000,
  ghMaxBuffer: 1024 * 1024,
  whoMax: 80,
  noteMax: 300,
  mark: /(?:^|\s)[—–-]\s*after release:[ \t]*([^—–]*\S)[ \t]*$/i, // rule 5: the final segment `— after release: <who>` after the backticked command (the name holds no dash of its own kind)
  markBare: /(?:^|\s)[—–-]\s*after release:[ \t]*$/i,
  exit: { ok: 0, refused: 1, usage: 2 },
};

export class TimeGateError extends Error {}

export const watchPath = (mid) => `${EVIDENCE_DIR}/${mid}${TIME_GATE.watchSuffix}`;
export const POST_SHIP_KEY = (card, cmd) => `${card}\u0000${cmd}`;
const oneLine = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();

// ── strict dates ─────────────────────────────────────────────────────────────

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds of a full ISO-8601 time with `Z` or an offset; `null` for anything else (no date-only, no local time, no invalid calendar date). */
export function parseInstant(text) {
  const m = typeof text === "string" ? INSTANT.exec(text) : null;
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 59) return null;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  if (m[7] !== "Z" && (Number(m[7].slice(1, 3)) > 23 || Number(m[7].slice(4, 6)) > 59)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** `YYYY-MM-DD` of an instant in a time zone (throws `TimeGateError` naming `people.timeZone` when the zone is unknown). */
export function dayOf(ms, timeZone) {
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  } catch {
    throw new TimeGateError(`people.timeZone "${oneLine(timeZone)}" is not a time zone`);
  }
}

/** A calendar day `YYYY-MM-DD` as a whole number of days (consecutive days differ by 1); `null` when it is not a real date. */
export function dayNumber(day) {
  const m = typeof day === "string" ? DAY.exec(day) : null;
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? Math.round(at.getTime() / 86_400_000) : null;
}

// ── the gate fields (rules 1-4) ──────────────────────────────────────────────

const whole = (v, max) => {
  const raw = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  const n = /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
  return n !== null && n <= max ? n : null;
};

/**
 * The time-gate fields of one gate record → `{ fields, issues }` (`fields` is spread into the gate; empty for an ordinary gate).
 * `gate` = { id, run, slice } as `parseMilestone` read them; `file` names the milestone file in every issue.
 */
export function parseTimeGateFields(rec, file, gate) {
  const issues = [];
  const at = `${file}: gate "${gate.id}"`;
  const isPostShip = gate.id === TIME_GATE.postShipId;
  const given = ["after", "days", "expect", "outcome"].filter((k) => rec[k] !== undefined);
  if (!given.length && !isPostShip) return { fields: {}, issues };
  const fields = {};
  if (rec.after === undefined) issues.push(`${at} sets ${given.join(", ") || "its id"} but not after: ${TIME_GATE.after} — ${isPostShip && !given.length ? `the gate "${TIME_GATE.postShipId}" is a time gate` : "these fields are for a time gate"}`);
  else if (String(rec.after).trim() !== TIME_GATE.after) issues.push(`${at} after must be ${TIME_GATE.after}`);
  else fields.after = TIME_GATE.after;
  if (rec.days !== undefined) {
    const n = whole(rec.days, TIME_GATE.maxDays);
    if (n === null) issues.push(`${at} days must be a whole number from 1 to ${TIME_GATE.maxDays} (TIME_GATE.maxDays)`);
    else fields.days = n;
  }
  if (rec.expect !== undefined) {
    const e = rec.expect !== null && typeof rec.expect === "object" && !Array.isArray(rec.expect) ? rec.expect : null;
    const extra = e ? Object.keys(e).filter((k) => k !== "workflow" && k !== "everyHours") : [];
    const workflow = e && typeof e.workflow === "string" ? e.workflow.trim() : "";
    const every = e ? whole(e.everyHours, TIME_GATE.maxEveryHours) : null;
    if (!e) issues.push(`${at} expect must be { workflow: <file>, everyHours: <n> }`);
    else if (extra.length) issues.push(`${at} expect has an unknown key: ${extra.join(", ")} — only workflow and everyHours`);
    else if (!TIME_GATE.workflowFile.test(workflow)) issues.push(`${at} expect.workflow must be a workflow file name (letters, digits, . _ -, ending .yml or .yaml), not a path`);
    else if (every === null) issues.push(`${at} expect.everyHours must be a whole number from 1 to ${TIME_GATE.maxEveryHours} (TIME_GATE.maxEveryHours)`);
    else fields.expect = { workflow, everyHours: every };
  }
  if (rec.outcome !== undefined) {
    const v = String(rec.outcome).trim();
    if (v !== "true" && v !== "false") issues.push(`${at} outcome must be true or false`);
    else if (v === "true") fields.outcome = true;
  }
  if (gate.slice !== undefined) issues.push(`${at} has after and slice — a slice gate is the owner's look before the release`);
  if (fields.outcome && (fields.days !== undefined || fields.expect || gate.run.length)) issues.push(`${at} has outcome and days, expect or run — an outcome gate passes by the owner's recorded answer only`);
  if (isPostShip && (fields.days !== undefined || fields.expect || fields.outcome || gate.run.length)) issues.push(`${at} is the post-ship gate: its commands are the after-release items of the cards, it takes no days, expect, outcome or run`);
  if (!isPostShip && !issues.length && fields.days === undefined && !fields.expect && !fields.outcome && !gate.run.length) issues.push(`${at} is a time gate with no days, expect, outcome or run — nothing could ever pass it`);
  if (!issues.length && !isPostShip && !fields.outcome && fields.days === undefined) fields.days = 1; // a run or an expect without `days` = one day
  return { fields: issues.length ? {} : fields, issues };
}

// ── the after-release mark of a card (rule 5) ────────────────────────────────

/** The text after the backticked command of a "Done when" item → `{ who }` (a mark with a name), `{ who: "" }` (a mark without one) or `null`. */
export function parseAfterMark(rest) {
  const m = TIME_GATE.mark.exec(rest);
  if (m) return { who: m[1].trim() };
  return TIME_GATE.markBare.test(rest) ? { who: "" } : null;
}

// ── the watch file (rules 2-3, 5) ────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The text of `<M>.watch.json` → `{ ok: true, watch }` or `{ ok: false, file, why }`. Every result needs a strict time. */
export function parseWatch(text, mid) {
  const file = watchPath(mid);
  const bad = (why) => ({ ok: false, file, why });
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return bad("JSON is not readable");
  }
  if (!isObj(data) || data.milestone !== mid || !isObj(data.gates) || !Array.isArray(data.postShip)) return bad(`not a watch file of ${mid} (milestone, gates and postShip are needed)`);
  if (data.release !== undefined && !(isObj(data.release) && typeof data.release.version === "string" && typeof data.release.tag === "string" && parseInstant(data.release.at) !== null)) return bad("release needs version, tag and a time with Z or an offset");
  for (const [id, list] of Object.entries(data.gates)) {
    if (!Array.isArray(list) || !list.every((r) => isObj(r) && parseInstant(r.at) !== null && (r.pass === true || r.pass === false || r.pass === null))) return bad(`gate "${oneLine(id)}": every result needs at (a time with Z or an offset) and pass (true, false or null)`);
  }
  if (!data.postShip.every((r) => isObj(r) && typeof r.card === "string" && typeof r.cmd === "string" && typeof r.who === "string" && parseInstant(r.at) !== null && typeof r.pass === "boolean")) return bad("every postShip result needs card, cmd, who, at (a time with Z or an offset) and pass");
  return { ok: true, file, watch: data };
}

/** The release-log entries of a milestone (spec rule 2 says "the release tag": the first entry whose tag exists is the one counted). */
export const releasesOf = (logText, mid) => readReleaseLog(logText).filter((e) => e.mid === mid);

/** Rule 5: the after-release items of the cards of a milestone → [{ card, cmd, who }] in card order. */
export function postShipItems(plan, m) {
  return m.cards.flatMap((id) => (plan.cards.get(id)?.afterRelease ?? []).map((x) => ({ card: id, cmd: x.cmd, who: x.who })));
}

/** The newest result of every after-release item: Map key → result. */
export function latestPostShip(watch) {
  const out = new Map();
  for (const r of watch?.postShip ?? []) {
    const k = POST_SHIP_KEY(r.card, r.cmd);
    const old = out.get(k);
    if (!old || parseInstant(r.at) >= parseInstant(old.at)) out.set(k, r);
  }
  return out;
}

/** The newest result of each calendar day (in `tz`) after the release day → [{ n, day, pass, result }] ascending. */
function perDay(results, releaseMs, tz) {
  const releaseDay = dayNumber(dayOf(releaseMs, tz));
  const byDay = new Map();
  for (const r of results ?? []) {
    const ms = parseInstant(r.at);
    const day = dayOf(ms, tz);
    const n = dayNumber(day);
    if (n === null || n <= releaseDay) continue; // the release day itself is not counted
    const old = byDay.get(n);
    if (!old || ms >= old.ms) byDay.set(n, { n, day, ms, pass: r.pass === true, result: r });
  }
  return [...byDay.values()].sort((a, b) => a.n - b.n);
}

/** Rule 7: the counted days of a days gate → [{ day, pass }] ascending (days after the release day, the newest result of each; none before the first `task:watch`). */
export function dayList(plan, m, gate) {
  const watch = plan.watch?.get(m.id);
  const releaseMs = watch?.release ? parseInstant(watch.release.at) : null;
  return releaseMs === null ? [] : perDay(watch.gates[gate.id], releaseMs, plan.config.people.timeZone).map((d) => ({ day: d.day, pass: d.pass, result: d.result }));
}

/** Rule 2: `{ count, best, passed }` — `count` = the passing days in a row ending at the newest day, `best` = the longest run. A failed or missing day restarts the count. */
export function countDays(results, releaseMs, tz, need) {
  let run = 0;
  let best = 0;
  let last = null;
  for (const d of perDay(results, releaseMs, tz)) {
    run = d.pass ? (last !== null && d.n === last + 1 ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    last = d.n;
  }
  return { count: run, best, passed: best >= need };
}

/**
 * The state of one time gate of a milestone, from files only: `{ kind, passed, ...numbers }` — the text layer words it.
 * `kind`: `days` · `outcome` · `postShip`.
 */
export function timeGateState(plan, m, gate) {
  const watch = plan.watch?.get(m.id) ?? null;
  const tz = plan.config.people.timeZone;
  if (gate.outcome) {
    const answer = (plan.approvals?.targets?.get(m.id) ?? []).filter((r) => r.kind === "outcome").at(-1);
    return { kind: "outcome", passed: Boolean(answer), pick: answer?.pick ?? null };
  }
  if (gate.id === TIME_GATE.postShipId) {
    const items = postShipItems(plan, m);
    const latest = latestPostShip(watch);
    const done = items.filter((x) => latest.get(POST_SHIP_KEY(x.card, x.cmd))?.pass === true).length;
    return { kind: "postShip", passed: items.length > 0 && done === items.length, done, total: items.length };
  }
  const need = gate.days ?? 1;
  const releaseMs = watch?.release ? parseInstant(watch.release.at) : null;
  if (releaseMs === null) return { kind: "days", passed: false, count: 0, best: 0, need };
  try {
    const r = countDays(watch.gates[gate.id], releaseMs, tz, need);
    return { kind: "days", passed: r.passed, count: r.count, best: r.best, need };
  } catch (e) {
    if (e instanceof TimeGateError) return { kind: "days", passed: false, count: 0, best: 0, need, problem: e.message };
    throw e;
  }
}

/** Rule 6: `{ released, total, passed }` for a milestone; `total` is the number of its time gates. */
export function afterReleaseOf(plan, m) {
  const gates = m.gates.filter((g) => g.after);
  return { released: (plan.releases ?? []).some((e) => e.mid === m.id), total: gates.length, passed: gates.filter((g) => g.state?.passed).length };
}

// ── task:watch (rules 2-5) ───────────────────────────────────────────────────

const readTextOrNull = (root, rel) => {
  const abs = join(root, rel);
  return existsSync(abs) ? readFileSync(abs, "utf8") : null;
};

/** The release of a milestone: the first release-log entry whose tag exists in this repository → { version, tag, at } or a reason. */
function releaseOf(ctx, entries) {
  const problems = [];
  for (const e of entries) {
    if (!TIME_GATE.releaseVersion.test(e.version)) {
      problems.push(`${RELEASE_LOG} names the version "${oneLine(e.version)}", which is not x.y.z`);
      continue;
    }
    const tag = `${TIME_GATE.tagPrefix}${e.version}`;
    let out;
    try {
      out = git(ctx.root, ["for-each-ref", "--format=%(creatordate:iso-strict)", `refs/tags/${tag}`]).trim();
    } catch (err) {
      return { problem: `git could not read the tag ${tag} (${oneLine(String(err?.stderr || err?.message || err).split("\n")[0])})` };
    }
    if (!out) continue;
    if (parseInstant(out) === null) return { problem: `the date of the tag ${tag} ("${oneLine(out)}") is not a full time with an offset` };
    return { release: { version: e.version, tag, at: out } };
  }
  return { problem: problems[0] ?? null };
}

/** Rule 3: the scheduled-run check of one gate → `{ ok: true | false | null, line, schedule }` (`null` = could not be checked: the day is not counted). */
function scheduleCheck(ctx, plan, expect, nowMs, releaseMs) {
  const text = textFor(plan.config.people.docLanguage).timeGate;
  const tz = plan.config.people.timeZone;
  const r = ctx.gh ? ctx.gh(["run", "list", "--workflow", expect.workflow, "--limit", "1", "--json", "createdAt"]) : { missing: true };
  if (r.missing) return { ok: null, line: text.ghMissing(expect.workflow) };
  if (r.code !== 0) return { ok: null, line: text.ghFailed(expect.workflow, oneLine(String(r.err || r.out || `exit ${r.code}`).split("\n")[0]).slice(0, TIME_GATE.noteMax)) };
  let runs;
  try {
    runs = JSON.parse(r.out);
  } catch {
    return { ok: null, line: text.ghUnreadable(expect.workflow) };
  }
  if (!Array.isArray(runs) || (runs.length && (!isObj(runs[0]) || parseInstant(runs[0].createdAt) === null))) return { ok: null, line: text.ghUnreadable(expect.workflow) };
  const newest = runs.length ? parseInstant(runs[0].createdAt) : null;
  const limit = (expect.everyHours + TIME_GATE.graceHours) * 3_600_000;
  const since = newest ?? releaseMs;
  if (newest !== null && nowMs - newest <= limit) return { ok: true, line: text.scheduleOk(expect.workflow, formatTime(new Date(newest).toISOString(), tz)), schedule: { workflow: expect.workflow, newest: runs[0].createdAt } };
  return { ok: false, line: text.noScheduledRun(formatTime(new Date(since).toISOString(), tz), tz), dispatch: text.dispatchLine(expect.workflow), schedule: { workflow: expect.workflow, newest: runs[0]?.createdAt ?? null } };
}

const withoutDay = (list, day, tz) => list.filter((r) => dayOf(parseInstant(r.at), tz) !== day);

/** The first part of `rel` (a path inside `root`) that is a link, or null. A part that does not exist is fine. */
export function linkIn(root, rel) {
  let p = root;
  for (const part of rel.split("/")) {
    p = join(p, part);
    let st;
    try {
      st = lstatSync(p);
    } catch {
      return null;
    }
    if (st.isSymbolicLink()) return p.slice(root.length + 1).split("\\").join("/");
  }
  return null;
}

/**
 * Writes the watch file: a temporary file with a name of its own (process id and random part) created exclusively — it never
 * follows or replaces anything that is already there — then renamed over the target. A target or folder that is a link is refused;
 * the temporary file is removed when anything fails. Returns `null` when written, else the reason.
 */
function writeWatch(ctx, mid, data) {
  const rel = watchPath(mid);
  const link = linkIn(ctx.root, rel);
  if (link) return `${link} is a link`;
  const abs = join(ctx.root, rel);
  const tmp = `${abs}.${process.pid}.${ctx.randomId?.() ?? randomBytes(6).toString("hex")}.tmp`;
  let created = false;
  try {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
    created = true;
    const again = linkIn(ctx.root, rel); // checked again just before the rename
    if (again) throw new Error(`${again} is a link`);
    renameSync(tmp, abs);
    return null;
  } catch (e) {
    if (created) rmSync(tmp, { force: true });
    return oneLine(e?.code === "EEXIST" ? `${tmp.slice(ctx.root.length + 1).split("\\").join("/")} already exists` : (e?.message ?? e));
  }
}

/** The files with uncommitted changes in the main folder, except those the watch itself writes (the evidence folder, STATE.md, the mirror) → { files } or { problem }. */
function uncommitted(ctx) {
  let out;
  try {
    out = git(ctx.root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  } catch (e) {
    return { problem: oneLine(String(e?.stderr || e?.message || e).split("\n")[0]) };
  }
  const parts = out.split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2);
    files.push(parts[i].slice(3));
    if (code[0] === "R" || code[0] === "C") i++; // a rename lists the old name next
  }
  return { files: files.filter((f) => !f.startsWith(`${EVIDENCE_DIR}/`) && f !== STATE_FILE && f !== MIRROR_FILE) };
}

/**
 * `task:watch <M>` (rules 2-5): runs the time gates' commands once and appends one dated result per gate to
 * `docs/plan/evidence/<M>.watch.json`; runs the after-release items that have not passed yet; prints the outcome question.
 * Never dispatches a workflow. Returns `{ exit, lines, errors, wrote }` — the caller prints them and rebuilds STATE.md.
 */
export async function watchMilestone(ctx, mid) {
  const lines = [];
  const errors = [];
  const say = (l) => lines.push(l);
  const config = ctx.config;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const text = textFor(config.people.docLanguage).timeGate;
  const done = (exit, wrote = false) => ({ exit, lines, errors, wrote });
  const refuse = (why) => {
    errors.push(`✗ ${why}`);
    return done(TIME_GATE.exit.refused);
  };
  const plan = loadPlan(ctx.root, config);
  if (plan.issues.length) return refuse(text.planProblems(plan.issues));
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) return refuse(text.noMilestone(mid));
  const gates = m.gates.filter((g) => g.after && g.id !== TIME_GATE.postShipId && !g.outcome);
  const outcomeGates = m.gates.filter((g) => g.outcome);
  const items = postShipItems(plan, m);
  if (!gates.length && !outcomeGates.length && !items.length && !m.gates.some((g) => g.id === TIME_GATE.postShipId)) return refuse(text.nothingToWatch(mid));
  const log = readTextOrNull(ctx.root, RELEASE_LOG);
  const { release, problem } = releaseOf(ctx, log === null ? [] : releasesOf(log, mid));
  if (!release) return refuse(problem ? text.releaseUnreadable(mid, problem) : text.notReleased(mid, RELEASE_LOG));
  const running = lockedWhy(ctx.root);
  if (running) return refuse(text.locked(c("task:watch", mid), running));
  const link = linkIn(ctx.root, watchPath(mid)); // the plan check names a link at the file itself; a linked folder above it is caught here
  if (link) return refuse(text.linked(link));
  const dirty = uncommitted(ctx); // the commands run in the main folder: unfinished work must not fail a day
  if (dirty.problem) return refuse(text.statusUnreadable(dirty.problem));
  if (dirty.files.length) return refuse(text.dirty(c("task:watch", mid), dirty.files));

  const watch = plan.watch.get(mid) ?? { milestone: mid, gates: {}, postShip: [] }; // a watch file that cannot be read is a plan issue: the check above has refused already
  const tz = config.people.timeZone;
  const nowMs = (ctx.now?.() ?? new Date()).getTime();
  const nowIso = new Date(nowMs).toISOString();
  let today;
  let releaseDay;
  try {
    today = dayOf(nowMs, tz);
    releaseDay = dayOf(parseInstant(release.at), tz);
  } catch (e) {
    if (e instanceof TimeGateError) return refuse(e.message);
    throw e;
  }
  watch.release = release;
  say(text.header(mid, release.tag, releaseDay, today, tz));
  let failed = false;
  const results = { ...watch.gates };

  for (const g of gates) {
    if (dayNumber(today) <= dayNumber(releaseDay)) {
      say(text.releaseDay(g.id, releaseDay));
      continue;
    }
    const commands = [];
    for (const cmd of g.run) {
      say(`▶ ${cmd}`);
      const r = await ctx.run(cmd);
      commands.push({ cmd, exit: r.exit });
    }
    let schedule = null;
    let ok = commands.every((x) => x.exit === 0);
    let note;
    if (g.expect) {
      const s = scheduleCheck(ctx, plan, g.expect, nowMs, parseInstant(release.at));
      schedule = s.schedule ?? null;
      if (s.ok === null) {
        ok = null;
        note = s.line;
        errors.push(`✗ ${g.id}: ${s.line}`);
        failed = true;
      } else {
        say(`${s.ok ? "✓" : "✗"} ${g.id}: ${s.line}`);
        if (s.dispatch) say(`  ${s.dispatch}`);
        if (!s.ok) ok = false;
      }
    }
    if (ok === false) failed = true;
    const entry = { at: nowIso, pass: ok, commands, ...(schedule ? { schedule } : {}), ...(note ? { note: note.slice(0, TIME_GATE.noteMax) } : {}) };
    results[g.id] = [...withoutDay(results[g.id] ?? [], today, tz), entry].sort((a, b) => parseInstant(a.at) - parseInstant(b.at));
    watch.gates = results;
    const state = timeGateState({ ...plan, watch: new Map([[mid, watch]]) }, m, g);
    say(ok === null ? text.dayNotCounted(g.id, today) : text.dayResult(g.id, today, ok, state.count, state.need, state.passed, state.best));
  }
  watch.gates = results;

  const latest = latestPostShip(watch);
  for (const it of items) {
    const was = latest.get(POST_SHIP_KEY(it.card, it.cmd));
    if (was?.pass === true) {
      say(text.postShipKept(it.card, it.cmd));
      continue;
    }
    say(`▶ ${it.cmd} (${text.postShipOwner(it.card, it.who)})`);
    const r = await ctx.run(it.cmd);
    const entry = { card: it.card, cmd: it.cmd, who: it.who, at: nowIso, pass: r.exit === 0, exit: r.exit };
    watch.postShip = [...watch.postShip.filter((x) => !(x.card === it.card && x.cmd === it.cmd && dayOf(parseInstant(x.at), tz) === today)), entry];
    say(text.postShipResult(it.card, it.cmd, entry.pass, r.exit));
    if (!entry.pass) failed = true;
  }

  for (const g of outcomeGates) {
    const state = timeGateState(plan, m, g);
    let signal = null;
    try {
      signal = m.brief && existsSync(join(ctx.root, m.brief)) ? briefOutcome(readFileSync(join(ctx.root, m.brief), "utf8")) : null;
    } catch {
      signal = null;
    }
    say(signal ? text.outcomeSignal(g.id, signal) : text.outcomeNoSignal(g.id, m.brief ?? "-"));
    say(state.passed ? text.outcomeAnswered(g.id, state.pick) : text.outcomeAsk(g.id, c("task:approve", `${mid} --outcome ${APPROVAL_KINDS.outcome.picks.join("|")} --said "<owner words>"`)));
  }

  const wrote = writeWatch(ctx, mid, { milestone: mid, release: watch.release, gates: watch.gates, postShip: watch.postShip });
  if (wrote) return refuse(text.writeFailed(watchPath(mid), wrote));
  say(text.wrote(watchPath(mid)));
  return done(failed ? TIME_GATE.exit.refused : TIME_GATE.exit.ok, true);
}
