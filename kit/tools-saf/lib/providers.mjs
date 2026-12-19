import { installCodex } from "./codex.mjs";
import { installGemini } from "./gemini.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileHash, samePath } from "./git.mjs";
import { loadConfig, scriptCommand } from "./config.mjs";
import { activeCards, loadPlan } from "./plan.mjs";
import { stopState } from "./reviews.mjs";
import { RELEASE, RELEASE_LOG, readReleaseLog } from "./release.mjs";

export const PROVIDERS = {
  claude: { claude: true },
  codex: { codex: true },
  both: { claude: true, codex: true },
  gemini: { gemini: true },
  all: { claude: true, codex: true, gemini: true },
};
export const providerChoices = Object.keys(PROVIDERS).join("|");

export function provider(value = "claude") {
  if (!Object.hasOwn(PROVIDERS, value)) throw new Error(`Expected --provider ${providerChoices}`);
  return value;
}

export const instructions = `# SAF in Codex

At session start run **node tools/saf/bin/handoff.mjs** from the project root.
Read CLAUDE.md for shared project policies, docs/plan/STATE.md, docs/plan/orders.md,
the selected card, its specs and relevant .claude/rules/*.md path rules.
Use .claude/commands/saf.md as the workflow and .claude/agents/<role>.md for duties.
Use the current provider's model for the role. Keep the card's effort and risk requirements.
If the required capability is unavailable, stop and report the gap.
Claude-specific model names, slash commands and hooks do not run automatically in Codex.
Read the selected .claude/skills/<name>/SKILL.md directly. For first setup follow
.claude/skills/saf-setup/SKILL.md before starting cards.
After setup or changes to roles and skills run node tools/saf/bin/codex.mjs sync.
Check /hooks for project trust. Use .codex/agents for authorized delegation.
Codex reads shared skills through .agents/skills. Check matching rules manually.

After a provider switch check git status, git diff and git diff --cached inside the
reported worktree. Preserve uncommitted work. Never restart an active card.
Respect touch, dont_touch, orders, approvals and review holds before edits.
Run the card's Done when commands and task:verify in that worktree.
Commit lane evidence. From main run task:diff and give the diff to a fresh independent
spec-reviewer on either provider. Never approve your own work. Record task:review
from main and use task:merge only after all required gates pass.
`;

const skill = `---
name: saf
description: Resume or start SAF cards, set up SAF, or review a verified card across Claude Code and Codex.
---

${instructions}`;

// Both clients consume the same role and skill sources. Never replace user instructions.
export function installProvider(root, value, log = () => {}) {
  const { codex, gemini } = PROVIDERS[provider(value)];
  if (gemini) installGemini(root, log);
  if (codex) installCodexProvider(root, log);
}

function installCodexProvider(root, log) {
  let dir = root;
  for (const part of [".agents", "skills", "saf"]) {
    dir = join(dir, part);
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error(`Unsafe directory: ${dir}`);
    if (!info) mkdirSync(dir);
  }
  for (const [path, text] of [[join(root, "AGENTS.md"), instructions], [join(dir, "SKILL.md"), skill]]) {
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (info && !info.isFile()) throw new Error(`Unsafe file: ${path}`);
    if (!info) writeFileSync(path, text, { flag: "wx" });
    else if (readFileSync(path, "utf8") !== text) log(`Preserved custom ${path}. Read .claude/commands/saf.md and run node tools/saf/bin/handoff.mjs.`);
  }
  installCodex(root, log);
  log("Codex: open this project and ask SAF to set up or resume a card.");
}

