import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

// discovery-decision rules 1–7. Diagnostics carry field names and fixed guidance only.
const text = {
  en: {
    usage: "Run node tools/saf/bin/discovery.mjs <discovery-id>.",
    unknown: "Use the ID of a card in docs/plan/tasks/.",
    project: "Check saf.config.json and the project plan, then rerun the checker from the project folder.",
    kind: "Add decision_output only to a kind: discovery card.",
    optIn: "To check a decision, add decision_output and list the same file in output and touch.",
    path: "Use a literal project-relative JSON path under docs/discovery/.",
    lists: "List the exact decision_output path in both output and touch.",
    changed: "Restore the original discovery declaration and verify again.",
    link: "Replace the symbolic link with a real directory or file inside the project.",
    regular: "Use a regular file inside real project directories.",
    missing: "Write the decision JSON at decision_output.",
    unreadable: "Make the decision file readable and run the check again.",
    json: "Save one valid JSON object in UTF-8.",
    object: "Provide a JSON object.",
    specific: "Enter specific text in place of the blank or template value.",
    status: "Choose observed, reported, or unknown.",
    useSource: "Cite an anonymized source for the observed or reported use.",
    paymentSource: "Cite an anonymized source for the observed or reported payment.",
    threshold: "Set the target to a positive whole number.",
    observed: "Enter a nonnegative whole number or null if the result is unknown.",
    boolean: "Set this field to true or false.",
    choice: "Choose build, iterate, or stop.",
    stopped: "Choose stop after the stop rule was triggered.",
    useBuild: "Record evidence of actual use before choosing build. Otherwise choose iterate or stop.",
    paymentBuild: "A paid build needs a completed payment or binding paid commitment. Choose iterate to test payment, or stop.",
    reached: "Reach the target before choosing build. Otherwise choose iterate or stop.",
    outcome: "Start the Outcome line with the same decision word as the JSON. For stop, you can also use “do not build”.",
    unknownCount: "unknown",
    yes: "yes",
    no: "no",
    labels: {
      segment: "Target segment", pain: "Recurring problem", currentAlternative: "Current alternative",
      use: "Use", payment: "Payment", source: "source", uncertainty: "Uncertainty", contradictions: "Contradictions",
      test: "Experiment", metric: "Metric", paid: "Paid proposal", timebox: "Timebox", stopRule: "Stop rule",
      stopTriggered: "Stop triggered", threshold: "Target", observed: "Observed count", decision: "Decision",
      reason: "Reason", nextStep: "Next step", smallestSlice: "Smallest slice", nonGoals: "Exclusions",
    },
  },
  th: {
    usage: "ใช้คำสั่ง node tools/saf/bin/discovery.mjs <รหัสการ์ด discovery>",
    unknown: "ใช้รหัสการ์ดที่อยู่ใน docs/plan/tasks/",
    project: "ตรวจ saf.config.json และแผนงาน แล้วรันคำสั่งนี้อีกครั้งจากโฟลเดอร์โปรเจกต์",
    kind: "เพิ่ม decision_output ได้เฉพาะในการ์ด kind: discovery",
    optIn: "เพิ่ม decision_output แล้วระบุไฟล์เดียวกันใน output และ touch เพื่อใช้ตัวตรวจผล",
    path: "ระบุพาธไฟล์ JSON ใต้ docs/discovery/ โดยเริ่มจากโฟลเดอร์โปรเจกต์และใช้ชื่อไฟล์ตรง ๆ",
    lists: "ระบุพาธเดียวกับ decision_output ทั้งใน output และ touch",
    changed: "คืนค่าข้อมูลประกาศของการ์ดสำรวจให้เหมือนก่อน verify แล้วตรวจอีกครั้ง",
    link: "แทนที่ลิงก์ด้วยโฟลเดอร์หรือไฟล์จริงภายในโปรเจกต์",
    regular: "ใช้ไฟล์ปกติในโฟลเดอร์จริงภายในโปรเจกต์",
    missing: "เขียนผลการตัดสินใจเป็น JSON ตามพาธใน decision_output",
    unreadable: "แก้ให้ไฟล์ผลการตัดสินใจอ่านได้ แล้วตรวจอีกครั้ง",
    json: "บันทึกเป็นออบเจ็กต์ JSON ที่ถูกต้องหนึ่งรายการด้วย UTF-8",
    object: "ระบุข้อมูลเป็นออบเจ็กต์ JSON",
    specific: "แทนช่องว่างหรือข้อความตัวอย่างด้วยรายละเอียดจริง",
    status: "เลือก observed, reported หรือ unknown",
    useSource: "อ้างแหล่งข้อมูลการใช้งานที่สังเกตหรือได้รับรายงาน โดยไม่ระบุตัวบุคคล",
    paymentSource: "อ้างแหล่งข้อมูลการชำระเงินที่สังเกตหรือได้รับรายงาน โดยไม่ระบุตัวบุคคล",
    threshold: "ตั้งเป้าเป็นจำนวนเต็มบวก",
    observed: "ใส่จำนวนเต็มตั้งแต่ศูนย์ขึ้นไป หรือ null ถ้ายังไม่ทราบผล",
    boolean: "ระบุ true หรือ false",
    choice: "เลือก build, iterate หรือ stop",
    stopped: "เลือก stop เมื่อเข้าเงื่อนไขหยุด",
    useBuild: "บันทึกหลักฐานการใช้งานจริงก่อนเลือก build หากยังไม่มี ให้เลือก iterate หรือ stop",
    paymentBuild: "งานแบบเก็บเงินต้องมีการชำระเงินแล้วหรือมีข้อตกลงชำระเงินที่มีผลผูกพัน เลือก iterate เพื่อทดสอบการจ่ายเงิน หรือเลือก stop",
    reached: "ผลต้องถึงเป้าก่อนเลือก build หากยังไม่ถึง ให้เลือก iterate หรือ stop",
    outcome: "ขึ้นต้นบรรทัดผลที่ได้ด้วยคำตัดสินเดียวกับใน JSON ถ้าผลเป็น stop จะใช้ do not build ก็ได้",
    unknownCount: "ยังไม่ทราบ",
    yes: "ใช่",
    no: "ไม่ใช่",
    labels: {
      segment: "กลุ่มเป้าหมาย", pain: "ปัญหาที่เกิดซ้ำ", currentAlternative: "วิธีที่ใช้อยู่",
      use: "การใช้งาน", payment: "การชำระเงิน", source: "แหล่งข้อมูล", uncertainty: "สิ่งที่ยังไม่แน่ใจ", contradictions: "ข้อมูลที่ขัดกัน",
      test: "การทดลอง", metric: "ตัวชี้วัด", paid: "ข้อเสนอแบบเก็บเงิน", timebox: "เวลาทดลอง", stopRule: "เงื่อนไขหยุด",
      stopTriggered: "เข้าเงื่อนไขหยุด", threshold: "เป้าหมาย", observed: "จำนวนที่พบจริง", decision: "ผลการตัดสินใจ",
      reason: "เหตุผล", nextStep: "ขั้นตอนต่อไป", smallestSlice: "ขอบเขตงานที่เล็กที่สุด", nonGoals: "สิ่งที่ไม่รวม",
    },
  },
};

