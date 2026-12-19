import { posix } from "node:path";
import { EFFORTS, SIZES, scriptCommand } from "./config.mjs";
import { FLOW_SOURCES_URL, flowOf, flowRows, formatSpan } from "./flow.mjs";
import { groupFriction } from "./friction.mjs";
import { imageUsage } from "./images.mjs";
import { buildMatrix, isSpecFile } from "./matrix.mjs";
import { DEFAULT_AXIS, REVIEW_AXES, parseReviews, reviewsPath, stopState } from "./reviews.mjs";
import { EVIDENCE_DIR, PLAN_DIR, RISK_LEVELS, briefOutcome, budgetLine, cardOutcome, cardStatus, formatTime, gateResults, gateWord, sliceOf, titleOf, undeclaredGates } from "./plan.mjs";
import { TEXT, textFor } from "./text.mjs";
import { POST_SHIP_KEY, TIME_GATE, dayList, latestPostShip, postShipItems } from "./timegates.mjs";

/**
 * Milestone report — task:report <M> writes docs/plan/reports/<M>.md from files only:
 * cards + evidence · gates · scenario matrix of the specs the cards reference. Missing data is written as such — never guessed.
 */

export const reportPath = (mid) => `${PLAN_DIR}/reports/${mid}.md`;
const cell = (s) => s.replace(/\|/g, "\\|");
/** A time of the evidence as the plan shows it, or `?` when the text is not a date (one odd evidence file must not stop the report). */
const shownTime = (at, tz) => {
  try {
    return formatTime(at, tz);
  } catch {
    return "?";
  }
};

export function renderReport(input, mid) {
  const { plan } = input;
  const t = textFor(plan.config.people.docLanguage);
  const r = t.report;
  const tz = plan.config.people.timeZone;
  const c = (s, a) => scriptCommand(plan.config.stack.packageManager, s, a);
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) throw new Error(`no milestone ${mid}`);
  /** `<rounds> (<fails> fail)`, `—` without rounds, `?` for a file that cannot be read (its rounds are not counted). */
  const reviewCell = (id) => {
    const file = reviewsPath(id);
    if (!input.files.includes(file)) return "—";
    let got;
    try {
      got = parseReviews(input.read(file), id);
    } catch {
      unreadable.add(id);
      return "?";
    }
    if (!got.ok) {
      unreadable.add(id);
      return "?";
    }
    if (!got.rounds.length) return "—";
    reviewed.push(got.rounds);
    roundsOf.set(id, got.rounds);
    const byAxis = Object.keys(REVIEW_AXES).filter((a) => a !== DEFAULT_AXIS).map((a) => [a, got.rounds.filter((x) => x.axis === a).length]).filter(([, n]) => n);
    let cellText = r.reviewCell(got.rounds.length, got.rounds.filter((x) => x.result === "fail").length) + byAxis.map(([a, n]) => ` · ${r.reviewAxis(a, n)}`).join("");
    const pages = [...new Set(got.rounds.map((x) => x.page).filter(Boolean))];
    if (pages.length) cellText += ` · ${r.reviewPage(pages.map(cell).join(", "))}`;
    return stopState(got.rounds, plan.approvals ?? { targets: new Map() }, id) === "accept" ? `${cellText} · ${t.stop.accepted}` : cellText;
  };
  const out = [r.title(m.id, m.title), "", r.note(c("task:report", m.id)), "", ...ownerSeeRows(plan, m, r, tz), ...briefRows(input, m, r, t), r.cards, "", r.cardsTable, "|---|---|---|---|---|---|"];
  const reviewed = [];
  const roundsOf = new Map();
  const unreadable = new Set();
  for (const id of m.cards) {
    const ev = plan.evidence.get(id);
    const st = cardStatus(plan, id);
    const passed = st === "done" && ev?.verified ? shownTime(ev.verified.at, tz) : st === "legacy" ? (m.legacy[id]?.commits.join(" · ") ?? t.nothingYet) : "—";
    out.push(`| ${id} | ${cell(titleOf(plan, id))} | ${t.status[st]} | ${cell(passed)} | ${ev ? ev.attempts : "—"} | ${reviewCell(id)} |`);
  }
  out.push(...ignoredRows(plan, m, r));
  out.push("", r.reviewTotals(reviewed.length, reviewed.filter((x) => x[0].result === "pass").length, reviewed.reduce((n, x) => n + x.length, 0)));
  out.push("", ...budgetRows(plan, m, r, tz));
  const images = imageUsage(plan.images, m.id, plan.config.people.docLanguage);
  if (images) out.push("", images);
  out.push("", r.wentTitle, "", ...wentRows(plan, m, roundsOf, r, unreadable));
  out.push("", r.effortTitle, "", ...effortRows(plan, m, roundsOf, r, unreadable), ...riskRows(plan, m, roundsOf, r, unreadable));
  out.push("", r.flowTitle, "", ...flowBody(plan, m.id, r, tz, input.now ?? new Date()));
  const done = m.cards.filter((id) => ["done", "legacy"].includes(cardStatus(plan, id))).length;
  out.push("", r.doneLine(done, m.cards.length), "", r.gates, "");
  const gates = plan.gateEvidence.get(m.id)?.verified;
  out.push(gates ? r.gatesChecked(formatTime(gates.at, tz), String(gates.head ?? "").slice(0, 7)) : r.gatesNot(c("task:verify", m.id)), "");
  out.push(t.gatesTable, "|---|---|---|");
  const results = gateResults(plan.gateEvidence.get(m.id));
  for (const g of m.gates) out.push(`| ${g.id} | ${cell(g.text)} | ${gateWord(t, g, results.find((x) => x.id === g.id))} |`);
  for (const g of undeclaredGates(plan, m)) out.push(`| ${g.id} | ${cell(g.text)} | ${gateWord(t, g, g.result)} |`);
  out.push(...afterReleaseRows(plan, m, t, tz));
  out.push("", ...auditRows(plan, m, r), "", ...frictionRows(plan, r), "", ...backlogRows(plan, r), "", r.matrix, "");
  const specs = [...new Set(m.cards.flatMap((id) => plan.cards.get(id)?.spec ?? []))].filter(isSpecFile).sort();
  if (!specs.length) out.push(r.noSpecs(m.id));
  else {
    const matrix = buildMatrix({ files: input.files, read: input.read, cards: [...plan.cards.values()], status: (id) => cardStatus(plan, id) });
    out.push(r.matrixTable, "|---|---|---|---|");
    for (const s of specs) {
      const rows = matrix.rows.filter((x) => x.spec === s);
      const hit = rows.filter((x) => x.tests.length).length;
      out.push(`| ${posix.basename(s, ".md")} | ${rows.length} | ${hit} | ${rows.length - hit} |`);
    }
  }
  out.push("", `${r.raw} \`${EVIDENCE_DIR}/\``, "");
  return out.join("\n");
}

