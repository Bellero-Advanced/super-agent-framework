import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SIZES, roleTable, scriptCommand } from "./config.mjs";
import { approvalsDir, parseApprovals } from "./approvals.mjs";
import { decisionDeclarationError, discoveryErrorLine, discoveryHold } from "./discovery.mjs";
import { ADDED_REASONS, budgetOf } from "./budget.mjs";
import { LOG_FILES, parseLog } from "./auditlog.mjs";
import { BACKLOG_FILE, countByStatus as backlogCounts, parseBacklog } from "./backlog.mjs";
import { IDEAS_FILE, countByStatus as ideaCounts, parseIdeas } from "./ideas.mjs";
import { ORDERS_FILE, activeOrders, liveOrderProblems, parseOrders } from "./orders.mjs";
import { FRICTION_FILE, countByStatus, parseFriction, selfFixIssues } from "./friction.mjs";
import { submodulePaths } from "./git.mjs";
import { globToRegExp, matchesAny } from "./glob.mjs";
import { imageUsage, readImageLedger } from "./images.mjs";
import { KEEP_LIMITS } from "./run.mjs";
import { codeSpans, findSection, frontmatter, scanLines, sections } from "./markdown.mjs";
import { TASTE_LIMITS, cardHeld, parseReviews } from "./reviews.mjs";
import { stripComment } from "./yaml.mjs";
import { parseYaml } from "./yaml.mjs";
import { FULL_SUITE_GATE } from "./testmode.mjs";
import { textFor } from "./text.mjs";
import { TIME_GATE, linkIn, parseAfterMark, parseTimeGateFields, parseWatch, postShipItems, releasesOf, timeGateState, watchPath, afterReleaseOf } from "./timegates.mjs";

/**
 * Card-based plan — reads docs/plan/ and computes status from evidence only.
 *
 *   milestones/M1.md        goal · scope · exit gates · ordered card list · status (several may be active at once) ·
 *                           side_cards: cards that may run as a side lane while the milestone is still planned
 *   tasks/M1/T-M1-01.md     one card per file (frontmatter + a criteria section whose items are commands)
 *   evidence/T-M1-01.json   evidence — written by task:start / task:verify only
 *   STATE.md · .saf/plan.md generated from the three above (never edited by hand)
 *
 * This module never runs commands and never writes git.
 */

export const PLAN_DIR = "docs/plan";
export const MILESTONE_DIR = `${PLAN_DIR}/milestones`;
export const TASK_DIR = `${PLAN_DIR}/tasks`;
export const EVIDENCE_DIR = `${PLAN_DIR}/evidence`;
const RELEASE_LOG_FILE = `${PLAN_DIR}/releases.md`; // the release log task:release writes (same file as RELEASE_LOG in release.mjs, which imports this module)
export const STATE_FILE = `${PLAN_DIR}/STATE.md`;
export const MIRROR_FILE = ".saf/plan.md";
export const SPEC_DIR = "docs/specs/";
/** Spec verify-evidence rule 1: the plan and decision files. A change to one that is not the card's is not counted against it (data, not logic). */
export const PLAN_PATHS = [`${MILESTONE_DIR}/**`, `${TASK_DIR}/**`, "docs/specs/**", "docs/DECISIONS.md", "docs/INDEX.md", `${PLAN_DIR}/notes/**`, `${PLAN_DIR}/feedback/**`];
const PLAN_PATH_RES = PLAN_PATHS.map((g) => globToRegExp(g));
export const isPlanPath = (f) => PLAN_PATH_RES.some((re) => re.test(f));
/** docs/specs/pause-resume.md rule 2: the one resume note `task:pause` writes (inside `docs/plan/notes/`, a plan path). */
export const RESUME_FILE = `${PLAN_DIR}/notes/resume.md`;
export const ROOT_REPO = ".";

export const CARD_ID = /^T-(M\d+)-\d{2,3}$/;
export const MILESTONE_ID = /^M\d+$/;
const MILESTONE_STATUS = ["planned", "active", "paused", "done"];

export const CRITERIA_HEADINGS = ["Done when", "Pass criteria", "Criteria", "เกณฑ์ผ่าน"];
/** Rule 19 of docs/specs/card-sizes.md: the section of numbered steps, and how few an L card may list (data, not logic). */
export const STEPS_HEADINGS = ["Steps", "ขั้นตอน"];
export const L_MIN_STEPS = 2;
/** Rules 6-7 of docs/specs/review-stop.md: the options section of a taste card. */
export const OPTIONS_HEADINGS = ["Options", "ตัวเลือก"];
export const MILESTONE_HEADINGS = { goal: ["Goal", "เป้าหมาย"], scope: ["Scope", "ขอบเขต"], risks: ["Risks", "ความเสี่ยง"] };
/** Rules 1-2 of docs/specs/sdlc-artifacts.md: the brief of a milestone lives in this folder; its headings, written in each document language (data, not logic). */
export const BRIEF_DIR = `${PLAN_DIR}/briefs`;
export const briefPathAllowed = (file) => file.startsWith(`${BRIEF_DIR}/`) && !/[\\:\x00-\x1f]/.test(file) && file.split("/").every((part) => part && part !== "." && part !== "..");
export const BRIEF_HEADINGS = {
  who: { en: "Who it is for", th: "ใครคือผู้ใช้" },
  job: { en: "Job story", th: "งานของผู้ใช้" },
  outcome: { en: "Outcome signal", th: "สัญญาณผลลัพธ์" },
  risks: { en: "The four risks", th: "ความเสี่ยงสี่ด้าน" },
  out: { en: "Out of scope", th: "นอกขอบเขต" },
};
/** Rules 5-7: the card kinds (the first is the default), the only paths a discovery card may touch, and the section whose first line the report keeps. */
export const CARD_KINDS = ["build", "discovery"];
export const DISCOVERY_PATHS = ["docs/**"];
/** Spec self-driving rule 2: the only paths a watch card (one that only watches over time) may touch. */
export const WATCH_PATHS = ["docs/**"];
export const OUTCOME_HEADINGS = ["Outcome", "ผลลัพธ์"];
/** Rules 9-10: the section of questions the owner must answer before the card starts (each document language), and the rules that keep a card waiting for the owner. */
export const OWNER_QUESTION_HEADINGS = ["Owner questions", "คำถามถึงเจ้าของงาน"];
export const OWNER_WAIT_RULES = ["ready-pick", "ready-question"];
/** Rule 12: the values of `dev_server:` — whether the card's agent starts the project's dev server. */
export const DEV_SERVER = ["required", "allowed", "none"];
/** Spec model-pairing rule 1: the values of a card's `risk:` (the first is the default). */
export const RISK_LEVELS = ["normal", "high"];
/** Rule 8: the word that opens the trigger of a risk, in each document language. */
export const RISK_TRIGGER = { en: "Trigger", th: "สัญญาณเตือน" };

export const alwaysAllowed = (config) => [`${EVIDENCE_DIR}/**`, STATE_FILE, MIRROR_FILE, ".saf/memory/**", FRICTION_FILE, `${FRICTION_FILE}.lock`, BACKLOG_FILE, `${BACKLOG_FILE}.lock`, ORDERS_FILE, `${ORDERS_FILE}.lock`, IDEAS_FILE, `${IDEAS_FILE}.lock`, LOG_FILES.live, `${LOG_FILES.live}.lock`, LOG_FILES.decision, `${LOG_FILES.decision}.lock`, `${PLAN_DIR}/retros/**`, ...(config?.workflow?.alwaysAllowed ?? [])];

/** Audit-logs rule 9: the always-allowed files that only grow — the friction log, the review backlog, the orders, the ideas and both logs. */
export const APPEND_ONLY_FILES = [FRICTION_FILE, BACKLOG_FILE, ORDERS_FILE, IDEAS_FILE, LOG_FILES.live, LOG_FILES.decision];

/**
 * Audit-logs rule 9: the append-only files whose earlier content is not still the start of the content now, ending at a line end.
 * `thenOf(file)` / `nowOf(file)` give the text at the start of the card / now, or null when the file is not there (a file that was not there then is fine).
 * Line ends are compared as `\n`, so a checkout that turned them into CRLF is not a rewrite.
 */
export function appendOnlyBroken(thenOf, nowOf, files = APPEND_ONLY_FILES) {
  const lf = (t) => String(t).replace(/\r\n/g, "\n");
  return files.filter((f) => {
    const then = thenOf(f);
    if (then === null || then === undefined || then === "") return false;
    const now = nowOf(f);
    if (now === null || now === undefined) return true;
    const [a, b] = [lf(then), lf(now)];
    // the old text is the start of the new one, and it ends a line: otherwise its last line could have been extended
    return !(b === a || (b.startsWith(a) && (a.endsWith("\n") || b[a.length] === "\n")));
  });
}