export const discoveryText = (lang) => text[lang] ?? text.en;
const pathError = (problem) => ({ field: "decision_output", problem });
const unsafeChars = /[\\:*?"<>|[\]{}\u0000-\u001f\u007f]/u;
const unsafePart = (part) => !part || /[. ]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part);

/** Rule 1: structural checks are also used by the plan, which need not have the result yet. */
export function decisionDeclarationError(card) {
  const path = card.decisionOutput;
  if (path === undefined) return null;
  if (card.kind !== "discovery") return pathError("kind");
  if (typeof path !== "string" || !path.startsWith("docs/discovery/") || !path.endsWith(".json") ||
      unsafeChars.test(path) || path.split("/").some(unsafePart) ||
      path.endsWith("/.json")) return pathError("path");
  if (!card.output.includes(path) || !card.touch.includes(path)) return pathError("lists");
  return null;
}

/** Walk without following a link, including links in parent directories. No file content is read. */
export function decisionPathError(root, path) {
  let at = root;
  const parts = path.split("/");
  if (unsafeChars.test(path) || parts.some(unsafePart)) return pathError("outside");
  for (const [index, part] of parts.entries()) {
    at = join(at, part);
    try {
      const st = lstatSync(at);
      if (st.isSymbolicLink()) return pathError("link");
      if (index + 1 === parts.length ? !st.isFile() : !st.isDirectory()) return pathError("regular");
    } catch (error) {
      return pathError(error.code === "ENOENT" ? "missing" : "unreadable");
    }
  }
  return null;
}

