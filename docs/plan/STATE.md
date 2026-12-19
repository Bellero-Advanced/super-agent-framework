# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M10 Keep active work when adding SAF — cards done 1/2

- In progress: **T-M10-02** Run the LWF bridge tests from the real Windows temporary directory — started 2026-12-19 22:05 · not verified yet · lane 2 · .claude/worktrees/T-M10-02
- Next: none — only cards in progress remain
- budget 1 · planned 1 · added 1 (fix 1)

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M10-01](tasks/M10/T-M10-01.md) | Install current SAF beside active LWF work without moving cards | ✓ passed | [T-M10-01.json](evidence/T-M10-01.json) · passed 2026-12-19 13:30 (5 commands) · full suite deferred to gate |
| [T-M10-02](tasks/M10/T-M10-02.md) | Run the LWF bridge tests from the real Windows temporary directory | ▶ in progress | [T-M10-02.json](evidence/T-M10-02.json) · started 2026-12-19 22:05 · not verified yet |

### Exit gates of M10 (checked with `npm run task:verify -- M10`)

| Gate | Criterion | Result |
|---|---|---|
| cards | The bridge card passed verification and independent review. | manual check |
| owner-slice | Show the owner a LWF lane and a new SAF card side by side in a local fixture before external rollout. | ✓ passed 2026-12-19 21:46 |
| proof | Bridge tests pass with coverage and current approvals. | ✓ passed 2026-12-19 21:46 |
| quality | The installed copies match the kit and the project checks pass. | ✓ passed 2026-12-19 21:46 |
| rollout | Each of the three target projects has its own authorized rollout record, successful local dry run, matching before and after LWF lanes and changes, intact policies and a working SAF check. | manual check |
| demo | A separate native SAF project demonstrates a revenue decision under its own cards with verified evidence and independent review. Unknown payment holds the build. | manual check |

## Latest evidence

- T-M10-02 Run the LWF bridge tests from the real Windows temporary directory — started 2026-12-19 22:05 · not verified yet
- T-M8-05 See the same SAF warnings, skill triggers and reviewer limits in Codex after a safe sync — passed 2026-12-19 21:33 (8 commands) · full suite deferred to gate
- T-M9-03 Check how a paying customer can be reached profitably — passed 2026-12-19 14:01 (7 commands) · full suite deferred to gate
- T-M10-01 Install current SAF beside active LWF work without moving cards — passed 2026-12-19 13:30 (5 commands) · full suite deferred to gate
- T-M9-02 Hold dependent builds until the owner approves the evidence — passed 2026-12-19 13:12 (9 commands) · full suite deferred to gate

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
