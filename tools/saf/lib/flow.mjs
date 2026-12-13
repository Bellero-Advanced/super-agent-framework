/**
 * Flow metrics — docs/specs/sdlc-artifacts.md rules 17-19. Pure: reads a loaded plan (cards, evidence, review rounds)
 * and writes nothing. Every number comes from evidence; there is no target, no estimate and no future date (D-006).
 */

/** The metric names and their one-line meanings, in each document language (rule 19). `FLOW_METRIC_ORDER` is the order they are shown in. */
export const FLOW_METRICS = {
  cycle: {
    en: { name: "Cycle time (median)", meaning: "from task:start to the first passing task:verify, per done card; the median of the done cards" },
    th: { name: "Cycle time (ค่ากลาง)", meaning: "จาก task:start ถึง task:verify ที่ผ่านครั้งแรก ต่อการ์ดที่เสร็จ · ค่ากลางของการ์ดที่เสร็จ" },
  },
  throughput: {
    en: { name: "Throughput", meaning: "done cards of the milestone" },
    th: { name: "Throughput", meaning: "จำนวนการ์ดของ milestone ที่เสร็จ" },
  },
  firstPass: {
    en: { name: "First-pass share", meaning: "done cards whose first task:verify run passed, of the done cards" },
    th: { name: "สัดส่วนผ่านครั้งแรก", meaning: "การ์ดที่ task:verify รอบแรกผ่าน จากการ์ดที่เสร็จ" },
  },
  reviewFail: {
    en: { name: "Review fail share", meaning: "cards with a failed review round, of the cards with any review round" },
    th: { name: "สัดส่วนรีวิวไม่ผ่าน", meaning: "การ์ดที่มีรอบรีวิวไม่ผ่าน จากการ์ดที่มีรอบรีวิวอย่างน้อยหนึ่งรอบ" },
  },
  rework: {
    en: { name: "Rework", meaning: "cards added as review-bounce or fix" },
    th: { name: "งานแก้ซ้ำ", meaning: "การ์ดที่เพิ่มเข้ามาเพราะ review-bounce หรือ fix" },
  },
  aging: {
    en: { name: "Aging work in progress", meaning: "the number of cards started and not done, and the oldest of them with its age now" },
    th: { name: "งานที่ค้างอยู่", meaning: "จำนวนการ์ดที่เริ่มแล้วแต่ยังไม่เสร็จ และการ์ดที่เก่าที่สุดในกลุ่มนั้นพร้อมอายุ ณ ตอนนี้" },
  },
};
export const FLOW_METRIC_ORDER = Object.keys(FLOW_METRICS);

/** The `added` reasons that count as rework (rule 17). */
export const REWORK_REASONS = ["review-bounce", "fix"];

/** Where the research sources and the metric definitions are written (rule 19, the page of rule 22). */
export const FLOW_SOURCES_URL = "https://github.com/Bellero-Advanced/super-agent-framework/blob/main/docs/ai-sdlc.md#flow-metrics";

/** Evidence statuses that count as a card in flight; any other status of a card with evidence is "no times". */
const IN_FLIGHT = ["in_progress", "failed"];

/** Units of `formatSpan`, largest first: [label, milliseconds]. */
const SPAN_UNITS = [["d", 86400000], ["h", 3600000], ["m", 60000]];
const ISO_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** `1d 2h 05m` for a span in milliseconds (leading zero units dropped; under a minute `<1m`). */
export function formatSpan(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "?";
  let rest = ms;
  const parts = [];
  for (const [label, size] of SPAN_UNITS) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n > 0 || parts.length) parts.push(label === "m" && parts.length ? `${String(n).padStart(2, "0")}${label}` : `${n}${label}`);
  }
  return parts.length ? parts.join(" ") : "<1m";
}

