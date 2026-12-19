import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { currentFileApprovals } from "./approvals.mjs";
import { scriptCommand } from "./config.mjs";

// discovery-decision rules 1–15. Diagnostics carry field names and fixed guidance only.
const text = {
  en: {
    holdDeclaration: "Restore decision_output and verify the discovery again.",
    holdVerify: (verify) => `The current decision needs passing verification. Run ${verify} (restart a passed discovery first).`,
    holdConclusion: (choice) => `The decision is ${choice}. Run a new experiment or drop the build.`,
    holdComma: "Rename the decision file to remove commas, update decision_output, output and touch, then verify again before seeking approval.",
    holdApproval: (approve) => `The current decision needs explicit owner approval. From main, after the owner agrees, run ${approve}.`,
    holdLaneApproval: (file) => `${file} changed in the lane. Undo the lane's approval edit and record the owner's approval from main.`,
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
    marketPaid: "Use a paid experiment to record sales channel evidence.",
    nullableBoolean: "Enter true, false, or null if unknown.",
    marketSource: "Cite an anonymized source for the observed or reported acquisition.",
    marketInteger: "Enter a safe whole number or null if unknown.",
    marketNonnegative: "Enter a safe nonnegative whole number or null if unknown.",
    marketPositive: "Enter a safe positive whole number or null if unknown.",
    marketPayingCustomers: "Record at least one observed new paying customer before choosing build. Otherwise choose iterate or stop.",
    marketKnown: "Measure this input before choosing build. Otherwise choose iterate or stop.",
    marketObserved: "Record observed customer acquisition before choosing build. Otherwise choose iterate or stop.",
    marketSelfService: "Observe customers buying without human selling before choosing build. Otherwise choose iterate or stop.",
    marketContribution: "Contribution per customer must exceed CAC before choosing build. Otherwise choose iterate or stop.",
    labels: {
      seller: "Seller",
      channel: "Sales channel",
      unit: "Monetary unit",
      horizon: "Payback horizon",
      requiresSelfService: "Requires self-service",
      selfService: "Observed self-service",
      evidence: "Channel evidence",
      cash: "Cash spent on acquisition",
      minutes: "Human acquisition minutes",
      hourlyRate: "Loaded hourly rate",
      customers: "New paying customers",
      contribution: "Contribution per customer",
      cac: "CAC",
      segment: "Target segment", pain: "Recurring problem", currentAlternative: "Current alternative",
      use: "Use", payment: "Payment", source: "source", uncertainty: "Uncertainty", contradictions: "Contradictions",
      test: "Experiment", metric: "Metric", paid: "Paid proposal", timebox: "Timebox", stopRule: "Stop rule",
      stopTriggered: "Stop triggered", threshold: "Target", observed: "Observed count", decision: "Decision",
      reason: "Reason", nextStep: "Next step", smallestSlice: "Smallest slice", nonGoals: "Exclusions",
    },
  },
  th: {
    holdDeclaration: "คืนค่า decision_output แล้วตรวจการ์ดสำรวจอีกครั้ง",
    holdVerify: (verify) => `ต้องตรวจผลการตัดสินใจฉบับปัจจุบันให้ผ่าน รัน ${verify} (ถ้าการ์ดสำรวจผ่านแล้ว ให้เริ่มใหม่ด้วย --restart ก่อน)`,
    holdConclusion: (choice) => `ผลการตัดสินใจคือ ${choice} ให้ทดลองใหม่หรือยกเลิกการสร้างฟีเจอร์นี้`,
    holdComma: "เปลี่ยนชื่อไฟล์ผลให้ไม่มีจุลภาค อัปเดต decision_output, output และ touch แล้วตรวจให้ผ่านอีกครั้งก่อนขออนุมัติ",
    holdApproval: (approve) => `ต้องได้รับอนุมัติผลฉบับปัจจุบันจากเจ้าของงาน เมื่อเจ้าของงานตกลง ให้รัน ${approve} จากโฟลเดอร์หลัก`,
    holdLaneApproval: (file) => `${file} ถูกแก้ในเลน ให้คืนไฟล์แล้วบันทึกคำอนุมัติของเจ้าของงานจากโฟลเดอร์หลัก`,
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
    marketPaid: "ใช้การทดลองแบบเก็บเงินเพื่อบันทึกหลักฐานช่องทางการขาย",
    nullableBoolean: "ระบุ true, false หรือ null ถ้ายังไม่ทราบ",
    marketSource: "อ้างแหล่งข้อมูลการหาลูกค้าที่สังเกตหรือได้รับรายงาน โดยไม่ระบุตัวบุคคล",
    marketInteger: "ระบุจำนวนเต็มในช่วงที่ปลอดภัย หรือ null ถ้ายังไม่ทราบ",
    marketNonnegative: "ระบุจำนวนเต็มตั้งแต่ศูนย์ขึ้นไปในช่วงที่ปลอดภัย หรือ null ถ้ายังไม่ทราบ",
    marketPositive: "ระบุจำนวนเต็มบวกในช่วงที่ปลอดภัย หรือ null ถ้ายังไม่ทราบ",
    marketPayingCustomers: "บันทึกลูกค้าใหม่ที่ชำระเงินจริงอย่างน้อยหนึ่งรายก่อนเลือก build หากยังไม่มีให้เลือก iterate หรือ stop",
    marketKnown: "วัดค่านี้ก่อนเลือก build หากยังไม่ทราบให้เลือก iterate หรือ stop",
    marketObserved: "บันทึกหลักฐานการได้ลูกค้าจริงก่อนเลือก build หากยังไม่มีให้เลือก iterate หรือ stop",
    marketSelfService: "ทดสอบว่าลูกค้าซื้อเองได้ก่อนเลือก build หากยังไม่ได้ให้เลือก iterate หรือ stop",
    marketContribution: "กำไรส่วนเกินต่อลูกค้าต้องสูงกว่าต้นทุนการได้ลูกค้า (CAC) ก่อนเลือก build มิฉะนั้นให้เลือก iterate หรือ stop",
    labels: {
      seller: "ผู้รับผิดชอบการขาย",
      channel: "ช่องทางการขาย",
      unit: "หน่วยเงิน",
      horizon: "ระยะคืนทุน",
      requiresSelfService: "ต้องให้ลูกค้าซื้อเอง",
      selfService: "ลูกค้าซื้อเองได้จริง",
      evidence: "หลักฐานช่องทางการขาย",
      cash: "เงินสดที่ใช้หาลูกค้า",
      minutes: "เวลาหาลูกค้า (นาที)",
      hourlyRate: "ต้นทุนแรงงานต่อชั่วโมง",
      customers: "ลูกค้าใหม่ที่ชำระเงิน",
      contribution: "กำไรส่วนเกินต่อลูกค้า",
      cac: "CAC",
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

const MARKET_DETAILS = ["seller", "channel", "unit", "horizon"];
const MARKET_FIELDS = {
  cash: [0, "marketNonnegative"],
  minutes: [0, "marketNonnegative"],
  hourlyRate: [1, "marketPositive"],
  customers: [0, "marketNonnegative"],
  contribution: [Number.MIN_SAFE_INTEGER, "marketInteger"],
};

function checkSignal(signal, field, sourceProblem, require) {
  require(object(signal), field, "object");
  if (!object(signal)) return;
  require(STATUSES.includes(signal.status), `${field}.status`, "status");
  require(specific(signal.note), `${field}.note`, "specific");
  if (signal.status === "observed" || signal.status === "reported") {
    require(specific(signal.source), `${field}.source`, sourceProblem);
  }
}

function marketShape(market, exp, require) {
  require(exp?.paid === true, "experiment.paid", "marketPaid");
  require(object(market), "goToMarket", "object");
  if (!object(market)) return;
  for (const field of MARKET_DETAILS) require(specific(market[field]), `goToMarket.${field}`, "specific");
  require(typeof market.requiresSelfService === "boolean", "goToMarket.requiresSelfService", "boolean");
  require(market.selfService === null || typeof market.selfService === "boolean", "goToMarket.selfService", "nullableBoolean");
  checkSignal(market.evidence, "goToMarket.evidence", "marketSource", require);
  for (const [field, [minimum, problem]] of Object.entries(MARKET_FIELDS)) {
    const value = market[field];
    require(value === null || (Number.isSafeInteger(value) && value >= minimum), `goToMarket.${field}`, problem);
  }
}

// Use a rational value so neither rounding nor integer overflow affects eligibility.
function acquisitionCost({ cash, minutes, hourlyRate, customers }) {
  if ([cash, minutes, hourlyRate, customers].includes(null) || customers === 0) return null;
  return {
    numerator: BigInt(cash) * 60n + BigInt(minutes) * BigInt(hourlyRate),
    denominator: 60n * BigInt(customers),
  };
}

function checkMarketBuild(market, require) {
  require(market.evidence.status === "observed", "goToMarket.evidence.status", "marketObserved");
  require(market.selfService !== null, "goToMarket.selfService", "marketKnown");
  if (market.requiresSelfService && market.selfService !== null) {
    require(market.selfService, "goToMarket.selfService", "marketSelfService");
  }
  for (const field of Object.keys(MARKET_FIELDS)) {
    if (field !== "customers") require(market[field] !== null, `goToMarket.${field}`, "marketKnown");
  }
  require(market.customers > 0, "goToMarket.customers", "marketPayingCustomers");
  const cost = acquisitionCost(market);
  if (cost && market.contribution !== null) {
    require(BigInt(market.contribution) * cost.denominator > cost.numerator, "goToMarket.contribution", "marketContribution");
  }
}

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
  for (const name of ["use", "payment"]) checkSignal(doc[name], name, `${name}Source`, require);
  const hasMarket = Object.hasOwn(doc, "goToMarket");
  if (hasMarket) marketShape(doc.goToMarket, exp, require);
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
    if (hasMarket) checkMarketBuild(doc.goToMarket, require);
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

// Keep prior opt-ins visible when the declaration is removed or verification is restarted.
export const previouslyOptedIn = (evidence) => evidence?.decisionRecorded === true || evidence?.verified?.decision !== undefined;
export const optedInDiscovery = (card, evidence) => card?.decisionOutput !== undefined || previouslyOptedIn(evidence);

/** Rules 8–10: first unsatisfied decision among the nearest discoveries on the build's dependency branches. */
export function discoveryHold(plan, card) {
  if (card.kind !== "build") return null;
  const { config, root, cards, evidence, approvals } = plan;
  const lang = config.people.docLanguage;
  const t = discoveryText(lang);
  const command = (name, args) => scriptCommand(config.stack.packageManager, name, args);
  const visited = new Set([card.id]);
  const queue = [...card.depends];
  let current;
  for (const id of queue) {
    if (visited.has(id)) continue;
    visited.add(id);
    const dependency = cards.get(id);
    if (!dependency) continue;
    const ev = evidence.get(id);
    if (!optedInDiscovery(dependency, ev)) {
      if (dependency.kind === "build") queue.push(...dependency.depends);
      continue;
    }
    const path = dependency.decisionOutput;
    if (!path) return `${id} · ${t.holdDeclaration}`;
    const verify = command("task:verify", id);
    if (ev?.status !== "done" || ev.verified?.pass !== true) return `${id} · ${t.holdVerify(verify)}`;
    const checked = readDiscoveryDecision(root, dependency);
    if (checked.errors.length) return `${id} · ${discoveryErrorLine(checked.errors[0], lang)} ${t.holdVerify(verify)}`;
    if (checked.decision.path !== ev.verified.decision?.path || checked.decision.sha256 !== ev.verified.decision.sha256) {
      return `${id} · ${t.holdVerify(verify)}`;
    }
    const choice = checked.document.decision;
    if (choice !== "build") return `${id} · ${t.holdConclusion(choice)}`;
    current ??= currentFileApprovals(approvals);
    const approval = current.get(path);
    const record = approval?.target === id ? approvals.targets.get(id)?.[approval.n - 1] : null;
    if (record?.pick !== "build" || !record.said.trim() || approval.sha256 !== checked.decision.sha256) {
      if (path.includes(",")) return `${id} · ${t.holdComma}`;
      const shownPath = /[$`%!]/u.test(path) ? "<decision-file>" : path;
      const approve = command("task:approve", `${id} --files "${shownPath}" --pick build --said "<owner words>"`);
      return `${id} · ${t.holdApproval(approve)}`;
    }
  }
  return null;
}

export const discoveryErrorLine = (error, lang) => `${error.field} · ${discoveryText(lang)[error.problem]}`;

// JSON text can contain terminal escape sequences. Keep the printed summary to plain lines.
const plain = (s) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");

function formatAcquisitionCost(cost) {
  if (!cost) return null;
  const { numerator, denominator } = cost;
  const scale = 1000n;
  const scaled = numerator * scale / denominator;
  const whole = scaled / scale;
  const fraction = (scaled % scale).toString().padStart(3, "0").replace(/0+$/u, "");
  const approx = numerator * scale % denominator === 0n ? "" : "≈";
  return `${approx}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function discoveryLines(doc, lang) {
  const t = discoveryText(lang);
  const exp = doc.experiment;
  const line = (key, value) => `${t.labels[key]} · ${plain(String(value))}`;
  const signal = (key, { status, note, source } = doc[key]) => {
    const reference = specific(source) ? ` (${t.labels.source} · ${source})` : "";
    return line(key, `${status} — ${note}${reference}`);
  };
  const market = doc.goToMarket;
  const boolean = (value) => value === null ? t.unknownCount : value ? t.yes : t.no;
  const marketLines = market ? [
    ...MARKET_DETAILS.map((key) => line(key, market[key])),
    line("requiresSelfService", boolean(market.requiresSelfService)),
    line("selfService", boolean(market.selfService)),
    signal("evidence", market.evidence),
    ...Object.keys(MARKET_FIELDS).map((key) => line(key, market[key] ?? t.unknownCount)),
    line("cac", formatAcquisitionCost(acquisitionCost(market)) ?? t.unknownCount),
  ] : [];
  return [
    ...DETAILS.slice(0, 3).map((key) => line(key, doc[key])),
    signal("use"), signal("payment"),
    line("uncertainty", doc.uncertainty), line("contradictions", doc.contradictions),
    ...EXPERIMENT_TEXT.map((key) => line(key, exp[key])),
    line("paid", exp.paid ? t.yes : t.no),
    line("threshold", exp.threshold), line("observed", exp.observed ?? t.unknownCount),
    line("stopTriggered", exp.stopTriggered ? t.yes : t.no),
    ...marketLines,
    ...["decision", "reason", "nextStep", "smallestSlice", "nonGoals"].map((key) => line(key, doc[key])),
  ];
}
