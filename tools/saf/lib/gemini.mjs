import { lstatSync } from "node:fs";
import { join } from "node:path";
import { addProviderFile, addSharedSkills } from "./codex.mjs";

const handoff = "node tools/saf/bin/handoff.mjs";
const setup = ".claude/skills/saf-setup/SKILL.md";
const sync = "node tools/saf/bin/gemini.mjs sync";
const workflow = ".claude/commands/saf.md";

const instructions = `# SAF in Gemini

For first setup, follow ${setup}. After setup or skill changes, run
${sync} to add missing references under .agents/skills.

To resume work, run **${handoff}** from the project root or a card worktree.
Read CLAUDE.md for shared project policies, docs/plan/STATE.md, docs/plan/orders.md,
the selected card and its specs. Follow ${workflow} and read the assigned role at
.claude/agents/<role>.md, using the role name and effort reported by handoff.
Honor its duties, tool restrictions and the card's effort and risk requirements.
If the client lacks a required capability, stop and report the gap.
Read matching .claude/rules/*.md and the applicable .claude/skills/<name>/SKILL.md
manually. This integration installs no Gemini hooks or native roles. Claude and
Codex slash commands, hooks and delegation require their own clients.

In the reported worktree, check git status, git diff and git diff --cached. Preserve
uncommitted changes and pending approvals. Keep the existing card. Respect touch,
dont_touch, orders and review holds before making changes.

Commit source changes before running the card's Done when commands and task:verify.
Commit the generated lane evidence separately. If source and evidence were committed
together and handoff asks for verification, rerun task:verify on the clean source
commit and commit the new evidence separately. Keep dirty or stale work out of review.

From main, run task:diff and give the diff to a fresh, independent, read-only
spec-reviewer. The builder never approves their own work. Record task:review from
main and use task:merge after all required gates pass.
`;

const skill = `---
name: safgemini
description: Set up SAF or resume and review a card in a Gemini client.
---

Read GEMINI.md for project instructions, ${workflow} for the SAF workflow,
and ${setup} for first setup. To resume a card, run
${handoff} and follow the reported lane and review gates.
`;

export function installGemini(root, log = () => {}) {
  const add = (rel, body) => addProviderFile(root, rel, body, (path, info) => {
    if (!info.isFile()) throw new Error(`Unsafe file: ${path}`);
    log(`Preserved custom ${path}. Reference ${workflow} and run ${handoff} to resume.`);
  });
  add("GEMINI.md", instructions);
  add(".agents/skills/safgemini/SKILL.md", skill);
  addSharedSkills(root, add);

  // A kit-only upgrade can create a manifest without generating project instructions or a plan.
  const configured = ["CLAUDE.md", "docs/plan/README.md"].every((path) =>
    lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile());
  if (configured) {
    log(`Gemini: open this project and run ${handoff} to resume. Read GEMINI.md for the workflow.`);
  } else {
    log(`Gemini: open this project and follow ${setup} for first setup.`);
  }
  log(`After setup or skill changes, run ${sync}.`);
}
