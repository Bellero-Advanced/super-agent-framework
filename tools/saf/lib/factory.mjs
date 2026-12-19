import { REWORK_REASONS } from "./flow.mjs";
import { REVIEW_KINDS } from "./reviews.mjs";

const CHECKS = {
  "spec-mismatch": {
    action: "compare-rule-with-entry-point",
    en: "Compare the cited spec rule with behavior at the normal entry point.",
    th: "เทียบข้อกำหนดที่อ้างถึงกับพฤติกรรมเมื่อเรียกใช้งานตามปกติ",
  },
  "missing-test": {
    action: "map-scenario-to-failing-test",
    en: "Map the uncovered acceptance scenario to a named test and confirm it fails before the fix.",
    th: "จับคู่เกณฑ์ยอมรับที่ยังขาดกับชื่อเทสต์ แล้วตรวจว่าเทสต์ไม่ผ่านก่อนแก้",
  },
  "out-of-scope": {
    action: "compare-diff-with-card-scope",
    en: "Compare each changed file and behavior with the card's scope and touch list.",
    th: "เทียบไฟล์และพฤติกรรมที่เปลี่ยนกับขอบเขตและรายการไฟล์ที่การ์ดอนุญาตให้แก้",
  },
  docs: {
    action: "run-documented-example",
    en: "Run the documented example from a clean checkout and compare the output with the instructions.",
    th: "รันตัวอย่างในเอกสารจากสำเนาที่ไม่มีการแก้ไข แล้วเทียบผลกับคำแนะนำ",
  },
  framework: {
    action: "reproduce-saf-command",
    en: "Run the SAF command again in a small local fixture and compare the result with the expected workflow.",
    th: "รันคำสั่ง SAF ซ้ำในโปรเจกต์ทดสอบขนาดเล็ก แล้วเทียบผลกับลำดับงานที่คาดไว้",
  },
  ux: {
    action: "check-ux-state-again",
    en: "Open the affected screen state and repeat the cited UX check against the approved option if one exists.",
    th: "เปิดหน้าจอในสถานะที่พบปัญหาแล้วตรวจ UX ตามข้อทักท้วงซ้ำ โดยเทียบกับตัวเลือกที่อนุมัติไว้ถ้ามี",
  },
};

const UNKNOWN_CHECK = {
  action: "recheck-recorded-finding",
  en: "Read the recorded finding and repeat the check it describes.",
  th: "อ่านข้อทักท้วงที่บันทึกไว้แล้วตรวจซ้ำตามขั้นตอนที่ระบุ",
};

const checkFor = (kind) => Object.hasOwn(REVIEW_KINDS, kind) ? (CHECKS[kind] ?? UNKNOWN_CHECK) : UNKNOWN_CHECK;

const TEXT = {
  en: {
    title: "Review history",
    totals: {
      cards: "Listed cards",
      reviewedCards: "Reviewed cards",
      failedCards: "Cards with failed rounds",
      rounds: "Review rounds",
      failedRounds: "Failed rounds",
      recurringCards: "Cards with recurring findings",
      addedReworkCards: "Added rework cards",
    },
    rework: "Added rework counts extra cards marked review-bounce or fix. Failed rounds count review attempts within a card.",
    noReviews: "Cards without reviews",
    unreadable: "Review counts are incomplete. Unreadable histories",
    empty: "No recurring findings in the readable histories.",
    card: "failed rounds",
    round: "rounds",
    usage: "Usage: node tools/saf/bin/factory.mjs <M> [--json]",
    unknown: "Unknown milestone",
  },
  th: {
    title: "ประวัติการรีวิว",
    totals: {
      cards: "การ์ดในไมล์สโตน",
      reviewedCards: "การ์ดที่มีประวัติรีวิว",
      failedCards: "การ์ดที่มีรอบรีวิวไม่ผ่าน",
      rounds: "รอบรีวิวทั้งหมด",
      failedRounds: "รอบรีวิวที่ไม่ผ่าน",
      recurringCards: "การ์ดที่มีข้อทักท้วงซ้ำ",
      addedReworkCards: "การ์ดแก้งานที่เพิ่ม",
    },
    rework: "การ์ดแก้งานที่เพิ่มนับการ์ดใหม่ที่ระบุ review-bounce หรือ fix ส่วนรอบรีวิวที่ไม่ผ่านนับการรีวิวภายในการ์ดเดิม",
    noReviews: "การ์ดที่ไม่มีประวัติรีวิว",
    unreadable: "ยอดรีวิวยังไม่ครบ ประวัติที่อ่านไม่ได้",
    empty: "ไม่พบข้อทักท้วงซ้ำในประวัติที่อ่านได้",
    card: "รอบรีวิวที่ไม่ผ่าน",
    round: "รอบ",
    usage: "วิธีใช้: node tools/saf/bin/factory.mjs <M> [--json]",
    unknown: "ไม่พบไมล์สโตน",
  },
};