/**
 * The "After release" section (spec time-gates rule 7): each time gate with its days, the scheduled-run check, the owner's outcome answer and the post-ship items.
 * Nothing when the milestone has no time gate. Starts with a blank line.
 */
function afterReleaseRows(plan, m, t, tz) {
  const gates = m.gates.filter((g) => g.after);
  if (!gates.length) return [];
  const x = t.timeGate;
  const r = x.report;
  const need = (g) => (g.outcome ? r.needOutcome : g.id === TIME_GATE.postShipId ? r.needPostShip : [r.needDays(g.days ?? 1), g.expect ? r.needExpect(g.expect.workflow, g.expect.everyHours) : ""].filter(Boolean).join(" · "));
  const rows = ["", r.title, "", r.gatesTable, "|---|---|---|", ...gates.map((g) => `| ${g.id} | ${cell(need(g))} | ${cell(g.state ? (g.state.passed ? x.passed(x.state(g.state)) : x.pending(x.state(g.state))) : r.notWatched)} |`), ""];
  for (const g of gates.filter((y) => !y.outcome && y.id !== TIME_GATE.postShipId)) {
    const days = dayList(plan, m, g);
    rows.push(days.length ? r.days(g.id, days.map((d) => `${d.day} ${d.pass ? "✓" : "✗"}`).join(" · ")) : r.daysNone(g.id));
    if (g.expect && days.length) {
      const last = days.at(-1).result;
      const line = last.pass === null ? r.scheduleUnchecked(last.note ?? "?") : last.schedule?.newest ? r.scheduleSeen(shownTime(last.schedule.newest, tz), shownTime(last.at, tz)) : r.scheduleNone(shownTime(last.at, tz));
      rows.push(r.scheduleRow(g.id, g.expect.workflow, line));
    }
  }
  for (const g of gates.filter((y) => y.outcome)) {
    const a = (plan.approvals?.targets.get(m.id) ?? []).filter((y) => y.kind === "outcome").at(-1);
    rows.push(a ? r.outcome(shownTime(a.at, tz).slice(0, 10), a.pick, a.said) : r.outcomeNone);
  }
  const items = postShipItems(plan, m);
  if (items.length) {
    const latest = latestPostShip(plan.watch?.get(m.id));
    rows.push("", r.itemsTable, "|---|---|---|---|");
    for (const it of items) {
      const got = latest.get(POST_SHIP_KEY(it.card, it.cmd));
      rows.push(`| ${it.card} | ${cell(it.cmd)} | ${cell(it.who)} | ${got ? (got.pass ? r.itemPass(shownTime(got.at, tz)) : r.itemFail(shownTime(got.at, tz), got.exit)) : r.itemNone} |`);
    }
  }
  return rows;
}