const asRecord = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" ? v.trim() : "");
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : []);

/**
 * Criteria items: a backticked command at the start of the item, or the whole item (`#` comment removed).
 * `after` is the time-gates rule 5 mark read after a backticked command (`{ who }`, `who` empty when the name is missing), else `null`.
 */
export function criteriaItems(lines) {
  const out = [];
  for (const l of lines) {
    if (l.inFence) continue;
    const item = l.text.match(/^\s*[-*]\s+(.+)$/)?.[1]?.trim();
    if (!item) continue;
    const first = codeSpans(item)[0];
    const cmd = first && first.start === 0 ? first.content.trim() : stripComment(item).trim();
    if (cmd) out.push({ cmd, after: first && first.start === 0 ? parseAfterMark(item.slice(first.end)) : null });
  }
  return out;
}

/** The commands of the criteria items (see `criteriaItems`). */
export const criteriaCommands = (lines) => criteriaItems(lines).map((x) => x.cmd);

/** Options: the list items (`- text`, `* text`, `1. text`) of the options section, outside code fences, top level only. */
export function cardOptions(sectionLines) {
  let indent = null;
  let n = 0;
  for (const l of sectionLines ?? []) {
    if (l.inFence) continue;
    const m = l.text.match(/^( *)(?:[-*]|\d+[.)])\s+\S/);
    if (!m || m[1].length > 3) continue;
    indent ??= m[1].length;
    if (m[1].length === indent) n++;
  }
  return n;
}

/** Open owner questions: the unchecked items (`- [ ] text`) of the section, outside code fences. */
export function openQuestions(sectionLines) {
  return (sectionLines ?? []).filter((l) => !l.inFence && /^\s*[-*]\s+\[ \](?:\s|$)/.test(l.text)).length;
}

/** Steps: the numbered items (`1. text`) of the steps section, outside code fences, in order · no section → []. */
export function cardSteps(sectionLines) {
  const out = [];
  let indent = null;
  for (const l of sectionLines ?? []) {
    if (l.inFence) continue;
    const m = l.text.match(/^( *)\d+[.)]\s+(.+?)\s*$/);
    if (!m) continue;
    // top level = the indent of the first numbered item, at most 3 spaces (4 or more is code); a nested list is indented deeper
    if (m[1].length > 3) continue;
    indent ??= m[1].length;
    if (m[1].length === indent) out.push(m[2]);
  }
  return out;
}

function readFrontmatter(src, file) {
  const fm = frontmatter(src);
  if (!fm) return { error: `${file}: no frontmatter` };
  try {
    return { data: asRecord(parseYaml(fm.yaml)) };
  } catch (e) {
    return { error: `${file}: frontmatter is not readable YAML (${e.message})` };
  }
}

export function parseCard(src, file, roles, lang = "en") {
  const r = readFrontmatter(src, file);
  if (r.error) return { issues: [r.error] };
  const data = r.data;
  const issues = [];
  const id = str(data.id);
  const milestone = str(data.milestone);
  const title = str(data.title);
  const name = file.split("/").pop()?.replace(/\.md$/, "") ?? "";
  const folder = file.split("/").slice(-2, -1)[0] ?? "";
  if (!CARD_ID.test(id)) issues.push(`${file}: id "${id}" is not of the form T-M<n>-<nn>`);
  if (id !== name) issues.push(`${file}: file name must equal the id (${id})`);
  if (!MILESTONE_ID.test(milestone) || id.match(CARD_ID)?.[1] !== milestone || folder !== milestone) {
    issues.push(`${file}: milestone "${milestone}" must match the card id and the folder`);
  }
  if (!title) issues.push(`${file}: no title`);
  const size = str(data.size) || undefined;
  const role = str(data.role) || undefined;
  if (role && roles && !roles.includes(role)) issues.push(`${file}: role must be one of ${roles.join(", ")}`);
  const touch = strList(data.touch);
  if (!touch.length) issues.push(`${file}: needs at least one touch entry (files this card may change)`);
  const parts = sections(src);
  const crit = findSection(parts, CRITERIA_HEADINGS);
  const steps = cardSteps(findSection(parts, STEPS_HEADINGS));
  const items = crit ? criteriaItems(crit) : [];
  // time-gates rule 5: an item marked `— after release: <who>` does not run at verify; the card needs one command that does
  const criteria = items.filter((x) => !x.after).map((x) => x.cmd);
  const afterRelease = items.filter((x) => x.after?.who).map((x) => ({ cmd: x.cmd, who: x.after.who }));
  for (const x of items.filter((y) => y.after && (!y.after.who || y.after.who.length > TIME_GATE.whoMax))) issues.push(`${file}: the item \`${x.cmd.slice(0, 40)}\` has "after release:" ${x.after.who ? `with a name longer than ${TIME_GATE.whoMax} characters (TIME_GATE.whoMax)` : "without a name — write who proves it: — after release: <who>"}`);
  if (!criteria.length) issues.push(`${file}: the "## ${CRITERIA_HEADINGS[0]}" section needs at least one command${items.length ? " that runs at verify (an item marked after release does not count)" : ""}`);
  if (issues.length) return { issues };
  // rule 19: too few steps is a plan issue, but the card itself still reads (the rest of the plan stays checkable)
  const stepIssues = size === "L" && steps.length < L_MIN_STEPS ? [`${file}: an L card needs a "## ${STEPS_HEADINGS[0]}" section with at least ${L_MIN_STEPS} numbered steps`] : [];
  // spec owner-progress rule 2: `added` is one of ADDED_REASONS; another value is a plan issue and the card reads as planned
  const added = str(data.added);
  const addedOk = data.added === undefined ? true : Object.hasOwn(ADDED_REASONS, added); // a list, a map or an empty value is not a reason
  if (!addedOk) stepIssues.push(`${file}: added must be one of ${Object.keys(ADDED_REASONS).join(", ")}`);
  const taste = data.taste === undefined ? undefined : str(data.taste);
  if (taste !== undefined && !["true", "false"].includes(taste)) stepIssues.push(`${file}: taste must be true or false`);
  else if (taste === "true") {
    const n = cardOptions(findSection(parts, OPTIONS_HEADINGS));
    if (n < TASTE_LIMITS.min || n > TASTE_LIMITS.max) stepIssues.push(`${file}: a taste card needs "## ${OPTIONS_HEADINGS[0]}" with ${TASTE_LIMITS.min}–${TASTE_LIMITS.max} options shown side by side`);
  }
  // spec standing-orders rules 6-7: `live` is true or false; `orders` only on a live card (the orders themselves are checked in validatePlan)
  const live = data.live === undefined ? undefined : str(data.live);
  if (live !== undefined && !["true", "false"].includes(live)) stepIssues.push(`${file}: live must be true or false`);
  const orders = strList(data.orders);
  if (orders.length && live !== "true") stepIssues.push(`${file}: orders: names standing orders but the card is not live: true — only a card that acts on a live system names orders`);
  // spec self-driving rule 2: `watch` is true or false; a watch card touches only WATCH_PATHS
  const watch = data.watch === undefined ? undefined : str(data.watch);
  if (watch !== undefined && !["true", "false"].includes(watch)) stepIssues.push(`${file}: watch must be true or false`);
  else if (watch === "true") for (const t of touch.filter((x) => !matchesAny(x, WATCH_PATHS) && !WATCH_PATHS.some((w) => x === w.replace(/\/\*\*$/, "")))) stepIssues.push(`${file}: a watch card touches only ${WATCH_PATHS.join(", ")} — ${t} is outside`);
  // spec verify-evidence rule 7: `keep` is a short list of patterns that compile
  const keep = strList(data.keep);
  if (keep.length > KEEP_LIMITS.patterns) stepIssues.push(`${file}: keep: has ${keep.length} patterns — at most ${KEEP_LIMITS.patterns}`);
  for (const p of keep) {
    if (p.length > KEEP_LIMITS.patternChars) stepIssues.push(`${file}: keep: pattern "${p.slice(0, 20)}…" is longer than ${KEEP_LIMITS.patternChars} characters`);
    else {
      try {
        new RegExp(p);
      } catch (e) {
        stepIssues.push(`${file}: keep: pattern "${p}" is not a regular expression (${e.message})`);
      }
    }
  }
  // spec sdlc-artifacts rules 5-6: `kind` is one of CARD_KINDS; a discovery card touches only DISCOVERY_PATHS and names its `output` files
  const kind = data.kind === undefined ? "build" : str(data.kind);
  const output = strList(data.output);
  const decisionOutput = data.decision_output === undefined ? undefined : str(data.decision_output);
  const declarationError = decisionDeclarationError({ kind, output, touch, decisionOutput });
  if (declarationError) stepIssues.push(`${file}: ${discoveryErrorLine(declarationError, lang)}`);
  if (!CARD_KINDS.includes(kind)) stepIssues.push(`${file}: kind must be one of ${CARD_KINDS.join(", ")}`);
  else if (kind === "discovery") {
    for (const t of touch.filter((x) => !matchesAny(x, DISCOVERY_PATHS))) stepIssues.push(`${file}: a discovery card touches only ${DISCOVERY_PATHS.join(", ")} — ${t} is outside`);
    if (!output.length) stepIssues.push(`${file}: a discovery card needs output: — the files it writes`);
  }
  // spec sdlc-artifacts rule 12: `dev_server` is one of DEV_SERVER
  const devServer = data.dev_server === undefined ? undefined : str(data.dev_server);
  if (devServer !== undefined && !DEV_SERVER.includes(devServer)) stepIssues.push(`${file}: dev_server must be one of ${DEV_SERVER.join(", ")}, not "${devServer}"`);
  // spec model-pairing rule 1: `risk` is one of RISK_LEVELS
  const risk = data.risk === undefined ? RISK_LEVELS[0] : str(data.risk);
  if (!RISK_LEVELS.includes(risk)) stepIssues.push(`${file}: risk must be one of ${RISK_LEVELS.join(", ")} (RISK_LEVELS), not "${risk}"`);
  return {
    card: {
      id,
      risk: RISK_LEVELS.includes(risk) ? risk : RISK_LEVELS[0],
      devServer: DEV_SERVER.includes(devServer) ? devServer : undefined,
      openQuestions: openQuestions(findSection(parts, OWNER_QUESTION_HEADINGS)),
      kind: CARD_KINDS.includes(kind) ? kind : "build",
      output,
      ...(decisionOutput === undefined ? {} : { decisionOutput, outcome: cardOutcome(src) }),
      keep,
      taste: taste === "true",
      live: live === "true",
      watch: watch === "true",
      orders,
      milestone,
      title,
      file,
      spec: strList(data.spec),
      depends: strList(data.depends),
      size,
      role,
      repo: str(data.repo) || ROOT_REPO,
      touch,
      dontTouch: strList(data.dont_touch),
      scenarios: strList(data.scenarios),
      selfFix: str(data.self_fix) || undefined,
      added: added && addedOk ? added : undefined,
      criteria,
      afterRelease,
      steps,
    },
    issues: stepIssues,
  };
}

