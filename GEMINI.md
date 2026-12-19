# SAF in Gemini

For first setup, follow .claude/skills/saf-setup/SKILL.md. After setup or skill changes, run
node tools/saf/bin/gemini.mjs sync to add missing references under .agents/skills.

To resume work, run **node tools/saf/bin/handoff.mjs** from the project root or a card worktree.
Read CLAUDE.md for shared project policies, docs/plan/STATE.md, docs/plan/orders.md,
the selected card and its specs. Follow .claude/commands/saf.md and read the assigned role at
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