function git(root, ...args) {
  const result = spawnSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Cannot inspect git ${args[0]} in ${root}`);
  return result.stdout.trimEnd();
}

/** Refuse redirected lanes even when the link target is a registered worktree. */
function isUnredirectedDirectory(lane) {
  for (let path = lane; dirname(path) !== path; path = dirname(path)) {
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return false;
  }
  return true;
}

const quiet = (root, ...args) => {
  const r = spawnSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** The lines that say a release waits for its tag (docs/specs/provider-handoff.md rule 5), or [] when none does. Local facts only: the log of the main folder, the tags and HEAD. */
export function releaseInFlight(cwd) {
  const first = git(cwd, "worktree", "list", "--porcelain", "-z").split("\0").find((s) => s.startsWith("worktree "));
  const root = realpathSync.native(first.slice(9));
  const log = join(root, RELEASE_LOG);
  let last;
  try {
    last = readReleaseLog(readFileSync(log, "utf8")).at(-1);
  } catch {
    return []; // a missing or unreadable log: nothing is in flight, the cards still print
  }
  if (!last) return [];
  const tag = `v${last.version}`;
  const tags = quiet(root, "tag", "--list", tag);
  if (tags === null || tags.split("\n").includes(tag)) return [];
  const subject = RELEASE.subject(last.version, last.mid);
  const found = (quiet(root, "log", "--fixed-strings", `--grep=${subject}`, "--format=%h%x09%s", "HEAD") ?? "").split("\n")
    .map((l) => l.split("\t")).find(([, s]) => s === subject);
  const counted = found ? quiet(root, "rev-list", "--count", `${found[0]}..HEAD`) : null;
  const behind = /^\d+$/.test(counted ?? "") ? Number(counted) : null; // null: the count failed, so no distance is printed
  const where = !found ? `the release commit "${subject}" is not in HEAD's history`
    : `release commit ${found[0]}${behind === null ? "" : `: ${behind ? `HEAD is ${behind} commits after the release commit` : "HEAD is the release commit"}`}`;
  return [`Release in flight: ${tag} (${last.mid}) — logged ${last.date}, no local tag ${tag}`, where, `next: ${scriptCommand(loadConfig(root).stack.packageManager, "task:release", last.mid)}`];
}

export function handoff(cwd) {
  const trees = git(cwd, "worktree", "list", "--porcelain", "-z").split("\0").filter((s) => s.startsWith("worktree ")).map((s) => s.slice(9));
  const root = realpathSync.native(trees[0]);
  const plan = loadPlan(root, loadConfig(root));
  if (plan.issues.length) throw new Error(`Plan needs attention: ${plan.issues.join(", ")}`);
  return activeCards(plan).map((card) => {
    const { id } = card;
    const start = plan.evidence.get(id);
    const lane = resolve(root, start.worktree ?? ".");
    const reviews = plan.reviews.get(id) ?? [];
    const stop = stopState(reviews, plan.approvals, id);
    const summary = { id, title: card.title, role: card.role, effort: start.started?.effort, lane, card: card.file,
      specs: card.spec, touch: card.touch, dontTouch: card.dontTouch, criteria: card.criteria, reviews, stop };
    if (!existsSync(lane) || !isUnredirectedDirectory(lane) || !trees.some((path) => samePath(path, lane))) {
      return { ...summary, next: "Missing or unexpected worktree. Inspect task:resume from main." };
    }
    const branch = git(lane, "branch", "--show-current");
    if (start.branch && branch !== start.branch) return { ...summary, branch, next: "Stop. Check lane branch." };
    const head = git(lane, "rev-parse", "HEAD");
    const changes = git(lane, "status", "--porcelain=v1", "--untracked-files=all");
    const path = `docs/plan/evidence/${id}.json`;
    const ev = JSON.parse(readFileSync(join(lane, path), "utf8"));
    const v = ev.verified;
    const clean = !changes && ev.id === id && ev.status === "done" && v?.pass &&
      Array.isArray(v.files?.changed) && v.files.changed.every((file) => v.files.hashes?.[file] === fileHash(lane, file)) &&
      /^[a-f0-9]{40,64}$/.test(v.head) && git(lane, "merge-base", v.head, head) === v.head &&
      !git(lane, "diff", "--name-only", v.head, head, "--", ".", `:(exclude)${path}`);
    const last = reviews.filter((r) => r.axis !== "ux").at(-1);
    let next = `Inspect changes, finish work and run task:verify -- ${id} in the worktree`;
    if (clean && !reviews.some((r) => r.result === "fail" && r.verifyAt === v.at && r.verifyAttempts === ev.attempts)) {
      next = last?.result === "pass" && last.head === head
        ? "Check remaining gates and required reviews in main"
        : `From main run task:diff -- ${id} for a fresh independent reviewer`;
    }
    if (["held", "cut", "defer", "accept"].includes(stop) || plan.unreadableReviews.has(id)) next = "Stop. Check review history and owner decision in main.";
    return { ...summary, branch, head, commit: git(lane, "log", "-1", "--format=%s"), changes,
      verification: { at: v?.at, head: v?.head, pass: v?.pass, attempts: ev.attempts, commands: v?.commands?.map(({ cmd, exit }) => ({ cmd, exit })) }, next };
  });
}