export function parseMilestone(src, file) {
  const r = readFrontmatter(src, file);
  if (r.error) return { issues: [r.error] };
  const data = r.data;
  const issues = [];
  const id = str(data.id);
  if (!MILESTONE_ID.test(id) || file.split("/").pop() !== `${id}.md`) issues.push(`${file}: id "${id}" must be M<n> and equal the file name`);
  const status = str(data.status);
  if (!MILESTONE_STATUS.includes(status)) issues.push(`${file}: status must be ${MILESTONE_STATUS.join("/")}`);
  const legacy = {};
  for (const [cid, v] of Object.entries(asRecord(data.done_before_cards))) {
    const rec = asRecord(v);
    const commits = strList(rec.commits);
    if (!CARD_ID.test(cid) || !commits.length || !str(rec.title)) {
      issues.push(`${file}: done_before_cards.${cid} needs commits and title`);
      continue;
    }
    legacy[cid] = { commits, title: str(rec.title) };
  }
  const gates = [];
  for (const g of Array.isArray(data.gates) ? data.gates : []) {
    const rec = asRecord(g);
    if (!str(rec.id) || !str(rec.text)) issues.push(`${file}: every gate needs id and text`);
    else if (str(rec.id) === FULL_SUITE_GATE.id) issues.push(`${file}: gate id "${FULL_SUITE_GATE.id}" is reserved for the extra exit gate (test mode) — rename it`);
    else {
      const gate = { id: str(rec.id), text: str(rec.text), run: strList(rec.run), ...(rec.slice === undefined ? {} : { slice: rec.slice }) };
      const timed = parseTimeGateFields(rec, file, gate); // time-gates rules 1-4: after · days · expect · outcome
      issues.push(...timed.issues);
      gates.push({ ...gate, ...timed.fields });
    }
  }
  // spec owner-progress rule 9: a slice gate has a positive whole `slice` not above the card count (a draft with no cards yet is not checked), no `run`, and is the only one of its milestone
  const cardCount = strList(data.cards).length;
  const sliced = gates.filter((g) => g.slice !== undefined);
  for (const g of sliced) {
    const raw = typeof g.slice === "number" ? String(g.slice) : str(g.slice);
    const k = /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
    if (k === null) issues.push(`${file}: gate "${g.id}" slice must be a positive whole number`);
    else if (cardCount && k > cardCount) issues.push(`${file}: gate "${g.id}" slice is ${k} but the milestone has ${cardCount} cards`);
    if (g.run.length) issues.push(`${file}: gate "${g.id}" has slice and run — a slice gate is the owner's look, it has no run`);
    g.slice = k ?? 0;
  }
  if (sliced.length > 1) issues.push(`${file}: only one gate may have slice, ${sliced.length} do: ${sliced.map((g) => g.id).join(", ")}`);
  const body = new Map();
  for (const [k, lines] of sections(src)) body.set(k, lines.map((l) => l.text).join("\n").trim());
  if (issues.length) return { issues };
  // spec owner-progress rule 1: `budget` is a positive whole number; anything else is a plan issue and the milestone reads without one
  const rawBudget = data.budget === undefined ? "" : str(data.budget);
  const budget = /^[1-9]\d*$/.test(rawBudget) ? Number(rawBudget) : undefined;
  if (data.budget !== undefined && budget === undefined) issues.push(`${file}: budget must be a positive whole number`);
  const brief = str(data.brief);
  return { milestone: { id, title: str(data.title), status, file, cards: strList(data.cards), sideCards: strList(data.side_cards), legacy, gates, sections: body, ...(brief ? { brief } : {}), ...(budget === undefined ? {} : { budget }) }, issues };
}

/** The plan as files on disk: `has(rel)` → does the path exist (links followed), `list(rel)` → [{ name, isDirectory }] (empty when the folder is missing; links are left out), `read(rel)` → text. */
export const diskIo = (root) => ({
  has: (rel) => existsSync(join(root, rel)),
  isRegularFile: (rel) => !linkIn(root, rel) && lstatSync(join(root, rel), { throwIfNoEntry: false })?.isFile() === true,
  read: (rel) => readFileSync(join(root, rel), "utf8"),
  links: (rel) => (existsSync(join(root, rel)) ? readdirSync(join(root, rel), { withFileTypes: true }).filter((e) => e.isSymbolicLink()).map((e) => e.name) : []), // the names `list` leaves out
  list: (rel) => (existsSync(join(root, rel)) ? readdirSync(join(root, rel), { withFileTypes: true }).filter((e) => e.isDirectory() || e.isFile()).map((e) => ({ name: e.name, isDirectory: e.isDirectory() })) : []),
});

function listFiles(io, dir, ext, recursive) {
  const out = [];
  for (const e of io.list(dir)) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory && recursive) out.push(...listFiles(io, rel, ext, recursive));
    else if (!e.isDirectory && e.name.endsWith(ext) && !e.name.startsWith("_")) out.push(rel);
  }
  return out.sort();
}

