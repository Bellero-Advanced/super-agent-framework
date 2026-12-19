<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M8 Gemini handoff, trustworthy reviews and product decisions
Status: active
Source: `docs/plan/milestones/M8.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 4 · planned 4 · added 0

## Goal
Use the same SAF gates with Google Gemini and understand both the cost of fixing work and what changed for the user. This is the new milestone after M7. The former M8 scope shipped in M7 under D-036.

## Scope
Use the M7 report and existing approved evidence formats. Preserve legacy provider choices, projects without measurement fields, owner approval boundaries and the existing release gates.

## Done When
- [ ] cards Every M8 card passed verification and independent review or has an explicit owner resolution of a held review. (manual check)
- [ ] owner-slice Show the owner the Gemini entry point and a run refusing a same-card art page as UX evidence. (manual check)
- [ ] proof Acceptance coverage, card lint and owner approvals are current.
- [ ] quality The installed copies match the kit and all project checks pass.
- [ ] owner The owner can inspect M7's full signal, the missing outcome evidence and repeated review causes, and accepts M8. (manual check)
- [ ] outcome The owner records whether the cross-provider walkthrough in the brief worked.

## Task List
- [x] T-M8-01 Resume SAF work in Google Gemini with the same gates — passed 2026-12-19 12:27 (8 commands) · full suite deferred to gate
- [x] T-M8-02 Require a UX page for UX review evidence — passed 2026-12-19 12:19 (9 commands) · full suite deferred to gate
- [ ] T-M8-03 Show the product decision and complete outcome signal in milestone reports — started 2026-12-19 12:30 · not verified yet · lane 1 · .claude/worktrees/T-M8-03
- [ ] T-M8-04 Explain repeated review failures and rework by card — started 2026-12-19 12:30 · not verified yet · lane 2 · .claude/worktrees/T-M8-04

## Risks
- Trigger: A provider reads more than one instruction file. What we do: Keep the role, skill and verification sources shared and test mixed installs.
- Trigger: A review page matches the card and verdict but describes another discipline. What we do: Validate the page kind before any review side effect.
- Trigger: Delivery is complete but product evidence is absent. What we do: Report the missing decision explicitly and keep the outcome gate after release.
- Trigger: A round has multiple findings or unreadable evidence. What we do: Count each round once and show unavailable histories separately.