/** The files that were not counted against a card, per card with the reason (spec verify-evidence rule 6) — nothing when there are none. */
function ignoredRows(plan, m, r) {
  const rows = m.cards.flatMap((id) => (Array.isArray(plan.evidence.get(id)?.verified?.ignored) ? plan.evidence.get(id).verified.ignored : []).filter((x) => x && typeof x.file === "string").map((x) => ({ id, x })));
  if (!rows.length) return [];
  const why = (x) => {
    const w = r.ignoredReason[x.reason];
    return typeof w === "function" ? w(x.reason === "plan-only" ? (Array.isArray(x.commits) ? x.commits : []).map((c) => String(c).slice(0, 7)) : x.card) : (w ?? String(x.reason));
  };
  return ["", r.ignoredTitle, "", r.ignoredTable, "|---|---|---|", ...rows.map(({ id, x }) => `| ${id} | ${cell(x.file)} | ${cell(why(x))} |`)];
}

/** The "Effort and review rounds" table (spec effort-by-size rule 12): one row per (size, effort) pair; cards without started.effort in the `—` row. */
function effortRows(plan, m, roundsOf, r, unreadable) {
  const groups = new Map();
  for (const id of m.cards) {
    const ev = plan.evidence.get(id);
    if (!ev) continue;
    const e = ev.started?.effort?.effort;
    const key = e ? `${plan.cards.get(id)?.size ?? "M"}|${e}` : "—|—";
    const g = groups.get(key) ?? { cards: 0, reviewed: 0, unreadable: 0, first: 0, rounds: 0, attempts: 0 };
    const rounds = roundsOf.get(id) ?? [];
    g.cards += 1;
    g.reviewed += rounds.length ? 1 : 0;
    g.unreadable += unreadable.has(id) ? 1 : 0;
    g.first += rounds[0]?.result === "pass" ? 1 : 0;
    g.rounds += rounds.length;
    g.attempts += ev.attempts ?? 0;
    groups.set(key, g);
  }
  if (!groups.size) return [r.effortNone(m.id)];
  const rank = (key) => (key === "—|—" ? 99 : SIZES.indexOf(key[0]) * 10 + EFFORTS.indexOf(key.split("|")[1]));
  const rows = [...groups].sort((a, b) => rank(a[0]) - rank(b[0])).map(([key, g]) => `| ${key.split("|").join(" | ")} | ${g.cards} | ${g.reviewed}${g.unreadable ? "?" : ""} | ${g.first} | ${g.rounds} | ${g.attempts} |`);
  return [r.effortTable, "|---|---|---|---|---|---|---|", ...rows];
}

/** Spec model-pairing rule 8: review rounds by risk, one row per level of `RISK_LEVELS`; only when the milestone has a card above the default level. */
function riskRows(plan, m, roundsOf, r, unreadable) {
  const risk = (id) => plan.cards.get(id)?.risk ?? RISK_LEVELS[0];
  if (!m.cards.some((id) => risk(id) !== RISK_LEVELS[0])) return [];
  const rows = RISK_LEVELS.map((level) => {
    const ids = m.cards.filter((id) => risk(id) === level && plan.evidence.get(id));
    const rounds = ids.map((id) => roundsOf.get(id) ?? []);
    const bad = ids.filter((id) => unreadable.has(id)).length;
    return `| ${level} | ${ids.length} | ${rounds.filter((x) => x.length).length}${bad ? "?" : ""} | ${rounds.filter((x) => x[0]?.result === "pass").length} | ${rounds.reduce((n, x) => n + x.length, 0)} |`;
  });
  return ["", r.riskTable, "|---|---|---|---|---|", ...rows];
}

/** The "Live actions and AI decisions" section (spec audit-logs rule 8): the rows of the two logs that name a card of this milestone. */
function auditRows(plan, m, r) {
  const live = (plan.liveLog?.rows ?? []).filter((x) => m.cards.includes(x.card));
  const decisions = (plan.decisionLog?.rows ?? []).filter((x) => m.cards.includes(x.card));
  return [r.logs, "", ...(live.length ? live.map(r.liveRow) : [r.liveNone]), "", ...(decisions.length ? decisions.map(r.decisionRow) : [r.decisionNone])];
}

