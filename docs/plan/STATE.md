# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M11 Field upgrades: safer releases, provider parity, cheaper cards — cards done 7/8

- In progress: **T-M11-08** Cards write changelog fragments that the release folds in — started 2026-12-20 00:04 · not verified yet · lane 2 · .claude/worktrees/T-M11-08
- Next: none — only cards in progress remain
- budget 8 · planned 8 · added 0

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M11-01](tasks/M11/T-M11-01.md) | Codex sessions start with the SAF status block | ✓ passed | [T-M11-01.json](evidence/T-M11-01.json) · passed 2026-12-19 23:03 (9 commands) · full suite deferred to gate |
| [T-M11-02](tasks/M11/T-M11-02.md) | A release is prepared only on a green CI run | ✓ passed | [T-M11-02.json](evidence/T-M11-02.json) · passed 2026-12-19 23:09 (13 commands) · full suite deferred to gate |
| [T-M11-03](tasks/M11/T-M11-03.md) | Handoff shows a release in flight | ✓ passed | [T-M11-03.json](evidence/T-M11-03.json) · passed 2026-12-19 23:24 (7 commands) · full suite deferred to gate |
| [T-M11-04](tasks/M11/T-M11-04.md) | Refresh keeps the example plan docs and the root commands block in step | ✓ passed | [T-M11-04.json](evidence/T-M11-04.json) · passed 2026-12-19 23:30 (10 commands) · full suite deferred to gate |
| [T-M11-05](tasks/M11/T-M11-05.md) | Lint names the docs that describe a card's touch files | ✓ passed | [T-M11-05.json](evidence/T-M11-05.json) · passed 2026-12-19 23:36 (8 commands) · full suite deferred to gate |
| [T-M11-06](tasks/M11/T-M11-06.md) | Checks for copied values, duplicate exports and unused imports | ✓ passed | [T-M11-06.json](evidence/T-M11-06.json) · passed 2026-12-19 23:50 (9 commands) · full suite deferred to gate |
| [T-M11-07](tasks/M11/T-M11-07.md) | Discovery: what fix rounds cost and how to cut it | ✓ passed | [T-M11-07.json](evidence/T-M11-07.json) · passed 2026-12-20 00:01 (3 commands) |
| [T-M11-08](tasks/M11/T-M11-08.md) | Cards write changelog fragments that the release folds in | ▶ in progress | [T-M11-08.json](evidence/T-M11-08.json) · started 2026-12-20 00:04 · not verified yet |

### Exit gates of M11 (checked with `npm run task:verify -- M11`)

| Gate | Criterion | Result |
|---|---|---|
| cards | Every card that started passed task:verify and an independent spec review; T-M11-08 only after the owner decided D-045 (cut or rewritten when the answer is not option a). | manual check |
| owner-slice | Show the owner, after the first two cards: a Codex session in this repository that opens with the SAF status block (hook completed, not Failed), and a release dry run that refuses with ✗ G-ci naming the red job while the commit's CI is not green. | manual check |
| proof | The new scenarios of cards 1–6 have passing tests, every started card names tested scenarios, lint and owner approvals hold. | not checked |
| discovery | The fix-round cost note exists and the discovery card's Outcome names a verdict (build an option, or do not build). | not checked |
| quality | The installed copies match the kit and the project checks pass. | not checked |

## Latest evidence

- T-M11-08 Cards write changelog fragments that the release folds in — started 2026-12-20 00:04 · not verified yet
- T-M11-07 Discovery: what fix rounds cost and how to cut it — passed 2026-12-20 00:01 (3 commands)
- T-M11-06 Checks for copied values, duplicate exports and unused imports — passed 2026-12-19 23:50 (9 commands) · full suite deferred to gate
- T-M11-05 Lint names the docs that describe a card's touch files — passed 2026-12-19 23:36 (8 commands) · full suite deferred to gate
- T-M11-04 Refresh keeps the example plan docs and the root commands block in step — passed 2026-12-19 23:30 (10 commands) · full suite deferred to gate

## Other milestones

- M0 SAF setup works in this repo — done
- M1 v0.1.0 public release — done
- M2 Roadmap: next — done
- M3 SAF builds itself — done
- M4 Skill packs and reinstall — done
- M5 The owner sees progress, and work cannot bloat — done
- M6 AI-SDLC: the UX/UI loop and field fixes — done
- M7 Several active milestones, machine room, packs and live work — done
- M8 Gemini handoff, trustworthy reviews and product decisions — done
- M9 Decide what deserves a build — done
- M10 Keep active work when adding SAF — done