/** `io` (optional) is a read overlay `{ has(rel), read(rel), list(rel) }` — setup uses it to read the plan as it will be after the apply, without writing it. */
export function loadPlan(root, config, io = diskIo(root)) {
  const issues = [];
  const read = (rel) => io.read(rel);
  const roles = roleTable(config).map((r) => r.name);
  const milestones = [];
  for (const f of listFiles(io, MILESTONE_DIR, ".md", false)) {
    const r = parseMilestone(read(f), f);
    issues.push(...r.issues);
    if (r.milestone) milestones.push(r.milestone);
  }
  milestones.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const cards = new Map();
  for (const f of listFiles(io, TASK_DIR, ".md", true)) {
    const r = parseCard(read(f), f, roles, config.people.docLanguage);
    issues.push(...r.issues);
    if (r.card) cards.set(r.card.id, r.card);
  }
  const evidence = new Map();
  const evidenceRaw = new Map(); // what the file holds, as read: the map above holds a copy without a wrong-shaped `started` or `verified` (B-140)
  const gateEvidence = new Map();
  const watch = new Map();
  // time-gates rule 2: a link where a watch file should be is never skipped (it would reset the history of the days): it is a plan issue naming the file
  for (const name of io.links?.(EVIDENCE_DIR) ?? []) if (name.endsWith(TIME_GATE.watchSuffix)) issues.push(`${EVIDENCE_DIR}/${name}: is a link — a watch file must be a regular file, remove the link`);
  for (const f of listFiles(io, EVIDENCE_DIR, ".json", false)) {
    if (f.endsWith(TIME_GATE.watchSuffix)) {
      // time-gates rule 2: `<M>.watch.json` is the watch results of a milestone, not card or gate evidence (the file is real: `list` leaves links out, the lines above name them)
      const mid = f.slice(EVIDENCE_DIR.length + 1, -TIME_GATE.watchSuffix.length);
      const got = parseWatch(read(f), mid);
      if (got.ok) watch.set(mid, got.watch);
      else issues.push(`${got.file}: ${got.why}`);
      continue;
    }
    let data;
    try {
      data = JSON.parse(read(f));
    } catch {
      issues.push(`${f}: JSON is not readable`);
      continue;
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      issues.push(`${f}: not an evidence object`);
      continue;
    }
    if (data.kind === "milestone") {
      gateEvidence.set(data.id, data);
      if (!Array.isArray(data.verified?.gates)) issues.push(`${f}: gates is not a list — read as no gate results`);
      continue;
    }
    // minimal evidence ({ id, status }) stays loaded; readers tolerate a missing started/verified. Only a wrong-shaped `started` or `verified` (or a non-text `at`) is a problem
    const copy = { ...data };
    const v = data.verified;
    if ("verified" in data && (v === null || typeof v !== "object" || (v.at !== undefined && typeof v.at !== "string"))) {
      issues.push(`${f}: verified has no time — read as not verified`);
      delete copy.verified;
    }
    const s = data.started;
    if ("started" in data && (s === null || typeof s !== "object" || Array.isArray(s) || (s.at !== undefined && typeof s.at !== "string"))) {
      issues.push(`${f}: started has no time — its time is shown as -`);
      delete copy.started;
    }
    evidence.set(data.id, copy);
    evidenceRaw.set(data.id, data);
  }
  const approvals = { targets: new Map() };
  for (const e of io.list(approvalsDir())) {
    if (e.isDirectory || !e.name.endsWith(".json") || e.name.startsWith("_")) continue;
    const target = e.name.slice(0, -".json".length);
    const got = parseApprovals(read(`${approvalsDir()}/${e.name}`), target);
    if (!got.ok) issues.push(`${got.file}: ${got.why}`);
    else approvals.targets.set(target, got.records);
  }
  const reviews = new Map();
  const unreadableReviews = new Map();
  for (const e of io.list(`${EVIDENCE_DIR}/reviews`)) {
    if (e.isDirectory || !e.name.endsWith(".json") || e.name.startsWith("_")) continue;
    const id = e.name.slice(0, -".json".length);
    const got = parseReviews(read(`${EVIDENCE_DIR}/reviews/${e.name}`), id);
    if (got.ok) reviews.set(id, got.rounds);
    else unreadableReviews.set(id, `${got.file}: ${got.why}`); // not a plan issue (task:review reports it); verify and merge refuse the card
  }
  const friction = io.has(FRICTION_FILE) ? parseFriction(read(FRICTION_FILE)) : { entries: [], issues: [], hasMarker: false };
  const backlog = io.has(BACKLOG_FILE) ? parseBacklog(read(BACKLOG_FILE)) : { rows: [], issues: [], hasMarker: false };
  const ideas = io.has(IDEAS_FILE) ? parseIdeas(read(IDEAS_FILE)) : { ideas: [], issues: [], hasMarker: false };
  const liveLog = io.has(LOG_FILES.live) ? parseLog("live", read(LOG_FILES.live)) : { rows: [], issues: [], hasMarker: false };
  const decisionLog = io.has(LOG_FILES.decision) ? parseLog("decision", read(LOG_FILES.decision)) : { rows: [], issues: [], hasMarker: false };
  const orders = io.has(ORDERS_FILE) ? parseOrders(read(ORDERS_FILE)) : { orders: [], issues: [], hasMarker: false };
  // spec parallel-sessions rule 5: a card file that no milestone lists yet and that has no evidence (task:new wrote it, the designer has not added its line to `cards:`) is not a plan error — it is left out of `cards` and kept in `unlisted`
  const listedIds = new Set(milestones.flatMap((m) => m.cards));
  const unlisted = new Map();
  for (const [id, c] of cards) {
    if (listedIds.has(id) || evidence.has(id)) continue;
    unlisted.set(id, c);
    cards.delete(id);
  }
  const releases = io.has(RELEASE_LOG_FILE) ? milestones.flatMap((m) => releasesOf(read(RELEASE_LOG_FILE), m.id)) : [];
  const images = readImageLedger(root, config.workflow.images, config.people.docLanguage);
  const plan = { root, config, images, milestones, cards, unlisted, evidence, evidenceRaw, gateEvidence, watch, releases, approvals, reviews, unreadableReviews, friction, backlog, orders, ideas, liveLog, decisionLog, submodules: submodulePaths(root), issues };
  for (const m of milestones) for (const g of m.gates) if (g.after) g.state = timeGateState(plan, m, g); // time-gates rules 2-6: what the files say about each time gate
  issues.push(...validatePlan(plan), ...briefIssues(plan, io), ...friction.issues, ...backlog.issues, ...orders.issues, ...ideas.issues, ...liveLog.issues, ...decisionLog.issues, ...promotedIssues(plan, io));
  return plan;
}

const headingNames = (key) => Object.values(BRIEF_HEADINGS[key]);

/** The first non-empty line of a section of `src` (a list mark is dropped), or null. */
function firstLineOf(src, names) {
  const body = findSection(sections(src), names) ?? [];
  const line = body.filter((l) => !l.inFence).map((l) => l.text.trim()).find(Boolean);
  return line ? line.replace(/^(?:[-*]|\d+[.)])\s+/, "") : null;
}

/** Product-evidence rule 1: keep the first outcome paragraph, including wrapped lines. */
export function briefOutcome(src) {
  const lines = [];
  const listMark = /^(?:[-*+]|\d+[.)])\s+/;
  for (const { text, inFence } of findSection(sections(src), headingNames("outcome")) ?? []) {
    const line = text.trim();
    if (!inFence && /^#{1,6}(?:\s|$)/.test(line)) break;
    if (lines.length && (inFence || !line || listMark.test(line))) break;
    if (!inFence && line) lines.push(line.replace(listMark, ""));
  }
  return lines.length ? lines.join(" ") : null;
}

/** Rule 7: the first line of the `## Outcome` section of a discovery card text, or null. */
export const cardOutcome = (src) => firstLineOf(src, OUTCOME_HEADINGS);

/** Idea-bank rule 4: an idea promoted into a milestone has its line in that milestone's brief — one issue (with the line number of the closing line) per promoted idea whose brief cannot show it. */
function promotedIssues(plan, io) {
  const issues = [];
  for (const x of plan.ideas.ideas.filter((i) => i.status === "promoted")) {
    const m = plan.milestones.find((y) => y.id === x.milestone);
    const where = `${IDEAS_FILE}:${x.closeLine}: ${x.id} is promoted to ${x.milestone}`;
    if (!m) issues.push(`${where}, which is not a milestone of the plan`);
    else if (!m.brief || !briefPathAllowed(m.brief) || !io.has(m.brief)) issues.push(`${where}, which has no brief file to hold its line`);
    else {
      let text = "";
      try {
        text = readBrief(io, m.brief);
      } catch {
        issues.push(`${where}, whose brief cannot be read`);
        continue;
      }
      if (!new RegExp(`^\\s*[-*] ${x.id}\\b`, "m").test(text)) issues.push(`${where}, but ${m.brief} has no line for ${x.id}`);
    }
  }
  return issues;
}

function readBrief(io, file) {
  if (io.isRegularFile && !io.isRegularFile(file)) throw new Error("brief must be a regular file");
  return io.read(file);
}

/** Rule 2: one issue per milestone whose `brief:` is outside the brief folder, missing, or lacks a heading of BRIEF_HEADINGS. */
function briefIssues(plan, io) {
  const issues = [];
  for (const m of plan.milestones.filter((x) => x.brief)) {
    const where = `${m.file}: brief ${m.brief}`;
    if (!briefPathAllowed(m.brief)) issues.push(`${where} is not under ${BRIEF_DIR}/`);
    else if (!io.has(m.brief)) issues.push(`${where} does not exist`);
    else {
      let parts;
      try {
        parts = sections(readBrief(io, m.brief));
      } catch {
        issues.push(`${where} cannot be read`);
        continue;
      }
      for (const [key, names] of Object.keys(BRIEF_HEADINGS).map((k) => [k, headingNames(k)])) {
        if (!findSection(parts, names)) issues.push(`${where} has no "## ${BRIEF_HEADINGS[key].en}" section`);
      }
    }
  }
  return issues;
}