/** The "Friction" section (spec friction-log rule 15): open and carded entries, then the brief for the designer grouped by kind and area. */
function frictionRows(plan, r) {
  const shown = plan.friction.entries.filter((e) => e.status === "open" || e.status === "carded");
  if (!shown.length) return [r.friction, "", r.frictionNone];
  const groups = groupFriction(shown);
  return [
    r.friction,
    "",
    r.frictionTable,
    "|---|---|---|---|---|---|",
    ...shown.map((e) => `| ${[e.id, e.status, e.kind, e.card, e.area, e.summary].map(cell).join(" | ")} |`),
    "",
    r.frictionBrief,
    "",
    ...(groups.length
      ? [r.frictionBriefTable, "|---|---|---|---|---|---|", ...groups.map((g) => `| ${[g.kind, g.area, g.count, g.ids.join(", "), g.evidence, g.recurring ? r.frictionRecurring : ""].map((v) => cell(String(v))).join(" | ")} |`)]
      : [r.frictionBriefNone]),
  ];
}

/** The "Review backlog" section (spec review-backlog rule 12): every open row, the cleanup line, the open lintable rows apart. */
function backlogRows(plan, r) {
  const open = (plan.backlog?.rows ?? []).filter((x) => x.status === "open");
  if (!open.length) return [r.backlog, "", r.backlogNone];
  const lint = open.filter((x) => x.lintable);
  return [
    r.backlog,
    "",
    r.backlogTable,
    "|---|---|---|---|---|",
    ...open.map((x) => `| ${[x.id, x.card, x.file, x.lintable ? "lintable" : "-", x.note].map(cell).join(" | ")} |`),
    "",
    r.backlogCleanup,
    ...(lint.length ? ["", r.backlogLintable, "", ...lint.map((x) => `- ${x.id} ${x.file}: ${x.note}`)] : []),
  ];
}

/** The "Budget" section (spec owner-progress rule 7): the numbers, the added cards, the owner's budget answers. */
export function budgetRows(plan, m, r, tz) {
  const out = [r.budgetTitle, "", budgetLine(plan, m.id), ""];
  const added = m.cards.map((id) => plan.cards.get(id)).filter((c) => c?.added);
  if (!added.length) out.push(r.budgetAddedNone);
  else out.push(r.budgetAdded, "|---|---|---|", ...added.map((c) => `| ${c.id} | ${c.added} | ${cell(c.title)} |`));
  const answers = (plan.approvals?.targets.get(m.id) ?? []).filter((x) => x.kind === "budget");
  out.push("", r.budgetAnswers);
  if (!answers.length) out.push("", r.budgetNoAnswer);
  else out.push("", ...answers.map((x) => `- ${r.budgetAnswer(formatTime(x.at, tz), x.pick, x.said)}`));
  return out;
}

/** The "What the owner can see" section (spec owner-progress rule 12): the milestone's own list, the slice gate, the owner's approvals. Ends with a blank line. */
function ownerSeeRows(plan, m, r, tz) {
  const names = Object.values(TEXT).flatMap((x) => x.report.ownerSeeHeadings).map((h) => h.toLowerCase());
  const own = [...m.sections].find(([k]) => names.includes(k.toLowerCase()))?.[1];
  const out = [r.ownerSeeTitle, "", own ? own : r.ownerSeeNone, ""];
  const s = sliceOf(plan, m.id);
  if (s) out.push(s.approval ? r.sliceSeen(formatTime(s.approval.at, tz), s.approval.said) : r.sliceNotSeen(s.gate.slice), "");
  const rows = [m.id, ...m.cards].flatMap((target) => (plan.approvals?.targets.get(target) ?? []).map((x) => ({ target, x })));
  rows.sort((a, b) => a.x.at.localeCompare(b.x.at));
  out.push(r.ownerApprovals, "");
  if (!rows.length) out.push(r.ownerApprovalNone, "");
  else out.push(...rows.map(({ target, x }) => `- ${r.ownerApproval(formatTime(x.at, tz), x.kind, x.pick ?? x.gate ?? (x.files ? Object.keys(x.files).join(", ") : target), x.said)}`), "");
  return out;
}

/**
 * Spec sdlc-artifacts rules 4 and 7: the brief's outcome-signal line (when the milestone has a brief) and the milestone's
 * discovery cards with the first line of their `## Outcome`. Each part ends with a blank line; nothing when there is neither.
 */
