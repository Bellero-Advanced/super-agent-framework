<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M7 Several active milestones, machine room, packs and live work
Status: active
Source: `docs/plan/milestones/M7.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 25 · planned 24 · added 7 (scope 2, self-fix 3, split 2)

## Goal
Owner orders of 2026-12-15 ([D-036](../../DECISIONS.md), [D-037](../../DECISIONS.md), both decided): the planned M7
"Creative and domain packs" and M8 "Ideas, machine care and live work" are **one milestone**, and SAF lets **several
milestones be active at once, with no fixed count** — the only limits are that their cards never collide and that the
number of lanes follows the machine. After M7 the owner says Go on each milestone he wants running; `task:next
--parallel` interleaves their cards up to the lane room the machine has (`workflow.lanes.code: "auto"`, shown by
`saf doctor`); a merge is judged by the engine it brings in (field E15), so the engine can grow without hand
workarounds; a project moving onto SAF keeps its own rules (E29) and has a documented path from a look-alike tool. The
old M8 scope follows: the idea bank, pause and resume, builder/reviewer pairing by risk, the live-action and decision
logs, the privacy lint, the self-driving loop, gates after release, quick fix rounds and runs the machine broke, lane
plan sync, project guards that `saf upgrade` never touches — and the old M7: the creative pack with the art review
page and the domain packs, shipped under the D-013 trust model. Design defaults: [D-038](../../DECISIONS.md) (decided);
owner questions: D-039 (adopt), D-040 (where packs live), D-041 (pairing).

## Scope
- **Merge judged by the incoming engine** ([merge-allowed](../../specs/merge-allowed.md) rules 7–12; field E15,
  friction F-005 · F-023): T-M7-01 — first, so every later engine card merges cleanly
- **Several active milestones** ([multi-milestone](../../specs/multi-milestone.md); D-037, field E24, G22):
  T-M7-02 (plan, start, pick, dont_touch pairing) · T-M7-03 (state, mirror, summary, probe) · T-M7-04 (gates,
  culprit, release) · T-M7-07 (docs)
- **Lane room from the machine and `saf doctor`** ([machine-capacity](../../specs/machine-capacity.md); D-037, old M8
  idea 9): T-M7-05 · T-M7-06
- **Moving onto SAF** ([adopt-rules](../../specs/adopt-rules.md); field E29, E14, E30): T-M7-08 (owner question
  D-039) · T-M7-09
- **Discovery** (old M8 AEGIZOR comparisons, drift probe, field E21 ship step): T-M7-10 — may end in "do not build"
- **Project guards** ([extension-points](../../specs/extension-points.md); field E28, E16, E17, E22, backlog B-185,
  B-187): T-M7-20 · T-M7-21
- **Fix rounds and lanes** ([fix-rounds](../../specs/fix-rounds.md), [lane-sync](../../specs/lane-sync.md); field G19,
  G20, G12, E6): T-M7-18 · T-M7-19
- **Old M8 ideas**: self-driving loop ([self-driving](../../specs/self-driving.md); G4, G3, G23 (3)) T-M7-16 · idea
  bank ([idea-bank](../../specs/idea-bank.md)) T-M7-11 · pause/resume ([pause-resume](../../specs/pause-resume.md))
  T-M7-12 · pairing ([model-pairing](../../specs/model-pairing.md); E9, G17, G21) T-M7-13 · logs
  ([audit-logs](../../specs/audit-logs.md); E19) T-M7-14 · privacy ([privacy-lint](../../specs/privacy-lint.md))
  T-M7-15 · time gates ([time-gates](../../specs/time-gates.md); E12, E31) T-M7-17
- **Packs** ([skill-packs](../../specs/skill-packs.md) rules 18–22, [creative-pack](../../specs/creative-pack.md),
  [domain-packs](../../specs/domain-packs.md); D-040, field E26, E20 runbook, E27; backlog B-192): T-M7-28 · T-M7-29 · T-M7-23 ·
  T-M7-25
- **Cleanup** ([refresh-copies](../../specs/refresh-copies.md) rules 19–21, [owner-progress](../../specs/owner-progress.md)
  rule 10; friction F-028, F-014, F-029, F-032, F-004): T-M7-24

### Field feedback in M7

| Row | Card | Row | Card |
|---|---|---|---|
| E15 | T-M7-01 | E24 · G22 | T-M7-02 … T-M7-04 |
| E29 | T-M7-08 | E14 · E30 | T-M7-09 |
| E21 · drift probe · AEGIZOR comparisons | T-M7-10 (discovery) | E28 · E16 | T-M7-20 |
| E17 · E22 | T-M7-21 | G19 · G20 | T-M7-18 |
| G12 · E6 | T-M7-19 | G4 · G3 (watch half) · G23 (3) · G9 | T-M7-16 |
| E9 · G17 · G21 (1) | T-M7-13 | E19 | T-M7-14 |
| E12 · E31 | T-M7-17 | E26 | T-M7-23 |
| E20 (runbook) · E27 | T-M7-25 | E23 | already in SAF (pipes, prerun, dev_server); `risk` is T-M7-13 |

Not in M7: the "won't do" rows (G2, E2, E7 tools, E8, E11, E20 tools), E25 (size caps are already `workflow.sizes`),
G18 (1)(2), E4, E18, G23 (2) — see the [brief](../briefs/M7.md) "Out of scope".

## Done When
- [ ] cards every card of M7 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) (manual check)
- [x] owner-slice the owner has seen, on his own machine: two milestones set active at once, task:next --parallel interleaving their cards, STATE.md and the session summary showing both, a card of each running side by side, and saf doctor (npm run task:doctor) reporting the lane room that lanes.code auto used
- [x] matrix every acceptance scenario of the M7 cards has a passing test
- [x] lint every card that has not started yet (M7 and later) passes card lint
- [x] approvals no owner-approved file changed after its approval
- [x] release-workflow the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step, and its registry wait fits the job
- [x] project-checks the project's own checks pass on Linux, macOS and Windows (CI matrix green)
- [ ] owner the owner tried, in this repository or one of his projects, two active milestones through their exit gates, saf doctor, pause and resume, the idea bank, the live-action log, the privacy lint, the self-driving loop, a quick fix round, a project Bash rule in tools/saf-local, the creative pack's art review page and one domain pack, and accepts them (manual check)

## Task List
- [x] T-M7-01 A merge is judged by the engine it brings in, not by the main folder's older engine (E15) — passed 2026-12-15 14:02 (7 commands) · full suite deferred to gate
- [x] T-M7-02 Several milestones can be active at once, and their cards start side by side without colliding — passed 2026-12-15 14:22 (7 commands) · full suite deferred to gate
- [x] T-M7-05 The code-lane cap comes from the machine: lanes.code auto counts cores, free memory and free disk — passed 2026-12-15 14:26 (7 commands) · full suite deferred to gate
- [x] T-M7-03 STATE.md, the plan mirror, the session summary and the probe show every active milestone — passed 2026-12-15 14:39 (7 commands) · full suite deferred to gate
- [x] T-M7-04 Exit gates, task:culprit and task:release work per milestone while other milestones stay active — passed 2026-12-15 14:52 (7 commands) · full suite deferred to gate
- [x] T-M7-06 saf doctor shows free disk, memory, load, leaked temp folders, stale worktrees and lane room — passed 2026-12-15 14:59 (7 commands) · full suite deferred to gate
- [x] T-M7-07 Docs, templates and the designer agent explain several active milestones and machine lane room — passed 2026-12-15 16:01 (7 commands) · full suite deferred to gate
- [x] T-M7-08 Adopting SAF keeps the project's CLAUDE.md rules and DECISIONS rows binding (E29) — passed 2026-12-15 14:10 (7 commands) · full suite deferred to gate
- [x] T-M7-09 A project on a look-alike tool moves to SAF along one documented, checked path (E14, E30) — passed 2026-12-15 16:20 (7 commands) · full suite deferred to gate
- [x] T-M7-10 Discovery: which AEGIZOR mechanisms, the drift probe and a ship step SAF should build — passed 2026-12-15 13:59 (3 commands)
- [x] T-M7-20 Project guards that saf upgrade never touches: an extension folder and project rules for the Bash hook — passed 2026-12-16 03:29 (7 commands) · full suite deferred to gate
- [x] T-M7-21 Edits outside touch are refused when they happen, and agent files keep their mandatory text — passed 2026-12-16 03:47 (7 commands) · full suite deferred to gate
- [x] T-M7-18 Fix rounds run the card's own tests, and an interrupted or broken-infrastructure run cleans up and says not measured — passed 2026-12-16 04:10 (7 commands) · full suite deferred to gate
- [x] T-M7-19 A lane reads the main folder's card and spec during a fix round, and lane tests get a committed test env — passed 2026-12-16 04:26 (7 commands) · full suite deferred to gate
- [x] T-M7-16 Self-driving loop: free lanes are dispatched without waiting for an event, and watch cards hold no lane — passed 2026-12-16 04:40 (7 commands) · full suite deferred to gate
- [x] T-M7-11 Idea bank: /saf idea files an idea with fixed criteria, and only the owner promotes one — passed 2026-12-16 04:52 (6 commands) · full suite deferred to gate
- [x] T-M7-12 saf pause and saf resume close and reopen the work from one resume note — passed 2026-12-17 21:08 (6 commands) · full suite deferred to gate
- [x] T-M7-13 Builder and reviewer pairing by risk: never the same model and context, a stronger second fix round — passed 2026-12-17 21:30 (7 commands) · full suite deferred to gate
- [x] T-M7-14 Live-action log and AI decision log: one append-only row each, checked at the gate — passed 2026-12-17 21:48 (7 commands) · full suite deferred to gate
- [x] T-M7-15 Privacy lint finds personal data in fixtures, screenshots and logs before a repository goes public — passed 2026-12-17 22:08 (6 commands) · full suite deferred to gate
- [x] T-M7-17 Gates that need time after release: clean days, a missed scheduled run, the outcome check, post-ship evidence — passed 2026-12-17 22:35 (7 commands) · full suite deferred to gate
- [x] T-M7-28 Safely preview, install and update shipped skill packs — passed 2026-12-19 11:03 (7 commands) · full suite deferred to gate
- [x] T-M7-29 Recover installed skill ownership without retiring configured packs — passed 2026-12-19 11:38 (7 commands) · full suite deferred to gate
- [x] T-M7-23 Creative pack: art-producer, art-reviewer, an image ledger with a budget and the art review page — passed 2026-12-19 11:54 (8 commands) · full suite deferred to gate
- [x] T-M7-25 Domain packs: store release, hardware quirks, owner switches, maintenance and DR, submodule deploy, DB migration — passed 2026-12-19 12:02 (6 commands) · full suite deferred to gate
- [x] T-M7-24 saf:refresh re-renders this repo's own files, and the friction and backlog rows left from M6 are closed — passed 2026-12-15 14:01 (9 commands) · full suite deferred to gate
- [x] T-M7-26 Shared Claude Code and Codex setup, handoff and independent review — passed 2026-12-19 10:08 (6 commands) · full suite deferred to gate
- [x] T-M7-27 Native Codex roles, skills and hooks for SAF projects — passed 2026-12-19 10:14 (7 commands) · full suite deferred to gate
- [x] T-M7-30 Check the Git release instant with either UTC spelling in the time-gate test — passed 2026-12-19 12:19 (5 commands) · full suite deferred to gate
- [ ] T-M7-31 Recognize Windows worktrees in pause, resume and provider handoff — started 2026-12-19 12:24 · not verified yet · lane 2 · .claude/worktrees/T-M7-31
- [ ] T-M7-32 Keep edit, merge-lock and pack warning checks portable on Windows — started 2026-12-19 12:24 · not verified yet · lane 3 · .claude/worktrees/T-M7-32

## Risks
- **The largest milestone so far (25 cards).** Trigger: added cards reach the budget step (5 of 25), or the discovery
  card says build for more than one comparison. What we do: the budget rule asks the owner once (continue · cut ·
  split); the designer offers to split the packs (T-M7-28, T-M7-29, T-M7-23, T-M7-25) into their own milestone, which M7 itself
  makes possible to run beside the rest.
- **Several active milestones touch the engine's core files** (`plan.mjs`, `parallel.mjs`, `task.mjs`). Trigger: a
  review finds a one-milestone output changed (multi-milestone rule 11) or a test of the old behaviour fails. What we do:
  MMS-AC-09 is a byte-equal guard on every card of the group; a failing old test is fixed in the same card, never
  loosened.
- **The new engine cannot merge itself.** Trigger: T-M7-02 … T-M7-06 merge refused by the main folder's older engine
  (the F-005/F-023 class). What we do: T-M7-01 goes first; until it merges, a refused merge is recorded as friction and
  the card is merged with the documented workaround, never by editing evidence.
- **Lane room differs between sessions.** Trigger: two sessions start more lanes than the machine has room for. What we
  do: rooms are read at decision time and cards in progress are counted from tracked evidence (machine-capacity §4);
  `saf doctor` shows the numbers; an integer cap stays available.
- **Owner questions block cards.** Trigger: D-039 has no answer when T-M7-08 is next. What we do: T-M7-08 carries an
  `## Owner questions` item, so `task:next` skips it and every other card goes on; D-040 and D-041 are recommended
  defaults the cards follow unless the owner says otherwise.
- **Packs are third-party-style instructions** (D-013). Trigger: a pack skill tells an agent to download or run a tool.
  What we do: DOM-AC-03 and the pack format allow `.md` files only; the creative pack never names a provider endpoint
  and SAF never stores a key (D-033).