/** Rule 8: the top-level items of a milestone's `## Risks` section, each as one line of text (continuation lines joined). */
export function riskItems(m) {
  const key = [...m.sections.keys()].find((k) => MILESTONE_HEADINGS.risks.some((p) => k.replace(/^\d+[.)]\s*/, "").toLowerCase().startsWith(p.toLowerCase())));
  const items = [];
  for (const line of (key === undefined ? "" : m.sections.get(key)).split("\n")) {
    if (/^ {0,3}(?:[-*]|\d+[.)])\s+\S/.test(line)) items.push(line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ""));
    else if (items.length && line.trim()) items[items.length - 1] += ` ${line.trim()}`;
  }
  return items;
}

/** Rule 8: does a risk item name a trigger (`Trigger:` in any document language, bold marks allowed)? */
export const hasRiskTrigger = (item) => new RegExp(`(?:${Object.values(RISK_TRIGGER).join("|")})\\**\\s*[:：]`, "i").test(item);

const inside = (pattern, dir) => pattern === dir || pattern.startsWith(`${dir}/`);

/** Submodule cards: `repo: <path>` must be a real submodule, touch inside it, and no other submodule. Root cards may not touch submodules. */
export function repoIssues(c, submodules) {
  if (c.repo === ROOT_REPO) {
    const bad = c.touch.filter((t) => submodules.some((s) => inside(t, s)));
    return bad.length ? [`${c.file}: a root card cannot touch a submodule (${bad.join(", ")}) — set repo: <submodule> or split the card`] : [];
  }
  if (!submodules.includes(c.repo)) return [`${c.file}: repo "${c.repo}" is not "." or a submodule (${submodules.join(", ") || "none"})`];
  const issues = [];
  if (!c.touch.some((t) => inside(t, c.repo))) issues.push(`${c.file}: repo: ${c.repo} but no touch entry inside ${c.repo}/`);
  const other = c.touch.filter((t) => submodules.some((s) => s !== c.repo && inside(t, s)));
  if (other.length) issues.push(`${c.file}: one card touches one submodule — ${other.join(", ")} belong to another submodule`);
  return issues;
}

/** Rule 10 of docs/specs/card-sizes.md: M or L; S or no size only in a started milestone or on a card with evidence (counted as M). */
function sizeIssues(plan, c) {
  if (SIZES.includes(c.size)) return [];
  const m = plan.milestones.find((x) => x.id === c.milestone);
  if ((c.size === "S" || !c.size) && (["active", "paused", "done"].includes(m?.status) || plan.evidence.has(c.id))) return [];
  if (c.size === "S") return [`${c.file}: size S is retired — use M or L (docs/specs/card-sizes.md)`];
  return [`${c.file}: ${c.size ? "size must be M or L (bigger than L → split the card)" : "needs size M or L"}`];
}

/** Spec owner-progress rule 3: in a milestone with `budget`, cards without `added` may not exceed it, and a self-fix card says `added: self-fix`. */
function budgetIssues(plan) {
  const issues = [];
  for (const m of plan.milestones.filter((x) => x.budget !== undefined)) {
    const b = budgetOf(plan, m.id, plan.approvals);
    if (b.planned > m.budget) issues.push(`${m.file}: ${b.planned} cards have no "added:" but the budget is ${m.budget} — give each card added after Go its reason, or ask the owner to raise the budget`);
    for (const id of m.cards) {
      const c = plan.cards.get(id);
      if (c?.selfFix && c.added !== "self-fix") issues.push(`${c.file}: self_fix card in ${m.id}, which has a budget — add "added: self-fix"`);
    }
  }
  return issues;
}

/** The numbers of rule 6 for a milestone: `budget <n> · planned <p> · added <a> (<reason> <count>, …)`, or `no budget`. */
export function budgetLine(plan, mid) {
  const t = T(plan);
  const b = budgetOf(plan, mid);
  return b.budget === null ? t.budgetNone : t.budgetLine(b.budget, b.planned, b.added, b.byReason.map((x) => `${x.reason} ${x.count}`).join(", "));
}

/** Rule 5: the owner-ask text while it is due for the milestone, else null. */
export function budgetAsk(plan, mid) {
  const b = budgetOf(plan, mid);
  if (!b?.due) return null;
  return T(plan).budgetAsk(mid, b.planned, b.added, b.byReason.map((x) => `${x.reason} ${x.count}`).join(", "), cmdOf(plan)("task:approve", `${mid} --budget <continue|cut|split> --said "…"`));
}

/**
 * Spec owner-progress rules 9-10: the slice gate of a milestone → { gate, done, approval, due }, or null (no slice gate, unknown id).
 * `approval` = the newest `slice` approval naming the gate; `due` = the milestone is not done, `slice` cards are done and the owner has not seen it.
 */
export function sliceOf(plan, mid) {
  const m = plan.milestones.find((x) => x.id === mid);
  const gate = m?.gates.find((g) => g.slice !== undefined);
  if (!gate) return null;
  const approval = (plan.approvals?.targets?.get(mid) ?? []).filter((r) => r.kind === "slice" && r.gate === gate.id).at(-1) ?? null;
  const done = m.cards.filter((id) => plan.cards.get(id)?.added !== "self-fix" && isDone(cardStatus(plan, id))).length; // rule 10: a self-fix card is not part of what the owner looks at
  return { gate, done, approval, due: m.status !== "done" && done >= gate.slice && !approval };
}

/** Rule 10: the owner-ask text (without its leading mark) while the slice gate is due, else null. */
export function sliceAsk(plan, mid) {
  const s = sliceOf(plan, mid);
  if (!s?.due) return null;
  return T(plan).sliceAsk(mid, s.gate.id, s.done, s.gate.text, cmdOf(plan)("task:approve", `${mid} --slice ${s.gate.id} --said "…"`));
}

/** Consistency across files (legacy commit checks need git and live in task.mjs). */
export function validatePlan(plan) {
  const issues = [];
  const ids = new Set(plan.milestones.map((m) => m.id));
  const listed = new Map();
  for (const m of plan.milestones) {
    for (const cid of m.cards) {
      if (listed.has(cid)) issues.push(`${m.file}: card ${cid} is listed twice`);
      listed.set(cid, m.id);
      const hasFile = plan.cards.has(cid);
      if (!hasFile && !m.legacy[cid]) issues.push(`${m.file}: card ${cid} has no file in ${TASK_DIR}/${m.id}/`);
      if (hasFile && m.legacy[cid]) issues.push(`${m.file}: card ${cid} has both a card file and done_before_cards`);
    }
    for (const cid of Object.keys(m.legacy)) if (!m.cards.includes(cid)) issues.push(`${m.file}: done_before_cards.${cid} is not in cards`);
  }
  const known = (cid) => plan.cards.has(cid) || plan.milestones.some((m) => m.legacy[cid]);
  for (const c of plan.cards.values()) {
    if (!ids.has(c.milestone)) issues.push(`${c.file}: milestone ${c.milestone} does not exist`);
    else if (listed.get(c.id) !== c.milestone) issues.push(`${c.file}: not listed in cards of ${c.milestone}`);
    for (const d of c.depends) if (!known(d)) issues.push(`${c.file}: depends on a card that does not exist (${d})`);
    issues.push(...repoIssues(c, plan.submodules ?? []), ...sizeIssues(plan, c));
  }
  // side lanes: side_cards ⊆ cards · a side card may only depend on cards that are done or can start themselves
  for (const m of plan.milestones.filter((x) => x.status === "planned")) {
    for (const cid of m.sideCards ?? []) if (!m.cards.includes(cid)) issues.push(`${m.file}: side_cards lists ${cid}, which is not in cards of ${m.id}`);
    if (!sideLanesOn(plan)) continue;
    for (const cid of (m.sideCards ?? []).filter((x) => m.cards.includes(x))) {
      const never = (plan.cards.get(cid)?.depends ?? []).filter((d) => !isDone(cardStatus(plan, d)) && !startableMilestone(plan, d));
      if (never.length) issues.push(`${m.file}: side card ${cid} depends on ${never.join(", ")}, which cannot start (its milestone is not active and it is not a side card)`);
    }
  }
  issues.push(...selfFixIssues(plan), ...budgetIssues(plan));
  for (const c of plan.cards.values()) {
    if (plan.evidence.get(c.id)?.status === "done") continue; // a passed card stays valid when its order is revoked later
    const why = liveOrderProblems(c, plan.orders?.orders ?? []);
    if (why.length) issues.push(`${c.file}: a live card needs orders: naming active allow orders (${ORDERS_FILE}) — ${why.join("; ")}`);
  }
  for (const id of plan.evidence.keys()) if (!plan.cards.has(id)) issues.push(`${EVIDENCE_DIR}/${id}.json: card ${id} does not exist`);
  for (const id of plan.gateEvidence.keys()) if (!ids.has(id)) issues.push(`${EVIDENCE_DIR}/${id}.json: milestone ${id} does not exist`);
  for (const id of plan.watch?.keys() ?? []) if (!ids.has(id)) issues.push(`${watchPath(id)}: milestone ${id} does not exist`);
  // time-gates rule 5: a milestone whose cards have after-release items has the time gate `post-ship` to list them under
  for (const m of plan.milestones) {
    const first = postShipItems(plan, m)[0];
    if (!first && m.gates.some((g) => g.id === TIME_GATE.postShipId && g.after)) issues.push(`${m.file}: ${m.id} has the gate "${TIME_GATE.postShipId}" but no card of it has an after-release item (— after release: <who>) — add one or remove the gate`);
    if (first && !m.gates.some((g) => g.id === TIME_GATE.postShipId && g.after)) issues.push(`${m.file}: card ${first.card} has an after-release item but ${m.id} has no gate "${TIME_GATE.postShipId}" with after: ${TIME_GATE.after}`);
  }
  return issues;
}

