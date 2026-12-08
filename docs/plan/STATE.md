# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M5 The owner sees progress, and work cannot bloat — cards done 9/10

- In progress: **T-M5-10** Standing orders are recorded with explicit exceptions, and a card that acts on a live system must name the orders that allow it — started 2026-12-08 12:06 · not verified yet · lane 1 · .claude/worktrees/T-M5-10
- Next: none — only cards in progress remain
- budget 10 · planned 10 · added 0

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M5-01](tasks/M5/T-M5-01.md) | A release commit is never made red: --prepare runs the release checks first, and this repository bumps every engine VERSION copy | ✓ passed | [T-M5-01.json](evidence/T-M5-01.json) · passed 2026-12-08 10:40 (8 commands) |
| [T-M5-02](tasks/M5/T-M5-02.md) | saf companions shows whether impeccable and graphify are installed and how to add them, and the agents use them when present | ✓ passed | [T-M5-02.json](evidence/T-M5-02.json) · passed 2026-12-08 10:50 (7 commands) · full suite deferred to gate |
| [T-M5-03](tasks/M5/T-M5-03.md) | task:approve records the owner's words and pick, and task:verify fails a card that changed a file the owner approved | ✓ passed | [T-M5-03.json](evidence/T-M5-03.json) · passed 2026-12-08 11:01 (7 commands) · full suite deferred to gate |
| [T-M5-04](tasks/M5/T-M5-04.md) | Each milestone has a card budget: added cards carry a reason, and past the threshold SAF asks the owner before more added cards start | ✓ passed | [T-M5-04.json](evidence/T-M5-04.json) · passed 2026-12-08 11:14 (8 commands) · full suite deferred to gate |
| [T-M5-05](tasks/M5/T-M5-05.md) | A slice gate stops the milestone until the owner has seen real progress, and the milestone report opens with what the owner can see | ✓ passed | [T-M5-05.json](evidence/T-M5-05.json) · passed 2026-12-08 11:18 (8 commands) · full suite deferred to gate |
| [T-M5-06](tasks/M5/T-M5-06.md) | The milestone report shows where the effort went: starts, verify runs, review rounds and merge runs per card | ✓ passed | [T-M5-06.json](evidence/T-M5-06.json) · passed 2026-12-08 11:35 (7 commands) · full suite deferred to gate |
| [T-M5-07](tasks/M5/T-M5-07.md) | After two failed review rounds a card is held until the owner picks more, accept, defer or cut, and taste cards list their options up front | ✓ passed | [T-M5-07.json](evidence/T-M5-07.json) · passed 2026-12-08 11:45 (7 commands) · full suite deferred to gate |
| [T-M5-08](tasks/M5/T-M5-08.md) | Low-severity review findings go to a review backlog, and the next card that touches the file is shown them at start | ✓ passed | [T-M5-08.json](evidence/T-M5-08.json) · passed 2026-12-08 11:50 (8 commands) · full suite deferred to gate |
| [T-M5-09](tasks/M5/T-M5-09.md) | task:lint finds card mistakes before a card starts, and task:start refuses a card with a lint error | ✓ passed | [T-M5-09.json](evidence/T-M5-09.json) · passed 2026-12-08 12:01 (7 commands) · full suite deferred to gate |
| [T-M5-10](tasks/M5/T-M5-10.md) | Standing orders are recorded with explicit exceptions, and a card that acts on a live system must name the orders that allow it | ▶ in progress | [T-M5-10.json](evidence/T-M5-10.json) · started 2026-12-08 12:06 · not verified yet |

### Exit gates of M5 (checked with `npm run task:verify -- M5`)

| Gate | Criterion | Result |
|---|---|---|
| cards | every card of M5 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) | manual check |
| owner-slice | the owner has seen, on his own machine: saf companions reporting impeccable and graphify, the M5 budget line in the session summary and STATE.md, one of his answers recorded with task:approve, and task:report M5 opening with 'What the owner can see' | manual check |
| matrix | every acceptance scenario of the M5 cards has a passing test | not checked |
| lint | every card that has not started yet (M4 and later) passes card lint | not checked |
| approvals | no owner-approved file changed after its approval | not checked |
| release-workflow | the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step | not checked |
| project-checks | the project's own checks pass on Linux, macOS and Windows (CI matrix green) | not checked |
| owner | the owner tried the budget ask, a slice gate, a held review, the review backlog, card lint and a standing order in this repository, and accepts them | manual check |

## Side lane M4 Skill packs and reinstall — cards done 0/1

- In progress: none
- Next: T-M4-03 Reinstalling SAF into a project that already has a plan keeps docs/plan and its evidence in place
- no budget

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M4-03](tasks/M4/T-M4-03.md) | Reinstalling SAF into a project that already has a plan keeps docs/plan and its evidence in place | · not started | – |

## Latest evidence

- T-M5-10 Standing orders are recorded with explicit exceptions, and a card that acts on a live system must name the orders that allow it — started 2026-12-08 12:06 · not verified yet
- T-M5-09 task:lint finds card mistakes before a card starts, and task:start refuses a card with a lint error — passed 2026-12-08 12:01 (7 commands) · full suite deferred to gate
- T-M5-08 Low-severity review findings go to a review backlog, and the next card that touches the file is shown them at start — passed 2026-12-08 11:50 (8 commands) · full suite deferred to gate
- T-M5-07 After two failed review rounds a card is held until the owner picks more, accept, defer or cut, and taste cards list their options up front — passed 2026-12-08 11:45 (7 commands) · full suite deferred to gate
- T-M5-06 The milestone report shows where the effort went: starts, verify runs, review rounds and merge runs per card — passed 2026-12-08 11:35 (7 commands) · full suite deferred to gate

## Other milestones

- M0 SAF setup works in this repo — done
- M1 v0.1.0 public release — done
- M2 Roadmap: next — done
- M3 SAF builds itself — done
- M4 Skill packs and reinstall — planned
- M6 Ideas, machine care and live work — planned
- M7 Creative and domain packs — planned
