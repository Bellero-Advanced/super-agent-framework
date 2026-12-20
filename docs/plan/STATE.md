# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M12 Review evidence and safe maintenance — cards done 2/4

- In progress: **T-M12-03** Check fragments before release and restore them after failure — started 2026-12-20 12:43 · not verified yet · lane 2 · .claude/worktrees/T-M12-03 · **T-M12-04** Match the legacy folder spelling and explain rerun failures — started 2026-12-20 12:44 · not verified yet · lane 3 · .claude/worktrees/T-M12-04
- Next: none — only cards in progress remain
- budget 4 · planned 4 · added 0

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M12-01](tasks/M12/T-M12-01.md) | Remove the approved old CI logs and local backup bundles | ✓ passed | [T-M12-01.json](evidence/T-M12-01.json) · passed 2026-12-20 07:42 (5 commands) |
| [T-M12-02](tasks/M12/T-M12-02.md) | Show each spec rule with its code and test before review | ✓ passed | [T-M12-02.json](evidence/T-M12-02.json) · passed 2026-12-20 07:44 (7 commands) · full suite deferred to gate |
| [T-M12-03](tasks/M12/T-M12-03.md) | Check fragments before release and restore them after failure | ▶ in progress | [T-M12-03.json](evidence/T-M12-03.json) · started 2026-12-20 12:43 · not verified yet |
| [T-M12-04](tasks/M12/T-M12-04.md) | Match the legacy folder spelling and explain rerun failures | ▶ in progress | [T-M12-04.json](evidence/T-M12-04.json) · started 2026-12-20 12:44 · not verified yet |

### Exit gates of M12 (checked with `npm run task:verify -- M12`)

| Gate | Criterion | Result |
|---|---|---|
| cards | All four cards passed verification and independent review. | manual check |
| owner-slice | Show the cleanup audit and a builder report mapping numbered rules to code and tests. | manual check |
| quality | The installed copies agree, scenarios have tests and the full suite passes. | not checked |

## Latest evidence

- T-M12-04 Match the legacy folder spelling and explain rerun failures — started 2026-12-20 12:44 · not verified yet
- T-M12-03 Check fragments before release and restore them after failure — started 2026-12-20 12:43 · not verified yet
- T-M12-02 Show each spec rule with its code and test before review — passed 2026-12-20 07:44 (7 commands) · full suite deferred to gate
- T-M12-01 Remove the approved old CI logs and local backup bundles — passed 2026-12-20 07:42 (5 commands)
- T-M10-03 Take the legacy workflow name as a run-time bridge option — passed 2026-12-20 06:08 (5 commands) · full suite deferred to gate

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
- M11 Field upgrades: safer releases, provider parity, cheaper cards — done