// ── status (from evidence only) ──────────────────────────────────────────────

export const isDone = (s) => s === "done" || s === "legacy";

export function cardStatus(plan, id) {
  if (plan.milestones.some((m) => m.legacy[id])) return "legacy";
  return plan.evidence.get(id)?.status ?? "todo";
}

/** Spec multi-milestone rule 14: how many active milestones the session summary writes in full; every one after that gets a single line (data, not logic). */
export const MULTI_LIMITS = { summaryFull: 3 };

const milestoneNumber = (m) => Number(m.id.slice(1));

/** Spec multi-milestone rule 2: every active milestone, in milestone order (by the number after M: M2 before M10). */
export const activeMilestones = (plan) => plan.milestones.filter((m) => m.status === "active").sort((a, b) => milestoneNumber(a) - milestoneNumber(b));

/** The first active milestone, for callers that need one (rule 2). */
export const activeMilestone = (plan) => activeMilestones(plan)[0];

// ── side lanes ───────────────────────────────────────────────────────────────
// A planned milestone may list `side_cards`: those cards can start, verify and merge while the active milestone runs —
// same card rules (depends · touch · caps · evidence · review), but they only take capacity the active milestone leaves free.

export const sideLanesOn = (plan) => plan.config?.workflow?.sideLanes?.enabled !== false;
export const sideLaneMax = (plan) => plan.config?.workflow?.sideLanes?.max ?? 1;

/** Planned milestones with their side cards (in `cards` order) — only those that have any. */
export function sideTracks(plan) {
  if (!sideLanesOn(plan)) return [];
  return plan.milestones
    .filter((m) => m.status === "planned")
    .map((m) => ({ m, cards: m.cards.filter((id) => (m.sideCards ?? []).includes(id)) }))
    .filter((t) => t.cards.length);
}

export const isSideCard = (plan, id) => sideTracks(plan).some((t) => t.cards.includes(id));

/** Side cards started but not passed. */
export const activeSideCards = (plan) => activeCards(plan).filter((c) => isSideCard(plan, c.id));

/** The card's milestone lets it start: any active milestone (rule 3), or a side card. */
export function startableMilestone(plan, id) {
  const mid = plan.cards.get(id)?.milestone ?? id.match(CARD_ID)?.[1];
  return plan.milestones.some((m) => m.id === mid && m.status === "active") || isSideCard(plan, id);
}

export function titleOf(plan, id) {
  return plan.cards.get(id)?.title ?? plan.milestones.find((m) => m.legacy[id])?.legacy[id]?.title ?? id;
}

/** Started but not passed (in progress, or verified and failed). */
export function activeCards(plan) {
  return [...plan.cards.values()].filter((c) => {
    const s = cardStatus(plan, c.id);
    return s === "in_progress" || s === "failed";
  });
}

export const unmetDepends = (plan, id) => (plan.cards.get(id)?.depends ?? []).filter((d) => !isDone(cardStatus(plan, d)));

/** Does the owner's pick exist for a taste card? An approval of the card that carries a pick (`task:approve <card> --files … --pick …`). */
export const tastePicked = (plan, id) => (plan.approvals?.targets?.get(id) ?? []).some((r) => (r.kind === "files" || r.kind === "slice") && r.pick);

/** Rules 9-10: the ready rule that keeps a card waiting for the owner (`ready-pick` first), or null. */
export function ownerWait(plan, card, { discovery = true } = {}) {
  if (card.depends.some((d) => plan.cards.get(d)?.taste && !tastePicked(plan, d))) return OWNER_WAIT_RULES[0];
  if (card.openQuestions) return OWNER_WAIT_RULES[1];
  return discovery ? discoveryHold(plan, card) : null;
}

const waitsForOwner = (plan, id) => (plan.cards.has(id) ? ownerWait(plan, plan.cards.get(id)) : null);

export function nextCards(plan, m, limit = 3) {
  return m.cards.filter((id) => cardStatus(plan, id) === "todo" && !unmetDepends(plan, id).length && !waitsForOwner(plan, id)).slice(0, limit);
}

export const doneCount = (plan, m) => m.cards.filter((id) => isDone(cardStatus(plan, id))).length;

const cmdOf = (plan) => (script, args) => scriptCommand(plan.config.stack.packageManager, script, args);
const T = (plan) => textFor(plan.config.people.docLanguage);

export function nextLine(plan, m, side = false) {
  const t = T(plan);
  const next = nextCards(plan, m);
  if (next.length) return next.map((id) => `${id} ${titleOf(plan, id)}`).join(" · ");
  const todo = m.cards.filter((id) => cardStatus(plan, id) === "todo");
  const owner = todo.filter((id) => !unmetDepends(plan, id).length && waitsForOwner(plan, id)).map((id) => t.nextOwnerWait(id, waitsForOwner(plan, id)));
  const waiting = todo.filter((id) => unmetDepends(plan, id).length).map((id) => t.nextWait(id, unmetDepends(plan, id).join(", ")));
  if (waiting.length || owner.length) return [...(waiting.length ? [t.nextWaiting(waiting.join(" · "))] : []), ...owner].join(" · ");
  if (doneCount(plan, m) < m.cards.length) return t.nextOnlyActive;
  return side ? t.sideAllDone : t.nextGate(cmdOf(plan)("task:verify", m.id));
}

export function formatTime(iso, timeZone = "UTC") {
  if (!iso) return "-";
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  return f.format(new Date(iso));
}
/** `formatTime` for STATE.md, the mirror and the hooks: a time that is not a date reads `?` — one odd evidence file never stops them (the report does the same). */
const timeOf = (plan, iso) => {
  try {
    return formatTime(iso, plan.config.people.timeZone);
  } catch {
    return "?";
  }
};

/** The time text of `ev.started` — "" unless it is a text (hand-made evidence may hold anything). */
const startedAt = (ev) => (typeof ev?.started?.at === "string" ? ev.started.at : "");
const listOf = (x) => (Array.isArray(x) ? x : []);

/** Review-failed line, one table per document language (B-008): the card is open again until `task:verify` runs. */
const REVIEW_FAILED = {
  en: (n) => `review round ${n} failed — verify again`,
  th: (n) => `รอบรีวิวที่ ${n} ไม่ผ่าน — ตรวจซ้ำ`,
};

export function verifySummary(plan, ev) {
  const t = T(plan);
  if (!ev || (ev.status === "todo" && !ev.started)) return t.notStarted;
  if (Number.isInteger(ev.reviewFailed) && ev.reviewFailed > 0) return (REVIEW_FAILED[plan.config.people.docLanguage] ?? REVIEW_FAILED.en)(ev.reviewFailed);
  const v = ev.verified;
  if (!v) return t.startedNotVerified(timeOf(plan, startedAt(ev)));
  const commands = listOf(v.commands).filter((c) => c !== null && typeof c === "object");
  if (v.pass) return t.passed(timeOf(plan, v.at), commands.length) + (listOf(v.deferred).length ? t.deferredToGate : "");
  const why = [];
  const failed = commands.filter((c) => c.exit !== 0).map((c) => `\`${c.cmd}\``);
  if (failed.length) why.push(t.whyCommands(failed.join(" · ")));
  const files = v.files !== null && typeof v.files === "object" ? v.files : {};
  if (listOf(files.outside).length) why.push(t.whyOutside(files.outside.length));
  if (listOf(files.forbidden).length) why.push(t.whyForbidden(files.forbidden.length));
  if (listOf(files.overlap).length) why.push(t.whyOverlap(files.overlap.length));
  const missing = listOf(v.scenarios?.missing);
  if (missing.length) why.push(t.whyScenarios(missing.join(", ")));
  return t.failed(timeOf(plan, v.at), why.join(" · "));
}

