<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M11 Field upgrades: safer releases, provider parity, cheaper cards
Status: active
Source: `docs/plan/milestones/M11.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 8 · planned 8 · added 0

## Goal
Ship the upgrades that real use proved necessary: a release never spends a version number on a commit whose CI is
not green, a Codex session starts with the same SAF status as a Claude session, handoff shows a release in flight,
and card work gets cheaper and less blocked — refresh stops leaving files behind, lint names the docs a card's change
makes wrong, the most repeated review findings become checks, and a discovery measures what fix rounds cost before
we change the engine for them.

## Scope
Eight cards, run one after another in this order (each depends on the one before):

1. T-M11-01 — Codex SessionStart returns JSON Codex accepts ([codex-native](../../specs/codex-native.md) rule 11).
2. T-M11-02 — G-ci before the version bump ([auto-release](../../specs/auto-release.md) rule 28).
3. T-M11-03 — handoff reports a release in flight from local facts ([provider-handoff](../../specs/provider-handoff.md) rule 5).
4. T-M11-04 — refresh re-renders the example's plan docs and rules and syncs the root Commands block
   ([refresh-copies](../../specs/refresh-copies.md) rules 22–25; friction F-007, F-034, F-038, F-039).
5. T-M11-05 — `touch-docs` lint warning ([card-lint](../../specs/card-lint.md) rules 15–17; F-015, F-030, G6).
6. T-M11-06 — `mustNotContain` in docs rules, the source hygiene test, and the fixes they demand
   ([extension-points](../../specs/extension-points.md) rule 16, [source-hygiene](../../specs/source-hygiene.md)).
7. T-M11-07 — discovery, docs only: the cost of fix rounds (G20, G21) and the options.
8. T-M11-08 — changelog fragments ([auto-release](../../specs/auto-release.md) rules 29–32; F-022, G3, G13, G15).
   **Waits for the owner's answer on [D-045](../../DECISIONS.md).** Its `## Owner questions` item keeps `task:start`
   refusing it until then; no other card depends on it. With option (b) or (c) the card is cut (`budget` choice) or
   rewritten, and the proof gate does not name its tests for that reason.

Out of scope: engine changes for the fix-round cost (the discovery decides), closing every review-backlog row, a new
command beside `task:lint`, the legacy workflow bridge's output, and any release, push or publish.

## Done When
- [ ] cards Every card that started passed task:verify and an independent spec review; T-M11-08 only after the owner decided D-045 (cut or rewritten when the answer is not option a). (manual check)
- [ ] owner-slice Show the owner, after the first two cards: a Codex session in this repository that opens with the SAF status block (hook completed, not Failed), and a release dry run that refuses with ✗ G-ci naming the red job while the commit's CI is not green. (manual check)
- [ ] proof The new scenarios of cards 1–6 have passing tests, every started card names tested scenarios, lint and owner approvals hold.
- [ ] discovery The fix-round cost note exists and the discovery card's Outcome names a verdict (build an option, or do not build).
- [ ] quality The installed copies match the kit and the project checks pass.

## Task List
- [x] T-M11-01 Codex sessions start with the SAF status block — passed 2026-12-19 23:03 (9 commands) · full suite deferred to gate
- [x] T-M11-02 A release is prepared only on a green CI run — passed 2026-12-19 23:09 (13 commands) · full suite deferred to gate
- [x] T-M11-03 Handoff shows a release in flight — passed 2026-12-19 23:24 (7 commands) · full suite deferred to gate
- [x] T-M11-04 Refresh keeps the example plan docs and the root commands block in step — passed 2026-12-19 23:30 (10 commands) · full suite deferred to gate
- [x] T-M11-05 Lint names the docs that describe a card's touch files — passed 2026-12-19 23:36 (8 commands) · full suite deferred to gate
- [x] T-M11-06 Checks for copied values, duplicate exports and unused imports — passed 2026-12-19 23:50 (9 commands) · full suite deferred to gate
- [x] T-M11-07 Discovery: what fix rounds cost and how to cut it — passed 2026-12-20 00:01 (3 commands)
- [ ] T-M11-08 Cards write changelog fragments that the release folds in — started 2026-12-20 00:04 · not verified yet · lane 2 · .claude/worktrees/T-M11-08

## Risks
- Trigger: after T-M11-02 a release refuses on a CI run that is red for a reason outside the release (a flaky job, an
  outage of the CI provider). What we do: the dry run names the job; we fix or re-run the job and run the dry run
  again — the guard is never bypassed, and a flaky test gets a friction row and a fix before new work.
- Trigger: a Codex release other than codex-cli 0.179.0 reads SessionStart output differently (the JSON is shown as
  text, or ignored). What we do: the NATIVE-AC-11 test pins our output form; we record the version and the observed
  behaviour in a friction row and adapt the adapter in a follow-up card — Claude's output never changes for it.
- Trigger: handoff reports a release in flight that is really abandoned (today v0.7.0: logged, never tagged, later
  commits on top). What we do: that is the intended reading of rule 5 — the line says HEAD is past the release commit
  and points at the dry run; the next release's log line ends it.
- Trigger: `touch-docs` lists so many docs that designers stop reading it. What we do: the list is capped at
  `LINT_LIMITS.listed`; if the first milestone after M11 shows it ignored (a verify refusal on a listed doc), we narrow
  `LINT_DOC_SKIP` or the matching in a follow-up card.
- Trigger: the source hygiene test finds an unused import or a duplicate export added by an earlier M11 card in a file
  outside T-M11-06's `touch`. What we do: T-M11-06 stops and reports; the designer widens its `touch` with
  `npm run task:sync-plan` rather than the builder editing outside it.
- Trigger: the owner picks option (b) or (c) of D-045. What we do: T-M11-08 is cut with `task:approve -- M11 --budget
  cut`, or rewritten for (c) and re-linted; F-022 is closed as the decision says.
- Trigger: the discovery's verdict is "build". What we do: it becomes an idea or a card of a later milestone after the
  owner's Go — never an M11 card.
