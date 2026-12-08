# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M4 Skill packs and reinstall — cards done 4/5

- In progress: **T-M4-05** A card evidence file without a start time is reported as a plan problem, not a crash of setup or STATE.md — started 2026-12-08 15:14 · not verified yet · lane 1 · .claude/worktrees/T-M4-05
- Next: none — only cards in progress remain
- no budget

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M4-01](tasks/M4/T-M4-01.md) | Setup and upgrade install skill packs named in skills.external only when their content hash matches | ✓ passed | [T-M4-01.json](evidence/T-M4-01.json) · passed 2026-12-08 14:55 (9 commands) · full suite deferred to gate |
| [T-M4-02](tasks/M4/T-M4-02.md) | /saf-setup asks for skill packs from a folder, shows what each would install, and installs only after an explicit yes | ✓ passed | [T-M4-02.json](evidence/T-M4-02.json) · passed 2026-12-08 15:03 (7 commands) · full suite deferred to gate |
| [T-M4-03](tasks/M4/T-M4-03.md) | Reinstalling SAF into a project that already has a plan keeps docs/plan and its evidence in place | ✓ passed | [T-M4-03.json](evidence/T-M4-03.json) · passed 2026-12-08 15:10 (8 commands) · full suite deferred to gate |
| [T-M4-04](tasks/M4/T-M4-04.md) | A timed-out release check leaves no child process running (the v0.3.0 release commit is red on Windows) | ✓ passed | [T-M4-04.json](evidence/T-M4-04.json) · passed 2026-12-08 13:01 (7 commands) · full suite deferred to gate |
| [T-M4-05](tasks/M4/T-M4-05.md) | A card evidence file without a start time is reported as a plan problem, not a crash of setup or STATE.md | ▶ in progress | [T-M4-05.json](evidence/T-M4-05.json) · started 2026-12-08 15:14 · not verified yet |

### Exit gates of M4 (checked with `npm run task:verify -- M4`)

| Gate | Criterion | Result |
|---|---|---|
| cards | every card of M4 passed task:verify and a spec review pass round recorded with task:review | manual check |
| matrix | every acceptance scenario of the M4 cards (PACK-AC-04 … PACK-AC-08, RERUN-AC-21) has a passing test | ✓ passed 2026-12-08 15:13 |
| project-checks | the project's own checks pass on Linux, macOS and Windows (CI matrix green) | ✓ passed 2026-12-08 15:13 |
| owner | the owner installed a pinned local pack with /saf-setup, changed one of its files and saw upgrade refuse it with a warning, and reinstalled SAF into a project with a plan and saw docs/plan stay in place — and accepts them | manual check |

## Latest evidence

- T-M4-05 A card evidence file without a start time is reported as a plan problem, not a crash of setup or STATE.md — started 2026-12-08 15:14 · not verified yet
- T-M4-03 Reinstalling SAF into a project that already has a plan keeps docs/plan and its evidence in place — passed 2026-12-08 15:10 (8 commands) · full suite deferred to gate
- T-M4-02 /saf-setup asks for skill packs from a folder, shows what each would install, and installs only after an explicit yes — passed 2026-12-08 15:03 (7 commands) · full suite deferred to gate
- T-M4-01 Setup and upgrade install skill packs named in skills.external only when their content hash matches — passed 2026-12-08 14:55 (9 commands) · full suite deferred to gate
- T-M4-04 A timed-out release check leaves no child process running (the v0.3.0 release commit is red on Windows) — passed 2026-12-08 13:01 (7 commands) · full suite deferred to gate

## Other milestones

- M0 SAF setup works in this repo — done
- M1 v0.1.0 public release — done
- M2 Roadmap: next — done
- M3 SAF builds itself — done
- M5 The owner sees progress, and work cannot bloat — done
- M6 Ideas, machine care and live work — planned
- M7 Creative and domain packs — planned
