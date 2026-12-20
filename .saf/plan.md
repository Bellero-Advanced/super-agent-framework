<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M12 Review evidence and safe maintenance
Status: active
Source: `docs/plan/milestones/M12.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 4 · planned 4 · added 0

## Goal
Carry out the approved cleanup, put [D-046](../../DECISIONS.md) option C into practice and resolve the seven findings from the last release. See the [brief](../briefs/M12.md).

## Scope
The owner approved cleanup and the next milestone on 2026-12-20 with “ลบได้เลย และเอา backlog เข้าได้เลยและ Go”. Only B-294 through B-300 are included from the backlog.

## Done When
- [ ] cards All four cards passed verification and independent review. (manual check)
- [ ] owner-slice Show the cleanup audit and a builder report mapping numbered rules to code and tests. (manual check)
- [ ] quality The installed copies agree, scenarios have tests and the full suite passes.

## Task List
- [x] T-M12-01 Remove the approved old CI logs and local backup bundles — passed 2026-12-20 07:42 (5 commands)
- [x] T-M12-02 Show each spec rule with its code and test before review — passed 2026-12-20 07:44 (7 commands) · full suite deferred to gate
- [ ] T-M12-03 Check fragments before release and restore them after failure — started 2026-12-20 12:43 · not verified yet · lane 2 · .claude/worktrees/T-M12-03
- [ ] T-M12-04 Match the legacy folder spelling and explain rerun failures — started 2026-12-20 12:44 · not verified yet · lane 3 · .claude/worktrees/T-M12-04

## Risks
- Trigger: A deletion target is ambiguous. What we do: Leave it intact and report the mismatch.
- Trigger: A test depends on machine-wide temp files. What we do: Run it under a private fixture parent.
- Trigger: A fragment cannot be read. What we do: Report the input failure before modifying the release.
