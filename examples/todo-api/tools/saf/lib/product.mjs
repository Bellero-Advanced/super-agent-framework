import { APPROVAL_KINDS } from "./approvals.mjs";
import { scriptCommand } from "./config.mjs";
import { findSection, sections } from "./markdown.mjs";
import { briefOutcome, briefPathAllowed, cardOutcome, cardStatus } from "./plan.mjs";
import { textFor } from "./text.mjs";
import { afterReleaseOf } from "./timegates.mjs";

const COPY = {
  en: {
    title: "Product evidence",
    noBrief: "No brief is configured for this milestone.",
    missing: (file) => `Brief file is missing (${file}).`,
    unreadable: (file) => `Brief file cannot be read (${file}).`,
    invalid: (file) => `Brief path is outside the brief folder or invalid (${file}).`,
    noSignal: (file) => `The brief has no outcome signal (${file}).`,
    measurement: "Measurement",
    fields: { baseline: "Baseline", target: "Target", source: "Source", rule: "Decision rule" },
    unknown: "Unknown",
    ideas: "Promoted ideas",
    owner: (pick, said) => `Owner outcome: ${pick} — “${said}”`,
    picks: { moved: "moved", "not-moved": "not-moved", unclear: "unclear" },
    states: {
      noGate: "No outcome gate is configured.",
      beforeRelease: "Waiting for release.",
      awaiting: "Awaiting the owner's answer.",
    },
    actions: {
      noGate: "Plan an outcome check.",
      beforeRelease: "Collect the baseline before release.",
      awaiting: (watch, approve) => `Run ${watch} to ask for evidence, then record the owner's answer with ${approve}.`,
      moved: "Check what to retain.",
      "not-moved": "Revisit the hypothesis.",
      unclear: "Seek more evidence.",
    },
    ownerWords: "<owner words>",
    next: (action) => `Next action: ${action}`,
  },
  th: {
    title: "หลักฐานผลลัพธ์ของผลิตภัณฑ์",
    noBrief: "ยังไม่ได้กำหนดไฟล์สรุปปัญหาสำหรับ milestone นี้",
    missing: (file) => `ไม่พบไฟล์สรุปปัญหา (${file})`,
    unreadable: (file) => `อ่านไฟล์สรุปปัญหาไม่ได้ (${file})`,
    invalid: (file) => `พาธไฟล์สรุปปัญหาอยู่นอกโฟลเดอร์หรือไม่ถูกต้อง (${file})`,
    noSignal: (file) => `ไฟล์สรุปปัญหาไม่มีสัญญาณผลลัพธ์ (${file})`,
    measurement: "การวัดผล",
    fields: { baseline: "ค่าตั้งต้น", target: "เป้าหมาย", source: "แหล่งหลักฐาน", rule: "เกณฑ์ตัดสินใจ" },
    unknown: "ไม่ทราบ",
    ideas: "ไอเดียที่เลื่อนขั้น",
    owner: (pick, said) => `คำตอบของเจ้าของงาน: ${pick} — “${said}”`,
    picks: { moved: "ผลลัพธ์เปลี่ยนไป", "not-moved": "ผลลัพธ์ไม่เปลี่ยน", unclear: "ยังไม่ชัดเจน" },
    states: {
      noGate: "ยังไม่ได้กำหนดประตูตรวจผลลัพธ์",
      beforeRelease: "กำลังรอการเผยแพร่",
      awaiting: "กำลังรอคำตอบจากเจ้าของงาน",
    },
    actions: {
      noGate: "วางแผนตรวจผลลัพธ์",
      beforeRelease: "เก็บค่าตั้งต้นก่อนเผยแพร่",
      awaiting: (watch, approve) => `รัน ${watch} เพื่อขอหลักฐาน แล้วบันทึกคำตอบของเจ้าของงานด้วย ${approve}`,
      moved: "ตรวจดูว่าสิ่งใดควรเก็บไว้",
      "not-moved": "ทบทวนสมมติฐาน",
      unclear: "หาหลักฐานเพิ่ม",
    },
    ownerWords: "<คำพูดของเจ้าของงาน>",
    next: (action) => `ขั้นตอนถัดไป: ${action}`,
  },
};