function briefRows(input, m, r, t) {
  const { plan } = input;
  const out = [];
  if (m.brief) {
    let line = null;
    try {
      line = input.files.includes(m.brief) ? briefOutcome(input.read(m.brief)) : null;
    } catch {
      line = null;
    }
    out.push(line ? r.outcomeSignal(line) : r.outcomeSignalNone(m.brief), "");
  }
  const found = m.cards.map((id) => plan.cards.get(id)).filter((c) => c?.kind === "discovery");
  if (found.length) {
    const rows = found.map((c) => {
      let line = null;
      try {
        line = input.files.includes(c.file) ? cardOutcome(input.read(c.file)) : null;
      } catch {
        line = null;
      }
      return r.discoveryRow(c.id, c.title, t.status[cardStatus(plan, c.id)], line ?? r.discoveryNoOutcome);
    });
    out.push(r.discoveryTitle, "", ...rows, "");
  }
  return out;
}

/** The "Where the effort went" section (spec owner-progress rules 15-16): counts from evidence only; old evidence counts as zero. */
function wentRows(plan, m, roundsOf, r, unreadable) {
  const rows = [];
  for (const id of m.cards) {
    const ev = plan.evidence.get(id);
    if (!ev) continue;
    const rounds = roundsOf.get(id) ?? [];
    rows.push({ id, agent: ev.started?.effort?.agent ?? plan.cards.get(id)?.role ?? "—", starts: 1 + (ev.before?.starts ?? 0), verify: (ev.attempts ?? 0) + (ev.before?.attempts ?? 0), rounds: rounds.length, failed: rounds.filter((x) => x.result === "fail").length, unreadable: unreadable.has(id), merges: ev.merges ?? 0 });
  }
  if (!rows.length) return [r.wentNone(m.id)];
  const sum = (k) => rows.reduce((n, x) => n + x[k], 0);
  const cellOf = (rounds, failed, unknown) => (unknown ? `${rounds}? (${failed})` : `${rounds} (${failed})`);
  const out = [r.wentHead, "|---|---|---|---|---|---|", ...rows.map((x) => `| ${x.id} | ${cell(x.agent)} | ${x.starts} | ${x.verify} | ${cellOf(x.rounds, x.failed, x.unreadable)} | ${x.merges} |`)];
  out.push(`| ${r.wentTotal} | | ${sum("starts")} | ${sum("verify")} | ${cellOf(sum("rounds"), sum("failed"), rows.some((x) => x.unreadable))} | ${sum("merges")} |`, "");
  const cost = (x) => x.verify + x.rounds + x.merges;
  const top = rows.filter((x) => cost(x) > 0).sort((a, b) => cost(b) - cost(a) || a.id.localeCompare(b.id)).slice(0, 3);
  if (top.length) out.push(r.wentTop, "", ...top.map((x) => `- ${r.wentTopRow(x.id, cost(x), x.verify, x.rounds, x.merges)}`), "");
  out.push(r.wentNote);
  return out;
}

/**
 * The body of the "Flow" section (spec sdlc-artifacts rules 17-19), also written into the retro note: the note with its link, the metric table,
 * the cycle of each done card, the aging cards and the cards left out ("no times"). `now` (a Date) is only for the age of cards in progress.
 */
export function flowBody(plan, mid, r, tz, now) {
  const lang = plan.config.people.docLanguage;
  const flow = flowOf(plan, mid, now);
  const out = [r.flowNote(FLOW_SOURCES_URL), "", r.flowHead, "|---|---|---|"];
  for (const x of flowRows(flow, lang)) out.push(`| ${cell(x.name)} | ${cell(x.value)} | ${cell(x.meaning)} |`);
  if (flow.empty) out.push("", r.flowNone(mid));
  if (flow.done.length) {
    out.push("", r.flowCycleTitle, "", r.flowCycleHead, "|---|---|---|---|---|");
    for (const d of flow.done) out.push(`| ${d.id} | ${formatTime(d.startedAt, tz)} | ${formatTime(d.verifiedAt, tz)} | ${formatSpan(d.cycleMs)} | ${d.attempts ?? "?"} |`);
  }
  if (flow.aging.length) out.push("", r.flowAgingTitle, "", ...flow.aging.map((x) => r.flowAgingRow(x.id, formatSpan(x.ageMs), formatTime(x.startedAt, tz))));
  if (flow.noTimes.length) out.push("", r.flowNoTimesTitle, "", ...flow.noTimes.map((x) => r.flowNoTimesRow(x.id, r.flowNoTimesWhy[x.why] ?? x.why)));
  if (flow.reviewUnreadable.length) out.push("", r.flowReviewUnreadable(flow.reviewUnreadable.join(", ")));
  return out;
}
