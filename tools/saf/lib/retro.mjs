import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { scriptCommand } from "./config.mjs";
import { PLAN_DIR, formatTime, titleOf } from "./plan.mjs";
import { budgetRows, flowBody } from "./report.mjs";
import { REVIEW_STOP, stopState } from "./reviews.mjs";
import { textFor } from "./text.mjs";

/**
 * The retro note — docs/specs/sdlc-artifacts.md rules 20-21. `task retro <M>` writes docs/plan/retros/<M>.md: a generated part between
 * RETRO_MARKERS and, below it, the owner's three lines (Start · Stop · Continue). A re-run rewrites only what lies between the markers;
 * every byte outside them is kept. Reads the plan, writes that one file, never commits.
 */

export const RETRO_MARKERS = { start: "<!-- saf:retro:start -->", end: "<!-- saf:retro:end -->" };
export const retroPath = (mid) => `${PLAN_DIR}/retros/${mid}.md`;

export class RetroError extends Error {}

/** Text from the plan inside a table cell or a list line: pipes escaped, no comment opener that could pass for a marker. */
const safe = (v) => String(v).replace(/\|/g, "\\|").replace(/<!--/g, "&lt;!--");
const when = (at, tz) => {
  try {
    return formatTime(at, tz);
  } catch {
    return "?";
  }
};

/** The lines between the two markers for milestone `mid` (the milestone must exist). `now` only sets the age of cards still in progress. */
export function renderRetroPart(plan, mid, now) {
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) throw new RetroError(textFor(plan.config.people.docLanguage).retro.noMilestone(mid));
  const t = textFor(plan.config.people.docLanguage);
  const rt = t.retro;
  const tz = plan.config.people.timeZone;
  const cards = new Set(m.cards);
  const out = [rt.note(scriptCommand(plan.config.stack.packageManager, "task:retro", mid)), ""];

  const friction = plan.friction.entries.filter((e) => cards.has(e.card));
  out.push(rt.friction, "");
  if (!friction.length) out.push(rt.frictionNone);
  else {
    const n = (s) => friction.filter((e) => e.status === s).length;
    out.push(rt.frictionCounts(friction.length, n("open"), n("carded"), n("fixed"), n("dropped")), "", rt.frictionTable, "|---|---|---|---|---|---|---|");
    for (const e of friction) {
      const closed = e.closes.at(-1);
      out.push(`| ${[e.id, e.date, closed ? `${e.status} ${closed.date}` : e.status, e.kind, e.card, e.area, e.summary].map(safe).join(" | ")} |`);
    }
  }

  const approvals = plan.approvals ?? { targets: new Map() };
  const held = m.cards.map((id) => ({ id, rounds: plan.reviews?.get(id) ?? [] })).filter(({ id, rounds }) => rounds.filter((r) => r.result === "fail").length >= REVIEW_STOP.fails && stopState(rounds, approvals, id) !== "none");
  out.push("", rt.held, "");
  if (!held.length) out.push(rt.heldNone);
  for (const { id, rounds } of held) {
    const state = stopState(rounds, approvals, id);
    const said = (approvals.targets.get(id) ?? []).filter((x) => x.kind === "stop").at(-1);
    const kinds = [...new Set(rounds.filter((r) => r.result === "fail").flatMap((r) => r.kinds))].join(", ");
    out.push(`${rt.heldRow(id, rounds.filter((r) => r.result === "fail").length, kinds, state === "held" || !said ? rt.heldWaiting : rt.heldAnswer(state, when(said.at, tz), safe(said.said ?? "")))}`);
  }

  const kinds = new Map();
  for (const id of m.cards) for (const r of plan.reviews?.get(id) ?? []) if (r.result === "fail") for (const k of r.kinds) kinds.set(k, (kinds.get(k) ?? 0) + 1);
  out.push("", rt.kinds, "");
  if (!kinds.size) out.push(rt.kindsNone);
  else out.push(rt.kindsHead, "|---|---|", ...[...kinds].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `| ${safe(k)} | ${n} |`));

  const rows = plan.backlog?.rows ?? [];
  const added = rows.filter((x) => cards.has(x.card));
  const foldedIn = rows.filter((x) => x.status === "folded" && cards.has(x.closes.at(-1)?.ref));
  const n = (s) => added.filter((x) => x.status === s).length;
  out.push("", rt.backlog, "");
  if (!added.length && !foldedIn.length) out.push(rt.backlogNone);
  else {
    out.push(rt.backlogCounts(added.length, n("open"), n("folded"), n("dropped"), foldedIn.length));
    const state = (x) => (x.status === "open" ? rt.backlogState.open : rt.backlogState[x.status](safe(x.closes.at(-1)?.ref ?? "")));
    if (added.length) out.push("", rt.backlogAdded, "", ...added.map((x) => rt.backlogAddedRow({ ...x, file: safe(x.file), note: safe(x.note) }, state(x))));
    if (foldedIn.length) out.push("", rt.backlogFolded, "", ...foldedIn.map((x) => rt.backlogFoldedRow({ ...x, file: safe(x.file), note: safe(x.note) }, safe(x.closes.at(-1).ref))));
  }

  out.push("", ...budgetRows(plan, m, { ...t.report, budgetTitle: rt.budget }, tz));
  out.push("", rt.flow, "", rt.ageNote, "", ...flowBody(plan, mid, t.report, tz, now));
  return out;
}