const languages = Object.values(COPY);
const MEASUREMENT_HEADINGS = languages.map((copy) => copy.measurement);
const MEASUREMENT_FIELDS = new Map(languages.flatMap((copy) => Object.entries(copy.fields).map(([key, label]) => [label.toLowerCase(), key])));

function measurements(src, copy) {
  const body = findSection(sections(src), MEASUREMENT_HEADINGS);
  if (!body) return [];
  const values = new Map();
  for (const { text, inFence } of body) {
    if (inFence) continue;
    const [, label, value] = text.trim().match(/^(?:(?:[-*+]|\d+[.)])\s+)?([^:]+):\s*(.*)$/) ?? [];
    const key = MEASUREMENT_FIELDS.get(label?.trim().toLowerCase());
    if (key && value && !values.has(key)) values.set(key, value);
  }
  return Object.entries(copy.fields).map(([key, label]) => `${label}: ${values.get(key) ?? copy.unknown}`);
}

function briefEvidence({ files, has, read, isRegularFile }, m, copy, report) {
  const file = m.brief;
  if (!file) return { signal: copy.noBrief, measurements: [] };
  if (!briefPathAllowed(file)) return { signal: copy.invalid(file), measurements: [] };
  if (has ? !has(file) : files && !files.includes(file)) return { signal: copy.missing(file), measurements: [] };
  try {
    if (isRegularFile && !isRegularFile(file)) throw new Error("brief must be a regular file");
    const src = read(file);
    const signal = briefOutcome(src);
    return { signal: signal ? report.outcomeSignal(signal) : copy.noSignal(file), measurements: measurements(src, copy) };
  } catch {
    return { signal: copy.unreadable(file), measurements: [] };
  }
}

function decision(plan, m, copy) {
  const gate = m.gates.some((g) => g.outcome);
  const answer = gate ? (plan.approvals?.targets?.get(m.id) ?? []).filter((a) => a.kind === "outcome").at(-1) : undefined;
  if (answer) return [copy.owner(copy.picks[answer.pick], answer.said), copy.next(copy.actions[answer.pick])];
  const state = !gate ? "noGate" : afterReleaseOf(plan, m).released ? "awaiting" : "beforeRelease";
  const c = (script, args) => scriptCommand(plan.config.stack.packageManager, script, args);
  const next = state === "awaiting" ? copy.actions.awaiting(c("task:watch", m.id), c("task:approve", `${m.id} --outcome ${APPROVAL_KINDS.outcome.picks.join("|")} --said "${copy.ownerWords}"`)) : copy.actions[state];
  return [copy.states[state], copy.next(next)];
}

/** A localized summary with the same facts for both reports. Optional input keeps existing viewer callers working. */
export function productSummary(plan, m, input = {}) {
  const lang = plan.config.people.docLanguage;
  const copy = COPY[lang] ?? COPY.en;
  const t = textFor(lang);
  const readSource = (file) => {
    try {
      return input.files?.includes(file) ? input.read(file) : null;
    } catch {
      return null;
    }
  };
  const briefs = briefEvidence(input, m, copy, t.report);
  const ideas = (plan.ideas?.ideas ?? []).filter((i) => i.status === "promoted" && i.milestone === m.id).map((i) => `${i.id} ${i.title} — ${i.signal}`);
  const discovery = [...new Set([...m.cards, ...(m.sideCards ?? [])])].map((id) => plan.cards.get(id)).filter((c) => c?.kind === "discovery").map((c) => {
    const src = readSource(c.file);
    const outcome = (src && cardOutcome(src)) || t.report.discoveryNoOutcome;
    return t.report.discoveryRow(c.id, c.title, t.status[cardStatus(plan, c.id)], outcome).slice(2);
  });
  return {
    title: copy.title,
    signal: briefs.signal,
    decision: decision(plan, m, copy),
    groups: [
      { title: copy.measurement, items: briefs.measurements },
      { title: copy.ideas, items: ideas },
      { title: t.report.discoveryTitle.replace(/:$/, ""), items: discovery },
    ].filter(({ items }) => items.length),
  };
}