export function laneTag(plan, id) {
  const ev = plan.evidence.get(id);
  return ev?.lane && ev.status !== "done" ? T(plan).lane(ev.lane, ev.worktree ?? "-") : "";
}

const cell = (s) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The gate results of milestone evidence — a list, `[]` for anything else (hand-made or broken evidence never throws). */
export const gateResults = (gateEvidence) =>
  Array.isArray(gateEvidence?.verified?.gates)
    ? gateEvidence.verified.gates.filter((x) => x !== null && typeof x === "object").map((x) => (Array.isArray(x.commands) && x.commands.some((c) => c === null || typeof c !== "object") ? { ...x, commands: x.commands.filter((c) => c !== null && typeof c === "object") } : x))
    : [];

/**
 * The ONE place that decides a gate's result word (spec evidence-viewer rule 10) — STATE.md, the mirror, the report and the page use it.
 * `gate.run` = the commands of the gate (declared: its `run`; undeclared: the commands the evidence recorded). `at` (optional) adds the time to "passed".
 */
export function gateWord(t, gate, result, at) {
  if (gate?.after) return gate.state?.passed ? t.timeGate.passed(t.timeGate.state(gate.state)) : t.timeGate.pending(gate.state ? t.timeGate.state(gate.state) : ""); // time-gates rule 1: pending until the files say it passed
  if (gate?.slice !== undefined) return result?.pass === true ? (at === undefined ? "✓" : t.gatePass(at)) : t.gateManual; // owner-progress rule 11: a slice gate passes by the owner's recorded look
  if (!Array.isArray(gate?.run) || !gate.run.length) return t.gateManual;
  if (!result || result.pass === null) return t.gateNotRun;
  if (result.pass === true) return at === undefined ? "✓" : t.gatePass(at);
  return t.gateFail;
}

/** Rules 29-30: the gates of the milestone evidence that the milestone file does not declare, in evidence order (no evidence = none). */
export function undeclaredGates(plan, m) {
  const t = T(plan);
  const declared = new Set(m.gates.map((g) => g.id));
  return gateResults(plan.gateEvidence.get(m.id))
    .filter((g) => !declared.has(g.id))
    .map((g) => ({ id: g.id, text: g.id === FULL_SUITE_GATE.id ? t.fullSuiteGate : t.undeclaredGate, pass: g.pass, run: Array.isArray(g.commands) ? g.commands : [], result: g }));
}

/** Heading · in progress · next · card table for `m.cards` (the active milestone, or one milestone's side cards). */
function stateBlock(plan, m, heading, side = false) {
  const t = T(plan);
  const out = [`## ${heading} — ${t.doneCount(doneCount(plan, m), m.cards.length)}`, ""];
  const act = activeCards(plan).filter((x) => m.cards.includes(x.id));
  out.push(`- ${t.doing}: ${act.length ? act.map((x) => `**${x.id}** ${x.title} — ${verifySummary(plan, plan.evidence.get(x.id))}${laneTag(plan, x.id)}`).join(" · ") : t.none}`);
  out.push(`- ${t.next}: ${nextLine(plan, m, side)}`);
  out.push(`- ${budgetLine(plan, m.id)}`);
  out.push("");
  out.push(t.table, "|---|---|---|---|");
  for (const id of m.cards) {
    const s = cardStatus(plan, id);
    const card = plan.cards.get(id);
    const ref = card ? `[${id}](${card.file.slice(PLAN_DIR.length + 1)})` : id;
    const ev =
      s === "legacy"
        ? (m.legacy[id]?.commits ?? []).map((x) => `\`${x}\``).join(" · ")
        : plan.evidence.has(id)
          ? `[${id}.json](evidence/${id}.json) · ${verifySummary(plan, plan.evidence.get(id))}`
          : "–";
    out.push(`| ${ref} | ${cell(titleOf(plan, id))} | ${t.status[s]} | ${cell(ev)} |`);
  }
  return out;
}

/** Time-gates rule 6: `after release: <k> of <n> time gates passed` for a released milestone with time gates until all pass, else `""` (the `task:watch` command follows). */
function afterReleaseLine(plan, m) {
  const a = afterReleaseOf(plan, m);
  return a.released && a.total && a.passed < a.total ? T(plan).timeGate.summary(m.id, a.passed, a.total, cmdOf(plan)("task:watch", m.id)) : "";
}

export function renderState(plan) {
  const t = T(plan);
  const c = cmdOf(plan);
  const out = [t.stateTitle, "", t.stateNote(c), ""];
  const actives = activeMilestones(plan);
  if (!actives.length) out.push(t.noActive, "");
  for (const m of actives) {
    // rule 11: one active milestone keeps today's heading; rule 12: several get the text table's heading
    out.push(...stateBlock(plan, m, actives.length > 1 ? t.activeHeading(m.id, m.title) : `${m.id} ${m.title}`));
    const extra = undeclaredGates(plan, m);
    if (m.gates.length || extra.length) {
      out.push("", t.gatesTitle(m.id, c("task:verify", m.id)), "", t.gatesTable, "|---|---|---|");
      const results = gateResults(plan.gateEvidence.get(m.id));
      const word = (g, r) => gateWord(t, g, r, r?.pass === true ? timeOf(plan, plan.gateEvidence.get(m.id).verified.at) : undefined);
      for (const g of m.gates) out.push(`| ${g.id} | ${cell(g.text)} | ${word(g, results.find((x) => x.id === g.id))} |`);
      for (const g of extra) out.push(`| ${g.id} | ${cell(g.text)} | ${word(g, g.result)} |`);
    }
    const after = afterReleaseLine(plan, m);
    if (after) out.push("", after);
    out.push("");
  }
  for (const tr of sideTracks(plan)) out.push(...stateBlock(plan, { ...tr.m, cards: tr.cards }, t.sideHeading(tr.m.id, tr.m.title), true), "");
  const recent = [...plan.evidence.values()]
    .map((e) => ({ e, at: e.verified?.at ?? startedAt(e) }))
    .sort((a, b) => b.at.localeCompare(a.at) || a.e.id.localeCompare(b.e.id))
    .slice(0, 5);
  out.push(t.recent, "");
  if (!recent.length) out.push(t.nothingYet, "");
  else for (const { e } of recent) out.push(`- ${e.id} ${titleOf(plan, e.id)} — ${verifySummary(plan, e)}`);
  const others = plan.milestones.filter((x) => !actives.includes(x));
  if (others.length) {
    out.push("", t.others, "");
    for (const x of others) out.push(`- ${x.id} ${x.title} — ${x.status}${afterReleaseLine(plan, x) ? ` — ${afterReleaseLine(plan, x)}` : ""}`);
  }
  return `${out.join("\n").replace(/\n+$/, "")}\n`;
}

/** `.saf/plan.md` — compact mirror of every active milestone, one section each (Goal · Scope · Done When · Task List · Risks). */
export function renderMirror(plan) {
  const t = T(plan);
  const c = cmdOf(plan);
  const actives = activeMilestones(plan);
  const head = [t.mirrorHead(c("task:state"))];
  if (!actives.length) return `${[...head, t.mirrorIdle, ""].join("\n")}`;
  const out = [...head];
  actives.forEach((m, i) => mirrorSection(plan, m, out, i === actives.length - 1));
  return `${out.join("\n").replace(/\n+$/, "")}\n`;
}

/** One active milestone of the mirror; the side lanes' task lists close the last section (so a plan with one active milestone prints what it did before). */
function mirrorSection(plan, m, out, withSide) {
  const t = T(plan);
  const c = cmdOf(plan);
  out.push(`# Plan: ${plan.config.project.name} — ${m.id} ${m.title}`, `Status: ${m.status}`, t.mirrorSource(m.file, c("task:verify", "<id>")), budgetLine(plan, m.id), "");
  const sec = (title, key) => {
    const body = [...m.sections].find(([k]) => MILESTONE_HEADINGS[key].some((h) => k.toLowerCase().startsWith(h.toLowerCase())))?.[1];
    if (body) out.push(`## ${title}`, body, "");
  };
  sec("Goal", "goal");
  sec("Scope", "scope");
  out.push("## Done When");
  const results = gateResults(plan.gateEvidence.get(m.id));
  // a gate that needs a person is marked "manual" — unless the owner's recorded look already passed it (B-083)
  const line = (g, r) => `- [${gateWord(t, g, r).startsWith("✓") ? "x" : " "}] ${g.id} ${g.text}${g.run.length || g.after || (g.slice !== undefined && r?.pass === true) ? "" : t.manualSuffix}`;
  for (const g of m.gates) out.push(line(g, results.find((x) => x.id === g.id)));
  for (const g of undeclaredGates(plan, m)) out.push(line(g, g.result));
  const tasks = (x, ids) => {
    for (const id of ids) {
      const s = cardStatus(plan, id);
      const note =
        s === "legacy"
          ? t.doneBefore((x.legacy[id]?.commits ?? []).map((y) => `\`${y}\``).join(" · "))
          : s === "todo"
            ? ""
            : ` — ${verifySummary(plan, plan.evidence.get(id))}${laneTag(plan, id)}`;
      out.push(`- [${isDone(s) ? "x" : " "}] ${id} ${titleOf(plan, id)}${note}`);
    }
    out.push("");
  };
  out.push("", "## Task List");
  tasks(m, m.cards);
  if (withSide)
    for (const tr of sideTracks(plan)) {
      out.push(t.mirrorSide(tr.m.id));
      tasks(tr.m, tr.cards);
      out.push(`${tr.m.id}: ${budgetLine(plan, tr.m.id)}`, "");
    }
  sec("Risks", "risks");
}