/** Line breaks of a text: CRLF when the text uses it. */
const newline = (text) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Where the generated part of `text` lies: { from, to } offsets of the start marker and the end of the end marker. Throws RetroError naming what is wrong. */
function locate(text, mid, rt) {
  const file = retroPath(mid);
  const { start, end } = RETRO_MARKERS;
  const found = { start: [], end: [] };
  let pos = 0;
  for (const line of text.split("\n")) {
    for (const [key, marker] of Object.entries(RETRO_MARKERS)) if (line.trim() === marker) found[key].push(pos + line.indexOf(marker));
    pos += line.length + 1;
  }
  if (!found.start.length) throw new RetroError(rt.markers.start(file, start));
  if (!found.end.length) throw new RetroError(rt.markers.end(file, end));
  if (found.start.length > 1) throw new RetroError(rt.markers.twice(file, start));
  if (found.end.length > 1) throw new RetroError(rt.markers.twice(file, end));
  if (found.end[0] < found.start[0]) throw new RetroError(rt.markers.order(file, start, end));
  return { from: found.start[0], to: found.end[0] + end.length };
}

/**
 * The text of the retro file after a run: `existing` is the file's text, or null when there is none. A new file gets the title, the
 * generated part and the owner lines; an existing one has only the part between its markers replaced. Throws RetroError for a broken file.
 */
export function placeRetro(plan, mid, existing, now) {
  const part = renderRetroPart(plan, mid, now);
  const rt = textFor(plan.config.people.docLanguage).retro;
  const nl = existing === null ? "\n" : newline(existing);
  const block = [RETRO_MARKERS.start, ...part, RETRO_MARKERS.end].join(nl);
  if (existing !== null) {
    const { from, to } = locate(existing, mid, rt);
    return existing.slice(0, from) + block + existing.slice(to);
  }
  return [rt.title(mid, titleOf(plan, mid)), "", block, "", rt.owner, "", rt.ownerHint, "", ...rt.ownerLines, ""].join(nl);
}

/** Write docs/plan/retros/<mid>.md under `root` → { file, created }. Refuses (nothing written) an unknown milestone or a file whose markers are broken. */
export function writeRetro(root, plan, mid, now = new Date()) {
  const abs = join(root, retroPath(mid));
  let existing = null;
  if (existsSync(abs)) {
    try {
      existing = readFileSync(abs, "utf8");
    } catch (e) {
      throw new RetroError(textFor(plan.config.people.docLanguage).retro.unreadable(retroPath(mid), e.code ?? "error"));
    }
  }
  const text = placeRetro(plan, mid, existing, now);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, text);
  return { file: retroPath(mid), created: existing === null };
}
