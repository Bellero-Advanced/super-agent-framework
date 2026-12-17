import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { budgetOf } from "./budget.mjs";
import { resolveCommit } from "./git.mjs";
import { EVIDENCE_DIR, loadPlan } from "./plan.mjs";
import { SECRET_PATTERNS } from "./secrets.mjs";

/**
 * Owner approvals — docs/specs/owner-approvals.md (D-024). The owner's words and pick, plus the sha256 of every approved
 * file, are appended to docs/plan/evidence/approvals/<target>.json by `task:approve`. Nothing here commits.
 * Errors are `ApprovalError`s (the CLI turns them into a refusal, exit 1). It imports `plan.mjs` (which imports it back) and
 * uses it only inside functions, never at load time.
 */

export class ApprovalError extends Error {}

/** Kinds of an approval: `target` = what the target must be, `picks` = the allowed values (none = free). Data, shown in usage and errors. */
export const APPROVAL_KINDS = {
  files: { target: "any", picks: null, text: "binds the current bytes of each listed file" },
  slice: { target: "milestone", picks: null, text: "the owner has seen the milestone's slice gate" },
  budget: { target: "milestone", picks: ["continue", "cut", "split"], text: "the owner's answer when the card budget asks" },
  stop: { target: "card", picks: ["more", "accept", "defer", "cut"], text: "the owner's answer when a card's reviews stopped" },
  outcome: { target: "milestone", picks: ["moved", "not-moved", "unclear"], text: "the owner's answer on whether the outcome moved (time-gates rule 4)" },
};
export const APPROVAL_LIMITS = { said: 300, pick: 100 };

const SEPARATOR = " · ";
const SHA256 = /^[0-9a-f]{64}$/;

export const approvalsPath = (target) => `${EVIDENCE_DIR}/approvals/${target}.json`;
export const approvalsDir = () => `${EVIDENCE_DIR}/approvals`;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Records from the text of an approvals file (rule 7 shape). → { ok: true, records } or { ok: false, file, why }. */
export function parseApprovals(text, target) {
  const file = approvalsPath(target);
  try {
    const data = JSON.parse(text);
    const str = (v) => typeof v === "string";
    const clean = (v) => !/[\u0000-\u001f\u007f]/.test(v);
    const good =
      data?.target === target &&
      Array.isArray(data.records) &&
      data.records.every(
        (r, i) =>
          r &&
          r.n === i + 1 &&
          str(r.at) &&
          Object.hasOwn(APPROVAL_KINDS, r.kind) &&
          str(r.said) &&
          str(r.head) &&
          clean(r.at) &&
          clean(r.said) &&
          (r.pick === undefined || (str(r.pick) && clean(r.pick))) &&
          (r.kind !== "slice" || (str(r.gate) && clean(r.gate))) &&
          (r.kind !== "outcome" || APPROVAL_KINDS.outcome.picks.includes(r.pick)) &&
          (r.seen === undefined || (Number.isInteger(r.seen) && r.seen >= 0)) &&
          (r.kind !== "files" || (r.files && typeof r.files === "object" && Object.entries(r.files).every(([p, h]) => pathProblem(p) === null && clean(p) && SHA256.test(h)))),
      );
    return good ? { ok: true, file, records: data.records } : { ok: false, file, why: "not a list of approval records for this target" };
  } catch {
    return { ok: false, file, why: "JSON is not readable" };
  }
}

