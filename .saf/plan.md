<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M8 Gemini handoff, trustworthy reviews and product decisions
Status: active
Source: `docs/plan/milestones/M8.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 4 · planned 4 · added 1 (scope 1)

## Goal
Use the same SAF gates with Google Gemini and understand both the cost of fixing work and what changed for the user. This is the new milestone after M7. The former M8 scope shipped in M7 under D-036.

## Scope
Use the M7 report and existing approved evidence formats. Preserve legacy provider choices, projects without measurement fields, owner approval boundaries and the existing release gates.

## Done When
- [ ] cards Every M8 card passed verification and independent review or has an explicit owner resolution of a held review. (manual check)
- [x] owner-slice Show the owner the Gemini entry point and a run refusing a same-card art page as UX evidence.
- [x] proof Acceptance coverage, card lint and owner approvals are current.
- [x] quality The installed copies match the kit and all project checks pass.
- [ ] owner The owner can inspect M7's full signal, the missing outcome evidence and repeated review causes, and accepts M8. (manual check)
- [ ] outcome The owner records whether the cross-provider walkthrough in the brief worked.

## Task List
- [x] T-M8-01 Resume SAF work in Google Gemini with the same gates — passed 2026-12-19 12:27 (8 commands) · full suite deferred to gate
- [x] T-M8-02 Require a UX page for UX review evidence — passed 2026-12-19 12:19 (9 commands) · full suite deferred to gate
- [x] T-M8-03 Show the product decision and complete outcome signal in milestone reports — passed 2026-12-19 12:38 (9 commands) · full suite deferred to gate
- [x] T-M8-04 Explain repeated review failures and rework by card — passed 2026-12-19 12:34 (6 commands) · full suite deferred to gate
- [ ] T-M8-05 See the same SAF warnings, skill triggers and reviewer limits in Codex after a safe sync — started 2026-12-19 21:19 · not verified yet · lane 2 · .claude/worktrees/T-M8-05

## Risks
- Trigger: A provider reads more than one instruction file. What we do: Keep the role, skill and verification sources shared and test mixed installs.
- Trigger: A review page matches the card and verdict but describes another discipline. What we do: Validate the page kind before any review side effect.
- Trigger: Delivery is complete but product evidence is absent. What we do: Report the missing decision explicitly and keep the outcome gate after release.
- Trigger: A round has multiple findings or unreadable evidence. What we do: Count each round once and show unavailable histories separately.

# Plan: Super Agent Framework — M9 Decide what deserves a build
Status: active
Source: `docs/plan/milestones/M9.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 2 · planned 2 · added 1 (scope 1)

## Goal
Test the case for a feature before spending a delivery lane on it. Preserve the option to learn something useful and stop.

## Scope
Extend existing discovery cards and file approvals. Keep legacy plans working, preserve M8's reporting and leave the post-release outcome check separate.

## Done When
- [ ] cards Each M9 card passed verification and independent review or has an explicit owner resolution of a held review. (manual check)
- [x] owner-slice Show the owner why repeat use alone cannot justify a paid feature and how to choose the next experiment.
- [x] proof The decision and build holds have coverage and current approvals.
- [x] quality The installed copies match the kit and the project checks pass.
- [ ] owner The owner sees a stopped build, an unrelated fix still offered and a small approved build held again after the evidence changes. (manual check)
- [ ] outcome The owner reports whether the brief's decision walkthrough worked on a real proposal.

## Task List
- [x] T-M9-01 Check a discovery decision before committing to a feature — passed 2026-12-19 12:58 (8 commands) · full suite deferred to gate
- [x] T-M9-02 Hold dependent builds until the owner approves the evidence — passed 2026-12-19 13:12 (9 commands) · full suite deferred to gate
- [x] T-M9-03 Check how a paying customer can be reached profitably — passed 2026-12-19 14:01 (7 commands) · full suite deferred to gate

## Risks
- Trigger: An agent fills gaps with assumptions. What we do: Allow explicit unknowns, require sourced observations for build and leave the judgment to the owner.
- Trigger: The experiment misses its threshold. What we do: Accept a useful iterate or stop result and hold the dependent build.
- Trigger: Sales work consumes the contribution from paying customers. What we do: Count human time and cash, compare routes to buyers and test the cheapest plausible one before expanding.
- Trigger: A direct start or a stale approval changes which work can proceed. What we do: Use one readiness check and test each entry point against the current file.

# Plan: Super Agent Framework — M10 Keep active work when adding SAF
Status: active
Source: `docs/plan/milestones/M10.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 1 · planned 1 · added 0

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

## Risks
- Trigger: A target path has local edits or an unexpected owner. What we do: Refuse a conflicting install and preserve the files.
- Trigger: A LWF lane or review hold disappears from handoff. What we do: Stop rollout and compare with LWF directly.
- Trigger: A SAF command writes to the old plan. What we do: Reject the bridge until a real card lifecycle proves the plans stay separate.
- Trigger: The demonstration uses simulated data. What we do: Label it fictional and distinguish it from observed demand or sales.