export const factoryText = (lang) => lang === "th" ? TEXT.th : TEXT.en;

/** Rules 2–4 of docs/specs/factory-review.md use listed cards and readable rounds only. */
export function analyzeFactory(plan, mid) {
  const milestone = plan.milestones.find((m) => m.id === mid);
  if (!milestone) return null;

  const ids = [...new Set(milestone.cards)];
  const totals = {
    cards: ids.length,
    reviewedCards: 0,
    failedCards: 0,
    rounds: 0,
    failedRounds: 0,
    recurringCards: 0,
    addedReworkCards: ids.filter((id) => REWORK_REASONS.includes(plan.cards.get(id)?.added)).length,
  };
  const affectedCards = [];
  const noReviews = [];
  const unreadableReviews = [];

  for (const id of ids) {
    if (plan.unreadableReviews.has(id)) {
      unreadableReviews.push(id);
      continue;
    }
    const rounds = plan.reviews.get(id) ?? [];
    if (!rounds.length) {
      noReviews.push(id);
      continue;
    }
    totals.reviewedCards++;
    totals.rounds += rounds.length;

    const failed = rounds.filter((r) => r.result === "fail");
    if (!failed.length) continue;

    const roundsByKind = new Map();
    for (const round of failed) {
      for (const kind of new Set(round.kinds.filter((value) => typeof value === "string"))) {
        if (!roundsByKind.has(kind)) roundsByKind.set(kind, []);
        roundsByKind.get(kind).push(round.round);
      }
    }
    const recurring = [];
    for (const [kind, numbers] of roundsByKind) {
      if (numbers.length < 2) continue;
      recurring.push({ kind, count: numbers.length, rounds: numbers, action: checkFor(kind).action });
    }
    affectedCards.push({ id, failedRounds: failed.length, recurring });
    totals.failedCards++;
    totals.failedRounds += failed.length;
    if (recurring.length) totals.recurringCards++;
  }
  return { milestone: mid, totals, affectedCards, noReviews, unreadableReviews, incomplete: unreadableReviews.length > 0 };
}

export function factoryLines(report, lang) {
  const t = factoryText(lang);
  const lines = [`${t.title} ${report.milestone}`];
  for (const [key, label] of Object.entries(t.totals)) lines.push(`${label}: ${report.totals[key]}`);
  lines.push("", t.rework);
  if (report.noReviews.length) lines.push(`${t.noReviews}: ${report.noReviews.join(", ")}`);
  if (report.incomplete) lines.push(`${t.unreadable}: ${report.unreadableReviews.join(", ")}`);
  if (!report.totals.recurringCards) lines.push(t.empty);
  for (const card of report.affectedCards) {
    lines.push("", `${card.id} · ${t.card}: ${card.failedRounds}`);
    for (const finding of card.recurring) {
      const check = checkFor(finding.kind);
      const kind = Object.hasOwn(REVIEW_KINDS, finding.kind) ? finding.kind : JSON.stringify(finding.kind);
      lines.push(`- ${kind} · ${finding.count} (${t.round} ${finding.rounds.join(", ")}) · ${finding.action}: ${check[lang] ?? check.en}`);
    }
  }
  return lines;
}