/** Every approvals file of the folder: { targets: Map<target, records>, issues: string[] } (no folder = none). */
export function readApprovals(root) {
  const targets = new Map();
  const issues = [];
  const dir = join(root, approvalsDir());
  if (existsSync(dir)) {
    const names = readdirSafe(dir).filter((e) => e.isFile() && e.name.endsWith(".json") && !e.name.startsWith("_")).map((e) => e.name).sort();
    for (const name of names) {
      const target = name.slice(0, -".json".length);
      const got = parseApprovals(readFileSync(join(dir, name), "utf8"), target);
      if (got.ok) targets.set(target, got.records);
      else issues.push(`${got.file}: ${got.why}`);
    }
  }
  return { targets, issues };
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** The newest pick of one kind for a target (budget and stop answers, the gate of a slice), or null. */
export function latestPick(approvals, target, kind) {
  const records = (approvals.targets.get(target) ?? []).filter((r) => r.kind === kind);
  const last = records[records.length - 1];
  return last ? { n: last.n, at: last.at, pick: last.pick ?? null, gate: last.gate ?? null, said: last.said } : null;
}

/** The current approval of each file (rule 7): path → { target, n, at, said, sha256 } — the newest `files` record naming it. */
export function currentFileApprovals(approvals) {
  const out = new Map();
  const rows = [];
  for (const [target, records] of [...approvals.targets].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    for (const r of records) if (r.kind === "files") rows.push({ target, r });
  }
  rows.sort((a, b) => (a.r.at < b.r.at ? -1 : a.r.at > b.r.at ? 1 : 0)); // stable: equal times keep target/number order
  for (const { target, r } of rows) for (const [path, hash] of Object.entries(r.files)) out.set(path, { target, n: r.n, at: r.at, said: r.said, sha256: hash });
  return out;
}

/** Text of an owner's words or pick, or the reason it is refused (rule 2). */
function wordsProblem(flag, value, limit) {
  if (typeof value !== "string" || !value.trim()) return `${flag} is required`;
  if (/[\u0000-\u001f\u007f]/.test(value)) return `${flag} must be one line without control characters`;
  if (value.includes(SEPARATOR)) return `${flag} must not contain "${SEPARATOR}"`;
  if (value.length > limit) return `${flag} is ${value.length} characters — at most ${limit}`;
  const hit = SECRET_PATTERNS.find(([, re]) => re.test(value));
  if (hit) return `${flag} looks like a secret (${hit[0]}) — never put a secret value in an approval`;
  return null;
}

/** The path as a list of parts, or the reason it is refused (rule 3). */
function pathProblem(p) {
  if (!p) return "an empty path";
  if (p.includes("\\") || /^[A-Za-z]:/.test(p) || p.startsWith("/")) return `"${p}" must be relative to the project root and use /`;
  const parts = p.split("/");
  if (parts.some((x) => x === "..")) return `"${p}" must not contain ..`;
  if (parts.some((x) => x === "" || x === ".")) return `"${p}" is not a plain relative path`;
  return null;
}

/** sha256 of a regular file inside `root`, no symbolic link on the way (not even a parent folder); throws ApprovalError with the reason. */
function hashRegularFile(root, rel) {
  let at = root;
  for (const part of rel.split("/")) {
    at = join(at, part);
    let st;
    try {
      st = lstatSync(at);
    } catch {
      throw new ApprovalError(`${rel}: no such file in the project`);
    }
    if (st.isSymbolicLink()) throw new ApprovalError(`${rel}: is (or sits behind) a symbolic link — approve the real file`);
  }
  let fd;
  try {
    fd = openSync(at, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const st = fstatSync(fd);
    if (!st.isFile()) throw new ApprovalError(`${rel}: is not a regular file (list the files, not a folder)`);
    const bytes = Buffer.alloc(st.size);
    let got = 0;
    while (got < st.size) {
      const n = readSync(fd, bytes, got, st.size - got, got);
      if (!n) break;
      got += n;
    }
    return sha256(bytes.subarray(0, got));
  } catch (e) {
    if (e instanceof ApprovalError) throw e;
    throw new ApprovalError(`${rel}: cannot be read (${e.code ?? "error"})`);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** sha256 of a file's bytes in `dir`, or null when it is missing or not readable. */
function currentHash(dir, rel) {
  try {
    return sha256(readFileSync(join(dir, rel)));
  } catch {
    return null;
  }
}

/**
 * Record one approval. `input`: { kinds: { files?: string[], slice?: string, budget?: string, stop?: string }, said, pick? }.
 * Refuses with an ApprovalError (nothing written) per rules 1-3 and 6. Returns { n, file, record }.
 */
export function recordApproval(ctx, target, input = {}) {
  const { root } = ctx;
  const plan = loadPlan(root, ctx.config);
  const isMilestone = plan.milestones.some((m) => m.id === target);
  if (!isMilestone && !plan.cards.has(target)) throw new ApprovalError(`unknown target "${target}" — a milestone id or a card id of the plan`);
  const given = Object.entries(input.kinds ?? {}).filter(([, v]) => v !== undefined);
  const names = Object.keys(APPROVAL_KINDS).join(" · ");
  if (given.length !== 1) throw new ApprovalError(given.length ? `give one kind, not ${given.map(([k]) => k).join(" and ")}` : `give one kind: ${names}`);
  const [kind, value] = given[0];
  const spec = APPROVAL_KINDS[kind];
  if (spec.target === "milestone" && !isMilestone) throw new ApprovalError(`--${kind} is recorded on a milestone, "${target}" is a card`);
  if (spec.target === "card" && isMilestone) throw new ApprovalError(`--${kind} is recorded on a card, "${target}" is a milestone`);
  if (input.pick !== undefined && (kind === "budget" || kind === "stop" || kind === "outcome")) throw new ApprovalError(`--pick goes with --files or --slice; the answer of --${kind} is its value`);
  const bad = wordsProblem("--said", input.said, APPROVAL_LIMITS.said) ?? (input.pick === undefined ? null : wordsProblem("--pick", input.pick, APPROVAL_LIMITS.pick));
  if (bad) throw new ApprovalError(bad);

  const record = { n: 0, at: (ctx.now?.() ?? new Date()).toISOString(), kind, said: input.said.trim() };
  if (kind === "files") {
    const paths = [...new Set(Array.isArray(value) ? value : [])];
    if (!paths.length) throw new ApprovalError("--files needs at least one path");
    for (const p of paths) {
      const why = pathProblem(p);
      if (why) throw new ApprovalError(why);
    }
    const files = {};
    for (const p of paths) files[p] = hashRegularFile(root, p);
    record.files = files;
    if (input.pick !== undefined) record.pick = input.pick.trim();
  } else if (kind === "slice") {
    const gate = plan.milestones.find((m) => m.id === target).gates.find((g) => g.id === value);
    if (!gate) throw new ApprovalError(`milestone ${target} has no gate "${value}"`);
    if (gate.slice === undefined) throw new ApprovalError(`gate "${value}" of ${target} has no slice: — only a slice gate takes this approval`);
    record.gate = value;
    if (input.pick !== undefined) record.pick = input.pick.trim();
  } else {
    if (!spec.picks.includes(value)) throw new ApprovalError(`--${kind} is one of ${spec.picks.join(", ")}, not "${value}"`);
    record.pick = value;
    if (kind === "outcome" && !plan.milestones.find((m) => m.id === target).gates.some((g) => g.outcome)) throw new ApprovalError(`milestone ${target} has no gate with outcome: true — only a milestone with an outcome gate takes this answer`);
    if (kind === "budget") record.seen = budgetOf(plan, target, { targets: new Map() }).added; // owner-progress rule 4: the added count the owner has now seen
  }
  record.head = resolveCommit(root, "HEAD") ?? "";

  const file = approvalsPath(target);
  const abs = join(root, file);
  let old = [];
  if (existsSync(abs)) {
    const got = parseApprovals(readFileSync(abs, "utf8"), target);
    if (!got.ok) throw new ApprovalError(`${got.file}: ${got.why} — fix or remove the file by hand, nothing written`);
    old = got.records;
  }
  record.n = old.length + 1;
  const ordered = { n: record.n, at: record.at, kind, said: record.said, ...(record.pick === undefined ? {} : { pick: record.pick }), ...(record.gate === undefined ? {} : { gate: record.gate }), ...(record.seen === undefined ? {} : { seen: record.seen }), ...(record.files ? { files: record.files } : {}), head: record.head };
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify({ target, records: [...old, ordered] }, null, 2)}\n`);
  return { n: record.n, file, record: ordered };
}

/** One printable line per record of a target (`task approve <target>`). */
export function approvalLines(approvals, target) {
  const records = approvals.targets.get(target) ?? [];
  return records.map((r) => {
    const what = r.kind === "files" ? `files ${Object.keys(r.files).join(", ")}` : r.kind === "slice" ? `slice ${r.gate}` : `${r.kind} ${r.pick}`;
    return `#${r.n} · ${what} · ${r.at} · "${r.said}"${r.kind === "files" && r.pick ? ` · pick ${r.pick}` : ""}`;
  });
}

/** `task approve --check`: every current file approval as { path, target, n, state: ok|changed|missing }, sorted by path. */
export function checkApprovals(root) {
  const approvals = readApprovals(root);
  const rows = [...currentFileApprovals(approvals)].map(([path, a]) => {
    const now = currentHash(root, path);
    return { path, target: a.target, n: a.n, state: now === null ? "missing" : now === a.sha256 ? "ok" : "changed" };
  });
  rows.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { rows, issues: approvals.issues };
}

/**
 * Rules 9-10: of `files` (project-relative, as the card changed them) those with a current approval whose sha256 differs
 * from the bytes in `dir` (default: `root`; a deleted file differs). → [{ path, target, n, at, said }].
 */
export function changedApproved(root, files, dir = root) {
  const current = currentFileApprovals(readApprovals(root));
  const out = [];
  for (const path of files) {
    const a = current.get(path);
    if (a && currentHash(dir, path) !== a.sha256) out.push({ path, target: a.target, n: a.n, at: a.at, said: a.said });
  }
  return out;
}
