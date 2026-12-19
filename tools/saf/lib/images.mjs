import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { imagePath } from "./config.mjs";
import { showFile } from "./git.mjs";
import { matchesAny } from "./glob.mjs";
import { appendOnlyBroken, CARD_ID } from "./plan.mjs";
import { textFor } from "./text.mjs";

function readProjectFile(root, file) {
  const path = join(root, file);
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (!stat.isFile() || !realpathSync(path).startsWith(realpathSync(root) + sep)) throw new Error("not a regular project file");
  return readFileSync(path);
}

const SHA256 = /^[\da-f]{64}$/i;
const ROW_FIELDS = ["path", "sha256", "card", "brief", "provider", "at"];
const validRow = (row) => row && ROW_FIELDS.every((key) => typeof row[key] === "string" && row[key].trim()) &&
  imagePath(row.path) && SHA256.test(row.sha256) && CARD_ID.test(row.card);

/** Read JSON Lines without echoing ledger contents, including when a row is invalid. */
export function readImageLedger(root, settings, lang) {
  if (!settings) return null;
  const { ledger, budget } = settings;
  const t = textFor(lang).imageLedger;
  const rows = [];
  const problems = [];
  let text;
  try {
    text = readProjectFile(root, ledger)?.toString("utf8") ?? "";
  } catch {
    return { budget, rows, problems: [t.unreadable(ledger)] };
  }
  text.replace(/\r?\n$/, "").split(/\r?\n/).forEach((line, i) => {
    if (i === 0 && text === "") return;
    const where = `${ledger}:${i + 1}`;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      problems.push(t.json(where));
      return;
    }
    if (!validRow(row)) problems.push(t.row(where));
    else rows.push(row);
  });
  return { budget, rows, problems, text };
}

const usedIn = (rows, milestone) => rows.filter(({ card }) => CARD_ID.exec(card)?.[1] === milestone).length;

export function imageUsage(ledger, milestone, lang) {
  if (!ledger) return "";
  const { budget, rows, problems } = ledger;
  const t = textFor(lang).imageLedger;
  const line = t.usage(problems.length ? "?" : usedIn(rows, milestone), budget);
  return problems.length ? `${line} — ${problems[0]}` : line;
}

/** Creative pack rules 3–5. Re-read disk after a card's checks and when its lane merges. */
export function imageProblems(root, settings, lang, milestone, changed, base) {
  if (!settings) return [];
  const ledger = readImageLedger(root, settings, lang);
  const { budget, rows, problems, text } = ledger;
  if (problems.length) return problems;
  const t = textFor(lang).imageLedger;
  const rewritten = appendOnlyBroken((file) => showFile(root, base, file), () => text, [settings.ledger]);
  if (rewritten.length) problems.push(t.appendOnly(settings.ledger));
  const hashes = new Set(rows.map(({ path, sha256 }) => `${path}\0${sha256.toLowerCase()}`));
  let hasImage = false;
  for (const file of changed) {
    if (file === settings.ledger || !matchesAny(file, settings.dirs)) continue;
    let bytes;
    try {
      bytes = readProjectFile(root, file);
    } catch {
      problems.push(t.unreadable(file));
      continue;
    }
    if (bytes === null) continue;
    hasImage = true;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (!hashes.has(`${file}\0${sha256}`)) problems.push(t.missing(file, settings.ledger));
  }
  if (hasImage && usedIn(rows, milestone) > budget) problems.push(t.budget(milestone, budget));
  return problems;
}