/** Session lines for one card in progress: a lane card → where it lives · a main-folder card → criteria + touch. */
function doingLines(plan, card, laneStatus) {
  const t = T(plan);
  const ev = plan.evidence.get(card.id);
  if (ev?.lane) return [t.sessionLaneCard(card.id, card.title, ev.lane, ev.worktree ?? "-", ev.branch ?? "-", laneStatus(ev), ev.started?.effort?.agent)];
  return [t.sessionCard(card.id, card.title, card.file, verifySummary(plan, ev), ev?.started?.effort?.agent), t.sessionCriteria(card.criteria.join(" · ")), t.sessionTouch(card.touch.join(" · "), card.dontTouch.join(" · "))];
}

/** Text the SessionStart hook injects into every new session (short — the full view is STATE.md). */
export function sessionContext(plan, laneStatus = () => "-") {
  const t = T(plan);
  const c = cmdOf(plan);
  const out = [t.sessionHead(plan.config.project.name)];
  const actives = activeMilestones(plan);
  if (!actives.length) out.push(t.sessionNoActive(plan.config.people.ownerTitle));
  actives.forEach((m, i) => {
    const images = imageUsage(plan.images, m.id, plan.config.people.docLanguage);
    const act = activeCards(plan).filter((x) => x.milestone === m.id);
    // rule 14: after `summaryFull` milestones each one is a single line, so the summary stays short
    if (i >= MULTI_LIMITS.summaryFull) {
      const short = t.sessionBrief(m.id, doneCount(plan, m), m.cards.length, act.length ? act.map((x) => x.id).join(", ") : t.none);
      out.push(images ? `${short} · ${images}` : short);
      return;
    }
    out.push(t.sessionMilestone(m.id, m.title, doneCount(plan, m), m.cards.length));
    out.push(budgetLine(plan, m.id));
    if (images) out.push(images);
    const ask = budgetAsk(plan, m.id);
    if (ask) out.push(ask);
    const slice = sliceAsk(plan, m.id);
    if (slice) out.push(`⚠ ${slice}`);
    if (!act.length) out.push(t.sessionNoCard);
    for (const card of act) out.push(...doingLines(plan, card, laneStatus));
    out.push(t.sessionNext(nextLine(plan, m)));
  });
  for (const tr of sideTracks(plan)) {
    const sm = { ...tr.m, cards: tr.cards };
    const act = activeCards(plan).filter((x) => tr.cards.includes(x.id));
    out.push(t.sessionSide(tr.m.id, doneCount(plan, sm), tr.cards.length, act.length ? act.map((x) => x.id).join(", ") : t.none, nextLine(plan, sm, true)));
    for (const card of act) out.push(...doingLines(plan, card, laneStatus));
    out.push(`${tr.m.id}: ${budgetLine(plan, tr.m.id)}`);
    const images = imageUsage(plan.images, tr.m.id, plan.config.people.docLanguage);
    if (images) out.push(`${tr.m.id}: ${images}`);
    const sideAsk = budgetAsk(plan, tr.m.id);
    if (sideAsk) out.push(sideAsk);
    const sideSlice = sliceAsk(plan, tr.m.id);
    if (sideSlice) out.push(`⚠ ${sideSlice}`);
  }
  for (const m of plan.milestones) {
    const after = afterReleaseLine(plan, m);
    if (after) out.push(after);
  }
  for (const id of plan.cards.keys()) if (cardHeld(plan, id)) out.push(t.stop.summary(id, failedCount(plan, id)));
  // B-090: a card whose reviews file cannot be read is not counted as held — say why the held line is missing
  for (const [id, why] of plan.unreadableReviews ?? []) if (plan.cards.has(id) && plan.evidence.get(id)?.status !== "done") out.push(t.stop.unreadable(id, why));
  const recent = [...plan.evidence.values()]
    .filter((e) => e.verified)
    .sort((a, b) => (b.verified?.at ?? "").localeCompare(a.verified?.at ?? ""))
    .slice(0, 5);
  if (recent.length) out.push(t.sessionRecent(recent.map((e) => `${e.id} ${e.verified?.pass ? "✓" : "✗"} ${timeOf(plan, e.verified?.at)}`).join(" · ")));
  out.push(t.sessionHow(c("task:start", "<id>"), c("task:verify", "<id>")));
  if (plan.issues.length) out.push(t.sessionIssues(plan.issues.length, c("task:state", "--check")));
  const n = countByStatus(plan.friction?.entries ?? []);
  if (n.open || n.carded) out.push(t.sessionFriction(n.open, n.carded, c("task:friction")));
  const b = backlogCounts(plan.backlog?.rows ?? []);
  if (b.open) out.push(t.sessionBacklog(b.open, c("task:backlog")));
  // rule 7: while any evidence says `paused`, the newest pause time names the note (a time that is not text is skipped)
  const pausedAt = [...plan.evidence.values()].filter((e) => e.status !== "done").map((e) => e.paused).filter((x) => typeof x === "string").sort().at(-1);
  if (pausedAt) out.push(t.sessionPaused(timeOf(plan, pausedAt).slice(0, 10), RESUME_FILE));
  const i = ideaCounts(plan.ideas?.ideas ?? []);
  if (i.open) out.push(t.sessionIdeas(i.open, c("task:idea")));
  const active = activeOrders(plan.orders?.orders ?? []).length;
  if (active) out.push(t.sessionOrders(active, ORDERS_FILE));
  return `${out.join("\n")}\n`;
}

const failedCount = (plan, id) => (plan.reviews.get(id) ?? []).filter((r) => r.result === "fail").length;

export function laneSessionContext(plan, lane) {
  const t = T(plan);
  const card = plan.cards.get(lane.card);
  const out = [t.laneHead(plan.config.project.name, lane.lane, lane.card, card?.title ?? "", lane.branch), t.laneStatus(verifySummary(plan, plan.evidence.get(lane.card)))];
  if (card) {
    out.push(t.laneCardFile(card.file));
    const images = imageUsage(plan.images, card.milestone, plan.config.people.docLanguage);
    if (images) out.push(images);
    out.push(t.sessionCriteria(card.criteria.join(" · ")).trim());
    out.push(t.sessionTouch(card.touch.join(" · "), card.dontTouch.join(" · ")).trim());
  }
  out.push(t.laneHow(cmdOf(plan)("task:verify", lane.card)));
  if (plan.issues.length) out.push(t.sessionIssues(plan.issues.length, cmdOf(plan)("task:state", "--check")));
  return `${out.join("\n")}\n`;
}

/**
 * Stop hook: a started card has not passed → return text asking to continue.
 * Lets the session end when: nothing open · already reminded this round (stop_hook_active) · background tasks pending.
 */
export function stopGuidance(plan, input, only, dispatch = []) {
  if (input.stop_hook_active === true) return null;
  if (Array.isArray(input.background_tasks) && input.background_tasks.length > 0) return null;
  const act = activeCards(plan).filter((c) => (only === undefined ? !plan.evidence.get(c.id)?.lane : c.id === only));
  // spec self-driving rule 5: with workflow.loop on, startable cards and a free lane (`dispatch`, the picks of task:next --parallel) block once; a lane session never does
  const free = only === undefined && plan.config.workflow.loop === "on" ? dispatch : [];
  if (!act.length && !free.length) return null;
  const t = T(plan);
  return [
    ...(act.length ? [t.stopHead, ...act.map((c) => `- ${c.id} ${c.title}: ${verifySummary(plan, plan.evidence.get(c.id))}`), t.stopDo(cmdOf(plan)("task:verify", act[0].id))] : []),
    ...(free.length ? [t.stopLoop(free.join(", "), cmdOf(plan)("task:next", "--parallel"))] : []),
    t.stopEnd(plan.config.people.ownerTitle),
  ].join("\n");
}

export const sectionLines = sections;
export { scanLines };
