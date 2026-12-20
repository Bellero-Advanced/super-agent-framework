<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M10 Keep active work when adding SAF
Status: active
Source: `docs/plan/milestones/M10.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 1 · planned 1 · added 2 (fix 1, scope 1)

## Goal
Let maintainers add the current local SAF kit while active LWF work continues under its original rules.

## Scope
One local installer, an integration fixture and migration guidance. External application of the installer and the separate revenue-first demonstration are manual gates under the respective projects' own cards and approvals. Keep their evidence private.

## Done When
- [ ] cards The bridge card passed verification and independent review. (manual check)
- [x] owner-slice Show the owner a LWF lane and a new SAF card side by side in a local fixture before external rollout.
- [x] proof Bridge tests pass with coverage and current approvals.
- [x] quality The installed copies match the kit and the project checks pass.
- [ ] rollout Each of the three target projects has its own authorized rollout record, successful local dry run, matching before and after LWF lanes and changes, intact policies and a working SAF check. (manual check)
- [ ] demo A separate native SAF project demonstrates a revenue decision under its own cards with verified evidence and independent review. Unknown payment holds the build. (manual check)

## Task List
- [x] T-M10-01 Install current SAF beside active LWF work without moving cards — passed 2026-12-19 13:30 (5 commands) · full suite deferred to gate
- [x] T-M10-02 Run the LWF bridge tests from the real Windows temporary directory — passed 2026-12-19 22:06 (5 commands) · full suite deferred to gate
- [ ] T-M10-03 Take the legacy workflow name as a run-time bridge option — started 2026-12-20 06:05 · not verified yet · lane 2 · .claude/worktrees/T-M10-03

## Risks
- Trigger: A target path has local edits or an unexpected owner. What we do: Refuse a conflicting install and preserve the files.
- Trigger: A LWF lane or review hold disappears from handoff. What we do: Stop rollout and compare with LWF directly.
- Trigger: A SAF command writes to the old plan. What we do: Reject the bridge until a real card lifecycle proves the plans stay separate.
- Trigger: The demonstration uses simulated data. What we do: Label it fictional and distinguish it from observed demand or sales.
