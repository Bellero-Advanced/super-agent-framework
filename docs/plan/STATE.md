# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M7 Several active milestones, machine room, packs and live work — cards done 29/31

- In progress: **T-M7-31** Recognize Windows worktrees in pause, resume and provider handoff — started 2026-12-19 12:24 · not verified yet · lane 2 · .claude/worktrees/T-M7-31 · **T-M7-32** Keep edit, merge-lock and pack warning checks portable on Windows — started 2026-12-19 12:24 · not verified yet · lane 3 · .claude/worktrees/T-M7-32
- Next: none — only cards in progress remain
- budget 25 · planned 24 · added 7 (scope 2, self-fix 3, split 2)

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M7-01](tasks/M7/T-M7-01.md) | A merge is judged by the engine it brings in, not by the main folder's older engine (E15) | ✓ passed | [T-M7-01.json](evidence/T-M7-01.json) · passed 2026-12-15 14:02 (7 commands) · full suite deferred to gate |
| [T-M7-02](tasks/M7/T-M7-02.md) | Several milestones can be active at once, and their cards start side by side without colliding | ✓ passed | [T-M7-02.json](evidence/T-M7-02.json) · passed 2026-12-15 14:22 (7 commands) · full suite deferred to gate |
| [T-M7-05](tasks/M7/T-M7-05.md) | The code-lane cap comes from the machine: lanes.code auto counts cores, free memory and free disk | ✓ passed | [T-M7-05.json](evidence/T-M7-05.json) · passed 2026-12-15 14:26 (7 commands) · full suite deferred to gate |
| [T-M7-03](tasks/M7/T-M7-03.md) | STATE.md, the plan mirror, the session summary and the probe show every active milestone | ✓ passed | [T-M7-03.json](evidence/T-M7-03.json) · passed 2026-12-15 14:39 (7 commands) · full suite deferred to gate |
| [T-M7-04](tasks/M7/T-M7-04.md) | Exit gates, task:culprit and task:release work per milestone while other milestones stay active | ✓ passed | [T-M7-04.json](evidence/T-M7-04.json) · passed 2026-12-15 14:52 (7 commands) · full suite deferred to gate |
| [T-M7-06](tasks/M7/T-M7-06.md) | saf doctor shows free disk, memory, load, leaked temp folders, stale worktrees and lane room | ✓ passed | [T-M7-06.json](evidence/T-M7-06.json) · passed 2026-12-15 14:59 (7 commands) · full suite deferred to gate |
| [T-M7-07](tasks/M7/T-M7-07.md) | Docs, templates and the designer agent explain several active milestones and machine lane room | ✓ passed | [T-M7-07.json](evidence/T-M7-07.json) · passed 2026-12-15 16:01 (7 commands) · full suite deferred to gate |
| [T-M7-08](tasks/M7/T-M7-08.md) | Adopting SAF keeps the project's CLAUDE.md rules and DECISIONS rows binding (E29) | ✓ passed | [T-M7-08.json](evidence/T-M7-08.json) · passed 2026-12-15 14:10 (7 commands) · full suite deferred to gate |
| [T-M7-09](tasks/M7/T-M7-09.md) | A project on a look-alike tool moves to SAF along one documented, checked path (E14, E30) | ✓ passed | [T-M7-09.json](evidence/T-M7-09.json) · passed 2026-12-15 16:20 (7 commands) · full suite deferred to gate |
| [T-M7-10](tasks/M7/T-M7-10.md) | Discovery: which AEGIZOR mechanisms, the drift probe and a ship step SAF should build | ✓ passed | [T-M7-10.json](evidence/T-M7-10.json) · passed 2026-12-15 13:59 (3 commands) |
| [T-M7-20](tasks/M7/T-M7-20.md) | Project guards that saf upgrade never touches: an extension folder and project rules for the Bash hook | ✓ passed | [T-M7-20.json](evidence/T-M7-20.json) · passed 2026-12-16 03:29 (7 commands) · full suite deferred to gate |
| [T-M7-21](tasks/M7/T-M7-21.md) | Edits outside touch are refused when they happen, and agent files keep their mandatory text | ✓ passed | [T-M7-21.json](evidence/T-M7-21.json) · passed 2026-12-16 03:47 (7 commands) · full suite deferred to gate |
| [T-M7-18](tasks/M7/T-M7-18.md) | Fix rounds run the card's own tests, and an interrupted or broken-infrastructure run cleans up and says not measured | ✓ passed | [T-M7-18.json](evidence/T-M7-18.json) · passed 2026-12-16 04:10 (7 commands) · full suite deferred to gate |
| [T-M7-19](tasks/M7/T-M7-19.md) | A lane reads the main folder's card and spec during a fix round, and lane tests get a committed test env | ✓ passed | [T-M7-19.json](evidence/T-M7-19.json) · passed 2026-12-16 04:26 (7 commands) · full suite deferred to gate |
| [T-M7-16](tasks/M7/T-M7-16.md) | Self-driving loop: free lanes are dispatched without waiting for an event, and watch cards hold no lane | ✓ passed | [T-M7-16.json](evidence/T-M7-16.json) · passed 2026-12-16 04:40 (7 commands) · full suite deferred to gate |
| [T-M7-11](tasks/M7/T-M7-11.md) | Idea bank: /saf idea files an idea with fixed criteria, and only the owner promotes one | ✓ passed | [T-M7-11.json](evidence/T-M7-11.json) · passed 2026-12-16 04:52 (6 commands) · full suite deferred to gate |
| [T-M7-12](tasks/M7/T-M7-12.md) | saf pause and saf resume close and reopen the work from one resume note | ✓ passed | [T-M7-12.json](evidence/T-M7-12.json) · passed 2026-12-17 21:08 (6 commands) · full suite deferred to gate |
| [T-M7-13](tasks/M7/T-M7-13.md) | Builder and reviewer pairing by risk: never the same model and context, a stronger second fix round | ✓ passed | [T-M7-13.json](evidence/T-M7-13.json) · passed 2026-12-17 21:30 (7 commands) · full suite deferred to gate |
| [T-M7-14](tasks/M7/T-M7-14.md) | Live-action log and AI decision log: one append-only row each, checked at the gate | ✓ passed | [T-M7-14.json](evidence/T-M7-14.json) · passed 2026-12-17 21:48 (7 commands) · full suite deferred to gate |
| [T-M7-15](tasks/M7/T-M7-15.md) | Privacy lint finds personal data in fixtures, screenshots and logs before a repository goes public | ✓ passed | [T-M7-15.json](evidence/T-M7-15.json) · passed 2026-12-17 22:08 (6 commands) · full suite deferred to gate |
| [T-M7-17](tasks/M7/T-M7-17.md) | Gates that need time after release: clean days, a missed scheduled run, the outcome check, post-ship evidence | ✓ passed | [T-M7-17.json](evidence/T-M7-17.json) · passed 2026-12-17 22:35 (7 commands) · full suite deferred to gate |
| [T-M7-28](tasks/M7/T-M7-28.md) | Safely preview, install and update shipped skill packs | ✓ passed | [T-M7-28.json](evidence/T-M7-28.json) · passed 2026-12-19 11:03 (7 commands) · full suite deferred to gate |
| [T-M7-29](tasks/M7/T-M7-29.md) | Recover installed skill ownership without retiring configured packs | ✓ passed | [T-M7-29.json](evidence/T-M7-29.json) · passed 2026-12-19 11:38 (7 commands) · full suite deferred to gate |
| [T-M7-23](tasks/M7/T-M7-23.md) | Creative pack: art-producer, art-reviewer, an image ledger with a budget and the art review page | ✓ passed | [T-M7-23.json](evidence/T-M7-23.json) · passed 2026-12-19 11:54 (8 commands) · full suite deferred to gate |
| [T-M7-25](tasks/M7/T-M7-25.md) | Domain packs: store release, hardware quirks, owner switches, maintenance and DR, submodule deploy, DB migration | ✓ passed | [T-M7-25.json](evidence/T-M7-25.json) · passed 2026-12-19 12:02 (6 commands) · full suite deferred to gate |
| [T-M7-24](tasks/M7/T-M7-24.md) | saf:refresh re-renders this repo's own files, and the friction and backlog rows left from M6 are closed | ✓ passed | [T-M7-24.json](evidence/T-M7-24.json) · passed 2026-12-15 14:01 (9 commands) · full suite deferred to gate |
| [T-M7-26](tasks/M7/T-M7-26.md) | Shared Claude Code and Codex setup, handoff and independent review | ✓ passed | [T-M7-26.json](evidence/T-M7-26.json) · passed 2026-12-19 10:08 (6 commands) · full suite deferred to gate |
| [T-M7-27](tasks/M7/T-M7-27.md) | Native Codex roles, skills and hooks for SAF projects | ✓ passed | [T-M7-27.json](evidence/T-M7-27.json) · passed 2026-12-19 10:14 (7 commands) · full suite deferred to gate |
| [T-M7-30](tasks/M7/T-M7-30.md) | Check the Git release instant with either UTC spelling in the time-gate test | ✓ passed | [T-M7-30.json](evidence/T-M7-30.json) · passed 2026-12-19 12:19 (5 commands) · full suite deferred to gate |
| [T-M7-31](tasks/M7/T-M7-31.md) | Recognize Windows worktrees in pause, resume and provider handoff | ▶ in progress | [T-M7-31.json](evidence/T-M7-31.json) · started 2026-12-19 12:24 · not verified yet |
| [T-M7-32](tasks/M7/T-M7-32.md) | Keep edit, merge-lock and pack warning checks portable on Windows | ▶ in progress | [T-M7-32.json](evidence/T-M7-32.json) · started 2026-12-19 12:24 · not verified yet |