/** A time text of the evidence as milliseconds, or null when it is not a usable date. */
function timeOf(text) {
  if (typeof text !== "string" || !ISO_AT.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** `started.at` and `verified.at` of an evidence value as { started, verified } milliseconds (each null when unusable). Never throws. */
function timesOf(ev) {
  const at = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? timeOf(v.at) : null);
  return { started: at(ev?.started), verified: at(ev?.verified) };
}

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/** All verify attempts of a card across its starts, or null when the counters are not readable. */
function attemptsOf(ev) {
  const now = count(ev.attempts);
  const before = ev.before === undefined ? 0 : count(ev.before?.attempts ?? 0);
  return now === null || before === null ? null : now + before;
}

/**
 * The first passing verify of this start, from the review rounds: a failed review reopens the card and the next verify overwrites
 * `verified.at` and adds to `attempts`, so the evidence alone only knows the last pass. Each round stores the `verifyAt` and `verifyAttempts`
 * of the pass it reviewed (reviews.mjs). The earliest round whose `verifyAt` is not before `startedMs` gives { at, ms, attempts } (attempts
 * counted over every start), or null when no round has usable fields — the caller then uses the evidence as it is.
 */
function firstPass(ev, rounds, startedMs) {
  const before = ev.before === undefined ? 0 : count(ev.before?.attempts ?? 0);
  if (before === null || !Array.isArray(rounds)) return null;
  for (const r of rounds) {
    const ms = timeOf(r?.verifyAt);
    if (ms === null || ms < startedMs) continue;
    return count(r.verifyAttempts) ? { at: r.verifyAt, ms, attempts: before + r.verifyAttempts } : null;
  }
  return null;
}

const asMs = (now) => {
  const ms = now instanceof Date ? now.getTime() : typeof now === "number" ? now : timeOf(now);
  if (!Number.isFinite(ms)) throw new TypeError("flowOf needs a time for now (a Date, milliseconds or an ISO text)");
  return ms;
};

/**
 * The flow numbers of milestone `mid` at time `now` (a Date, milliseconds or an ISO text), from the plan only:
 *   done      [{ id, startedAt, verifiedAt, cycleMs, attempts }]   done cards with usable times, in plan order
 *   noTimes   [{ id, why }]       cards whose evidence has no usable started.at (or verified.at when done) — left out of every number
 *   throughput · cycleMedianMs (null without a done card)
 *   firstPass { n, of }           of = done cards whose attempts are readable
 *   reviewFail { n, of }          of = cards with at least one review round
 *   reviewUnreadable [ids]        cards whose review file cannot be read (left out of reviewFail)
 *   rework { n, ids }
 *   aging     [{ id, startedAt, ageMs }]   oldest first
 *   empty                         nothing to show: no done, in-flight, reviewed, rework or no-times card
 * Throws for an unknown milestone. Never throws for a card with odd evidence.
 */
export function flowOf(plan, mid, now) {
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) throw new Error(`no milestone ${mid}`);
  const nowMs = asMs(now);
  const done = [];
  const noTimes = [];
  const aging = [];
  const kept = new Set();
  for (const id of m.cards) {
    const ev = plan.evidence.get(id);
    if (ev === undefined) continue;
    const status = typeof ev?.status === "string" ? ev.status : "";
    const { started, verified } = timesOf(ev);
    if (status === "done") {
      if (started === null) noTimes.push({ id, why: "started.at" });
      else if (verified === null) noTimes.push({ id, why: "verified.at" });
      else if (verified < started) noTimes.push({ id, why: "verified.at before started.at" });
      else {
        kept.add(id);
        const first = firstPass(ev, plan.reviews?.get(id), started);
        done.push(first ? { id, startedAt: ev.started.at, verifiedAt: first.at, cycleMs: first.ms - started, attempts: first.attempts } : { id, startedAt: ev.started.at, verifiedAt: ev.verified.at, cycleMs: verified - started, attempts: attemptsOf(ev) });
      }
    } else if (IN_FLIGHT.includes(status)) {
      if (started === null) noTimes.push({ id, why: "started.at" });
      else {
        kept.add(id);
        aging.push({ id, startedAt: ev.started.at, ageMs: Math.max(0, nowMs - started) });
      }
    } else noTimes.push({ id, why: "status" });
  }
  aging.sort((a, b) => b.ageMs - a.ageMs || a.id.localeCompare(b.id));
  const skipped = new Set(noTimes.map((x) => x.id));
  const sorted = done.map((d) => d.cycleMs).sort((a, b) => a - b);
  const mid2 = Math.floor(sorted.length / 2);
  const cycleMedianMs = !sorted.length ? null : sorted.length % 2 ? sorted[mid2] : Math.round((sorted[mid2 - 1] + sorted[mid2]) / 2);
  const readable = done.filter((d) => d.attempts !== null);
  const reviewed = [];
  const reviewUnreadable = [];
  for (const id of m.cards) {
    if (skipped.has(id)) continue;
    if (plan.unreadableReviews?.has(id)) reviewUnreadable.push(id);
    const rounds = plan.reviews?.get(id) ?? [];
    if (rounds.length) reviewed.push(rounds);
  }
  const reworkIds = m.cards.filter((id) => !skipped.has(id) && REWORK_REASONS.includes(plan.cards.get(id)?.added));
  return {
    id: mid,
    done,
    noTimes,
    throughput: done.length,
    cycleMedianMs,
    firstPass: { n: readable.filter((d) => d.attempts === 1).length, of: readable.length },
    reviewFail: { n: reviewed.filter((rounds) => rounds.some((r) => r?.result === "fail")).length, of: reviewed.length },
    reviewUnreadable,
    rework: { n: reworkIds.length, ids: reworkIds },
    aging,
    empty: !done.length && !noTimes.length && !aging.length && !reviewed.length && !reworkIds.length,
  };
}

/** The metric table rows of a flow result for document language `lang`: [{ key, name, meaning, value }]. `value` is plain text. */
export function flowRows(flow, lang) {
  const pick = (k) => FLOW_METRICS[k][lang] ?? FLOW_METRICS[k].en;
  const share = ({ n, of }) => `${n} / ${of}`;
  const oldest = flow.aging[0];
  const values = {
    cycle: flow.cycleMedianMs === null ? "—" : formatSpan(flow.cycleMedianMs),
    throughput: String(flow.throughput),
    firstPass: share(flow.firstPass),
    reviewFail: share(flow.reviewFail),
    rework: String(flow.rework.n),
    aging: oldest ? `${flow.aging.length} · ${oldest.id} ${formatSpan(oldest.ageMs)}` : "0",
  };
  return FLOW_METRIC_ORDER.map((key) => ({ key, ...pick(key), value: values[key] }));
}
