# Work status (generated — do not edit by hand)

> Written by `npm run task:state` · `npm run task:start` · `npm run task:verify` from the files in `docs/plan/` · a card becomes "done" only through `npm run task:verify -- <id>` · how it works: [README.md](README.md)

## M6 AI-SDLC: the UX/UI loop and field fixes — cards done 13/14

- In progress: **T-M6-14** The merge lock knows a folder by any spelling of its path (the v0.5.0 release commit is red on macOS and Windows) — started 2026-12-15 06:22 · not verified yet · lane 1 · .claude/worktrees/T-M6-14
- Next: none — only cards in progress remain
- budget 12 · planned 12 · added 2 (self-fix 2)

| Card | Work | Status | Evidence |
|---|---|---|---|
| [T-M6-01](tasks/M6/T-M6-01.md) | Two cards that both add a CHANGELOG line can run side by side, and task:merge keeps both lines | ✓ passed | [T-M6-01.json](evidence/T-M6-01.json) · passed 2026-12-13 08:59 (7 commands) · full suite deferred to gate |
| [T-M6-02](tasks/M6/T-M6-02.md) | A long verify no longer fails on files another session or another card in progress changed, and a card's evidence keeps the numbers it names | ✓ passed | [T-M6-02.json](evidence/T-M6-02.json) · passed 2026-12-13 09:07 (7 commands) · full suite deferred to gate |
| [T-M6-03](tasks/M6/T-M6-03.md) | Agents stop the shells they started, never use git stash, report only after verify has finished, and tests stay out of other lanes' way | ✓ passed | [T-M6-03.json](evidence/T-M6-03.json) · passed 2026-12-13 09:20 (7 commands) · full suite deferred to gate |
| [T-M6-04](tasks/M6/T-M6-04.md) | A review becomes one short page the owner opens in a browser: verdict, scored axes, images side by side, findings | ✓ passed | [T-M6-04.json](evidence/T-M6-04.json) · passed 2026-12-13 09:21 (7 commands) · full suite deferred to gate |
| [T-M6-05](tasks/M6/T-M6-05.md) | A uxui-producer makes 2–3 HTML mock options of a screen before it is built, with screenshots when the project has Playwright | ✓ passed | [T-M6-05.json](evidence/T-M6-05.json) · passed 2026-12-13 09:36 (7 commands) · full suite deferred to gate |
| [T-M6-06](tasks/M6/T-M6-06.md) | A ux-reviewer scores mocks and built screens on heuristics, WCAG 2.2 AA, tokens, states and the picked option, recorded as a ux review round | ✓ passed | [T-M6-06.json](evidence/T-M6-06.json) · passed 2026-12-13 12:05 (7 commands) · full suite deferred to gate |
| [T-M6-07](tasks/M6/T-M6-07.md) | A milestone starts from a one-page problem brief, a discovery card can end in "do not build", and every risk names its trigger | ✓ passed | [T-M6-07.json](evidence/T-M6-07.json) · passed 2026-12-13 21:09 (8 commands) · full suite deferred to gate |
| [T-M6-08](tasks/M6/T-M6-08.md) | task:lint says when a card is not ready: no owner pick yet, an open owner question, no dev-server line on a UI card, or a project rule the card misses | ✓ passed | [T-M6-08.json](evidence/T-M6-08.json) · passed 2026-12-13 21:29 (7 commands) · full suite deferred to gate |
| [T-M6-09](tasks/M6/T-M6-09.md) | task:new hands out card ids no two sessions can share, and a running task:merge cannot be committed into halfway | ✓ passed | [T-M6-09.json](evidence/T-M6-09.json) · passed 2026-12-13 21:56 (8 commands) · full suite deferred to gate |
| [T-M6-10](tasks/M6/T-M6-10.md) | task:report shows flow numbers measured from evidence, task:retro writes a retro note with three lines for the owner, and docs/ai-sdlc.md maps the life cycle | ✓ passed | [T-M6-10.json](evidence/T-M6-10.json) · passed 2026-12-13 22:13 (9 commands) · full suite deferred to gate |
| [T-M6-11](tasks/M6/T-M6-11.md) | The release workflow waits long enough for npm to show a just-published package, and a release check is never reported as timed out by mistake | ✓ passed | [T-M6-11.json](evidence/T-M6-11.json) · passed 2026-12-13 21:13 (8 commands) · full suite deferred to gate |
| [T-M6-12](tasks/M6/T-M6-12.md) | The M4 review findings are closed: broken evidence never crashes STATE.md, packs never replace a hand-written skill, a reinstall never touches the plan, and the setup docs say what setup does | ✓ passed | [T-M6-12.json](evidence/T-M6-12.json) · passed 2026-12-14 16:52 (10 commands) · full suite deferred to gate |
| [T-M6-13](tasks/M6/T-M6-13.md) | check-secrets does not report sk- inside a word (a URL slug) as an OpenAI key | ✓ passed | [T-M6-13.json](evidence/T-M6-13.json) · passed 2026-12-12 04:24 (5 commands) · full suite deferred to gate |
| [T-M6-14](tasks/M6/T-M6-14.md) | The merge lock knows a folder by any spelling of its path (the v0.5.0 release commit is red on macOS and Windows) | ▶ in progress | [T-M6-14.json](evidence/T-M6-14.json) · started 2026-12-15 06:22 · not verified yet |