### Exit gates of M7 (checked with `npm run task:verify -- M7`)

| Gate | Criterion | Result |
|---|---|---|
| cards | every card of M7 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) | manual check |
| owner-slice | the owner has seen, on his own machine: two milestones set active at once, task:next --parallel interleaving their cards, STATE.md and the session summary showing both, a card of each running side by side, and saf doctor (npm run task:doctor) reporting the lane room that lanes.code auto used | ✓ passed 2026-12-19 12:22 |
| matrix | every acceptance scenario of the M7 cards has a passing test | ✓ passed 2026-12-19 12:22 |
| lint | every card that has not started yet (M7 and later) passes card lint | ✓ passed 2026-12-19 12:22 |
| approvals | no owner-approved file changed after its approval | ✓ passed 2026-12-19 12:22 |
| release-workflow | the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step, and its registry wait fits the job | ✓ passed 2026-12-19 12:22 |
| project-checks | the project's own checks pass on Linux, macOS and Windows (CI matrix green) | ✓ passed 2026-12-19 12:22 |
| owner | the owner tried, in this repository or one of his projects, two active milestones through their exit gates, saf doctor, pause and resume, the idea bank, the live-action log, the privacy lint, the self-driving loop, a quick fix round, a project Bash rule in tools/saf-local, the creative pack's art review page and one domain pack, and accepts them | manual check |

## Latest evidence

- T-M7-32 Keep edit, merge-lock and pack warning checks portable on Windows — started 2026-12-19 12:24 · not verified yet
- T-M7-31 Recognize Windows worktrees in pause, resume and provider handoff — started 2026-12-19 12:24 · not verified yet
- T-M7-30 Check the Git release instant with either UTC spelling in the time-gate test — passed 2026-12-19 12:19 (5 commands) · full suite deferred to gate
- T-M7-25 Domain packs: store release, hardware quirks, owner switches, maintenance and DR, submodule deploy, DB migration — passed 2026-12-19 12:02 (6 commands) · full suite deferred to gate
- T-M7-23 Creative pack: art-producer, art-reviewer, an image ledger with a budget and the art review page — passed 2026-12-19 11:54 (8 commands) · full suite deferred to gate

## Other milestones

- M0 SAF setup works in this repo — done
- M1 v0.1.0 public release — done
- M2 Roadmap: next — done
- M3 SAF builds itself — done
- M4 Skill packs and reinstall — done
- M5 The owner sees progress, and work cannot bloat — done
- M6 AI-SDLC: the UX/UI loop and field fixes — done