const DETAILS = ["segment", "pain", "currentAlternative", "uncertainty", "contradictions", "smallestSlice", "nonGoals", "reason", "nextStep"];
const EXPERIMENT_TEXT = ["test", "metric", "timebox", "stopRule"];
const STATUSES = ["observed", "reported", "unknown"];
const DECISIONS = ["build", "iterate", "stop"];
const placeholder = /^(?:\.{2,}|…+|[-–—?]+|\[[^\]]+\]|<[^>]+>|\{\{.+\}\}|(?:TODO|TBD|TBC|placeholder|fill (?:in|me)|ใส่ข้อมูล|กรอกข้อมูล)(?:[\s:.].*)?)$/iu;
const embeddedPlaceholder = /\{\{[^{}]+\}\}|<[ \t]*(?:\p{L}[\p{L}\p{M}\p{N}_. \t-]*|…+|\.{2,})[ \t]*>/u;
const specific = (v) => typeof v === "string" && Boolean(v.trim()) && !placeholder.test(v.trim()) && !embeddedPlaceholder.test(v);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function fieldErrors(doc, outcome) {
  if (!object(doc)) return [{ field: "JSON", problem: "object" }];
  const errors = [];
  const require = (ok, field, problem) => { if (!ok) errors.push({ field, problem }); };
  for (const name of DETAILS) require(specific(doc[name]), name, "specific");
  const exp = doc.experiment;
  require(object(exp), "experiment", "object");
  if (object(exp)) {
    for (const name of EXPERIMENT_TEXT) require(specific(exp[name]), `experiment.${name}`, "specific");
    for (const name of ["paid", "stopTriggered"]) require(typeof exp[name] === "boolean", `experiment.${name}`, "boolean");
    require(Number.isSafeInteger(exp.threshold) && exp.threshold > 0, "experiment.threshold", "threshold");
    require(exp.observed === null || (Number.isSafeInteger(exp.observed) && exp.observed >= 0), "experiment.observed", "observed");
  }
  for (const name of ["use", "payment"]) {
    const signal = doc[name];
    require(object(signal), name, "object");
    if (!object(signal)) continue;
    require(STATUSES.includes(signal.status), `${name}.status`, "status");
    require(specific(signal.note), `${name}.note`, "specific");
    if (signal.status === "observed" || signal.status === "reported") {
      require(specific(signal.source), `${name}.source`, `${name}Source`);
    }
  }
  require(DECISIONS.includes(doc.decision), "decision", "choice");
  if (outcome && DECISIONS.includes(doc.decision)) {
    const leading = /^(do not build|build|iterate|stop)(?![\p{L}\p{N}_])/iu.exec(outcome)?.[1].toLowerCase();
    require((leading === "do not build" ? "stop" : leading) === doc.decision, "Outcome", "outcome");
  }
  if (errors.length) return errors;
  require(!exp.stopTriggered || doc.decision === "stop", "decision", "stopped");
  if (doc.decision === "build") {
    require(doc.use.status === "observed", "use.status", "useBuild");
    require(!exp.paid || doc.payment.status === "observed", "payment.status", "paymentBuild");
    require(exp.observed !== null && exp.observed >= exp.threshold, "experiment.observed", "reached");
  }
  return errors;
}

// Read either an opted-in decision or one of its sibling outputs without following links.
export function readDiscoveryOutput(root, path) {
  const error = decisionPathError(root, path);
  if (error) return { error };
  let fd;
  try {
    fd = openSync(join(root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    if (!fstatSync(fd).isFile()) return { error: pathError("regular") };
    return { bytes: readFileSync(fd) };
  } catch {
    return { error: pathError("unreadable") };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Rules 1–7: local, shared check. A successful digest always describes the exact bytes parsed. */
export function readDiscoveryDecision(root, card) {
  const path = card.decisionOutput;
  if (path === undefined) return { errors: [] };
  const error = decisionDeclarationError(card);
  if (error) return { errors: [error] };
  const { error: readError, bytes } = readDiscoveryOutput(root, path);
  if (readError) return { errors: [readError] };
  let document;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { errors: [{ field: "JSON", problem: "json" }] };
  }
  const errors = fieldErrors(document, card.outcome);
  if (errors.length) return { errors };
  return { errors, document, decision: { path, sha256: createHash("sha256").update(bytes).digest("hex") } };
}

export const discoveryErrorLine = (error, lang) => `${error.field} · ${discoveryText(lang)[error.problem]}`;

// JSON text can contain terminal escape sequences. Keep the printed summary to plain lines.
const plain = (s) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");

export function discoveryLines(doc, lang) {
  const t = discoveryText(lang);
  const exp = doc.experiment;
  const line = (key, value) => `${t.labels[key]} · ${plain(String(value))}`;
  const signal = (key) => {
    const { status, note, source } = doc[key];
    const reference = specific(source) ? ` (${t.labels.source} · ${source})` : "";
    return line(key, `${status} — ${note}${reference}`);
  };
  return [
    ...DETAILS.slice(0, 3).map((key) => line(key, doc[key])),
    signal("use"), signal("payment"),
    line("uncertainty", doc.uncertainty), line("contradictions", doc.contradictions),
    ...EXPERIMENT_TEXT.map((key) => line(key, exp[key])),
    line("paid", exp.paid ? t.yes : t.no),
    line("threshold", exp.threshold), line("observed", exp.observed ?? t.unknownCount),
    line("stopTriggered", exp.stopTriggered ? t.yes : t.no),
    ...["decision", "reason", "nextStep", "smallestSlice", "nonGoals"].map((key) => line(key, doc[key])),
  ];
}
