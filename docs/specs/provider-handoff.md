# Shared SAF workflow for Claude Code and Codex

## Rules

1. Support claude (default), codex and both at init and upgrade. Codex uses AGENTS.md and a SAF skill that points to the same installed rules, roles and skill sources. Preserve existing instructions. Keep Claude assets as shared data even in Codex mode.
2. A read-only handoff discovers active cards from main and inspects the actual lane. Report worktree, branch, uncommitted paths, last commit, card, criteria, constraints, verification, review history and next action even without a handoff note. Never print file diffs or secrets from the environment.
3. Both providers use the same start, approval, verification, review and merge gates. A fresh reviewer may use either provider. A dirty implementation or stale evidence cannot be presented as ready. Provider selection never launches another CLI or transfers a chat.
4. Preserve existing installs on upgrade. Keep custom files, protect symlinks and avoid duplicate generated instructions. Document the two directions in English and Thai.

## Acceptance scenarios

| ID | Given | When | Then | Test |
|---|---|---|---|---|
| BRIDGE-AC-01 | fresh project | init with either provider or both | matching entry points share one engine | unit |
| BRIDGE-AC-02 | existing user instructions | upgrade twice | no overwrite or duplication | unit |
| BRIDGE-AC-03 | interrupted lane | switch providers | same files, evidence, constraints and next action | unit |
| BRIDGE-AC-04 | failed review or dirty work | inspect handoff | verification required before independent review | unit |
