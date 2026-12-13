import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { ADDED_REASONS } from "./budget.mjs";
import { roleTable } from "./config.mjs";
import { OPTIONS_HEADINGS, OUTCOME_HEADINGS, OWNER_QUESTION_HEADINGS, STEPS_HEADINGS, TASK_DIR, loadPlan } from "./plan.mjs";

/**
 * `task:new` (docs/specs/parallel-sessions.md rules 5-7): the next card id of a milestone, handed out by an exclusive create,
 * so two sessions that ask at the same moment never get the same id. The card file is complete from the moment its name exists.
 */

/** Data, not logic: how often the next id is tried when another session took it first · the longest title · the sizes a new card may have · the defaults. */
export const NEW_CARD_LIMITS = { tries: 20, title: 120, sizes: ["M", "L"], defaultSize: "M", defaultRole: "implementer" };

/** The card file a new card is made from. */
export const NEW_CARD_TEMPLATE = `${TASK_DIR}/_template.md`;

export class NewCardError extends Error {}

const ID_IN_FOLDER = (mid) => new RegExp(`^T-${mid}-(\\d{2,3})\\.md$`);
const ID_IN_LIST = (mid) => new RegExp(`^T-${mid}-(\\d{2,3})$`);
const pad = (n) => String(n).padStart(2, "0");
const sectionName = (block) => block.match(/^##\s+(.+?)\s*$/m)?.[1] ?? "";

/** The highest card number of milestone `mid` among the files of its folder and the ids of `listed` (0 when there is none). */
export function highestNumber(dir, mid, listed) {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const nums = [...files.map((f) => f.match(ID_IN_FOLDER(mid))), ...listed.map((id) => id.match(ID_IN_LIST(mid)))].filter(Boolean).map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

/** The card text: the template with the frontmatter fields filled, its copy instructions and the sections that belong to other kinds of card taken out. */
export function cardText(template, { id, mid, title, size, role, added }) {
  const text = template.replace(/\r\n/g, "\n");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm) throw new NewCardError(`${NEW_CARD_TEMPLATE} has no frontmatter`);
  const set = (yaml, key, value) => yaml.replace(new RegExp(`^${key}:.*$`, "m"), `${key}: ${value}`);
  let yaml = fm[1];
  for (const [key, value] of [["id", id], ["milestone", mid], ["title", JSON.stringify(title)], ["size", size], ["role", role]]) {
    if (!new RegExp(`^${key}:`, "m").test(yaml)) throw new NewCardError(`${NEW_CARD_TEMPLATE} has no "${key}:" line in its frontmatter`);
    yaml = set(yaml, key, value);
  }
  if (added) yaml = yaml.replace(/^title:.*$/m, (line) => `${line}\nadded: ${added}`);
  const drop = [...OUTCOME_HEADINGS, ...OPTIONS_HEADINGS, ...OWNER_QUESTION_HEADINGS, ...(size === "M" ? STEPS_HEADINGS : [])];
  const body = text.slice(fm[0].length);
  const blocks = body.split(/^(?=## )/m).slice(1); // the part before the first "## " is the template's own heading and copy instructions
  const kept = blocks.filter((b) => !drop.includes(sectionName(b)));
  return `---\n${yaml}\n---\n\n# ${id} — ${title}\n\n${kept.map((b) => b.replace(/\s+$/, "")).join("\n\n")}\n`;
}

/**
 * Write the next card of milestone `mid`. `opts`: `{ title, size, role, added }`. Returns `{ id, file, line }` — the file (relative path) and
 * the line to add to `cards:` of the milestone. Throws NewCardError, with nothing written, for the refusals of rule 6.
 */
export function newCard(root, config, mid, opts = {}) {
  const plan = loadPlan(root, config);
  const milestone = plan.milestones.find((m) => m.id === mid);
  if (!milestone) throw new NewCardError(`no milestone ${mid}`);
  if (milestone.status === "done") throw new NewCardError(`${mid} is done — a card cannot be added to a milestone that is finished`);
  const { title = "", size = NEW_CARD_LIMITS.defaultSize, role = NEW_CARD_LIMITS.defaultRole, added } = opts;
  if (!title.trim()) throw new NewCardError("give a title (--title \"<text>\")");
  if (/[\r\n]/.test(title)) throw new NewCardError("the title has a line break — it is one line");
  if (title.length > NEW_CARD_LIMITS.title) throw new NewCardError(`the title is ${title.length} characters — at most ${NEW_CARD_LIMITS.title}`);
  if (!NEW_CARD_LIMITS.sizes.includes(size)) throw new NewCardError(`size "${size}" is not one of ${NEW_CARD_LIMITS.sizes.join(", ")}`);
  const roles = roleTable(config).map((r) => r.name);
  if (!roles.includes(role)) throw new NewCardError(`role "${role}" is not enabled — enabled roles: ${roles.join(", ")}`);
  const reasons = Object.keys(ADDED_REASONS);
  if (added !== undefined && !reasons.includes(added)) throw new NewCardError(`--added "${added}" is not one of ${reasons.join(", ")}`);
  if (milestone.status === "active" && added === undefined) throw new NewCardError(`${mid} is active (the owner said Go) — a card added now needs --added <${reasons.join("|")}>`);
  const templatePath = join(root, NEW_CARD_TEMPLATE);
  if (!existsSync(templatePath)) throw new NewCardError(`${NEW_CARD_TEMPLATE} does not exist — the card is made from it`);
  const template = readFileSync(templatePath, "utf8");
  const dir = join(root, TASK_DIR, mid);
  mkdirSync(dir, { recursive: true });
  let n = highestNumber(dir, mid, milestone.cards) + 1;
  for (let attempt = 0; attempt < NEW_CARD_LIMITS.tries; attempt++, n++) {
    const id = `T-${mid}-${pad(n)}`;
    if (n > 999) break;
    // the whole card goes under a name no one reads as a card, then links into place: the name `<id>.md` either does not exist or is complete
    const tmp = join(dir, `.${id}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
    writeFileSync(tmp, cardText(template, { id, mid, title: title.trim(), size, role, added }), { flag: "wx" });
    try {
      linkSync(tmp, join(dir, `${id}.md`));
      return { id, file: `${TASK_DIR}/${mid}/${id}.md`, milestoneFile: milestone.file, line: `  - ${id}` };
    } catch (e) {
      if (e?.code !== "EEXIST") throw e; // another session took this id: try the next one
    } finally {
      try {
        unlinkSync(tmp);
      } catch {
        // gone
      }
    }
  }
  throw new NewCardError(`no free card id of ${mid} within ${NEW_CARD_LIMITS.tries} tries — run it again`);
}