### Exit gates of M6 (checked with `npm run task:verify -- M6`)

| Gate | Criterion | Result |
|---|---|---|
| cards | every card of M6 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) | manual check |
| owner-slice | the owner has seen, on his own machine and in a UI project of his choice: a uxui-producer mock set of one screen (2–3 options, with screenshots when the project has Playwright, otherwise the HTML pages), the ux-reviewer's review page of it opened in a browser, and his pick recorded with task:approve --pick | ✓ passed 2026-12-14 18:02 |
| matrix | every acceptance scenario of the M6 cards has a passing test | ✓ passed 2026-12-14 18:02 |
| lint | every card that has not started yet (M6 and later) passes card lint | ✓ passed 2026-12-14 18:02 |
| approvals | no owner-approved file changed after its approval | ✓ passed 2026-12-14 18:02 |
| release-workflow | the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step, and its registry wait fits the job | ✓ passed 2026-12-14 18:02 |
| project-checks | the project's own checks pass on Linux, macOS and Windows (CI matrix green) | ✓ passed 2026-12-14 18:02 |
| owner | the owner tried the UX/UI loop end to end, task:new, a parallel pair of cards that both changed CHANGELOG.md, the ready lint, the M6 flow numbers in task:report M6 and the M6 retro note, and accepts them | manual check |

## Latest evidence

- T-M6-14 The merge lock knows a folder by any spelling of its path (the v0.5.0 release commit is red on macOS and Windows) — started 2026-12-15 06:22 · not verified yet
- T-M6-12 The M4 review findings are closed: broken evidence never crashes STATE.md, packs never replace a hand-written skill, a reinstall never touches the plan, and the setup docs say what setup does — passed 2026-12-14 16:52 (10 commands) · full suite deferred to gate
- T-M6-10 task:report shows flow numbers measured from evidence, task:retro writes a retro note with three lines for the owner, and docs/ai-sdlc.md maps the life cycle — passed 2026-12-13 22:13 (9 commands) · full suite deferred to gate
- T-M6-09 task:new hands out card ids no two sessions can share, and a running task:merge cannot be committed into halfway — passed 2026-12-13 21:56 (8 commands) · full suite deferred to gate
- T-M6-08 task:lint says when a card is not ready: no owner pick yet, an open owner question, no dev-server line on a UI card, or a project rule the card misses — passed 2026-12-13 21:29 (7 commands) · full suite deferred to gate

## Other milestones

- M0 SAF setup works in this repo — done
- M1 v0.1.0 public release — done
- M2 Roadmap: next — done
- M3 SAF builds itself — done
- M4 Skill packs and reinstall — done
- M5 The owner sees progress, and work cannot bloat — done
- M7 Creative and domain packs — planned
- M8 Ideas, machine care and live work — planned
