---
name: saf
description: Resume or start SAF cards, set up SAF, or review a verified card across Claude Code and Codex.
---

# SAF in Codex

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
