<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M6 AI-SDLC: the UX/UI loop and field fixes
Status: active
Source: `docs/plan/milestones/M6.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 12 · planned 12 · added 2 (self-fix 2)

## Goal
Owner order 2026-12-12: SAF follows an AI-native software life cycle. The research
([M6 research note](../notes/M6-research.md)) found SAF already strong in the middle (specs, cards, proof, a reviewer
who is not the builder, owner approvals pinned by hash) and thin at both ends. After M6, a UI screen is **seen before
it is built**: a `uxui-producer` makes two or three HTML mock options (with screenshots when the project has
Playwright, no API key ever), a `ux-reviewer` scores them on one short page (heuristics, WCAG 2.2 AA, tokens, states,
match with the pick), and the owner's pick is pinned. A milestone starts from a **problem brief**, a card may be a
**discovery card** that ends in "do not build", "ready" is a **lint, not a meeting**, and a milestone closes with
**flow numbers measured from evidence** and a **retro note** — no estimates. In the same milestone, every **fix now**
row of the field feedback from two real projects ([December 2026](../feedback/field-2026-12.md)) is fixed, and the
work left from M4 (friction F-026 and the M4 review-backlog rows B-113 … B-142) is closed.
Decision: [D-031](../../DECISIONS.md) (proposed — the plan follows option a until the owner answers).

## Scope
- **Shared append-only files** ([spec](../../specs/parallel-sessions.md) rules 1–4, field G3, friction F-022):
  T-M6-01 — first, because from then on M6's own cards stop overlapping on `CHANGELOG.md`
- **Verify counts only the card's own work; evidence keeps named lines** ([spec](../../specs/verify-evidence.md),
  field G1, G1b and G7, friction F-020 · F-012): T-M6-02 (L) — second, so M6's own designer amendments stop failing
  cards
- **Agent rules** ([spec](../../specs/agent-instructions.md) rules 8–12, field G5 · E1 · E5 · E13 · G8): T-M6-03
- **The UX/UI loop** ([spec](../../specs/ux-loop.md), D-032 · D-033 · D-034): T-M6-04 (the generic review page
  `task:page` — M7 reuses it for art) → T-M6-05 (`uxui-producer`, `task:mocks`, L) → T-M6-06 (`ux-reviewer`, the
  `ux` review axis)
- **Life-cycle artifacts** ([spec](../../specs/sdlc-artifacts.md)): T-M6-07 (problem brief, discovery card,
  pre-mortem prompt) · T-M6-08 (definition-of-ready lint, `dev_server:` for field E10, `workflow.lintRequires` for
  field G6 and friction F-010, L) · T-M6-10 (flow metrics, `task:retro`, the `docs/ai-sdlc.md` page, L)
- **Card ids and the merge lock** ([spec](../../specs/parallel-sessions.md) rules 5–11, field G10 · E3, D-035):
  T-M6-09 (L)
- **Release wait** ([spec](../../specs/auto-release.md) rules 18 and 25–27, friction F-026, backlog B-113 · B-114):
  T-M6-11
- **M4 cleanup** ([skill-packs](../../specs/skill-packs.md) rules 13, 14, 17 · [setup-rerun](../../specs/setup-rerun.md)
  rule 37): T-M6-12 (L) folds the 27 other open M4 rows B-115 … B-142 (B-117 was already folded by T-M4-03)
- Every card that changes the engine changes `kit/`, runs `npm run saf:refresh` and lists
  `npm run saf:refresh -- --check` in "Done when"; cards that add an engine script also list `package.json`,
  `examples/todo-api/package.json`, `generate.mjs`, both CLAUDE templates and `CLAUDE.md` (the Commands block test).
  Every card adds its own line under `## Unreleased` in `CHANGELOG.md` — after T-M6-01 that line no longer blocks
  parallel lanes
- Not in M6: the old M6 scope (idea bank, `saf doctor`, pause/resume, builder/reviewer pairing, live-action log, drift
  probe, privacy lint, self-driving loop, gates after release, AEGIZOR comparisons) and the roadmap rows G4, E9, E12 —
  moved to [M8](M8.md) (D-031); generated images and the art review — [M7](M7.md)

### Field feedback placement

| Row | Card | Row | Card |
|---|---|---|---|
| G1 · G1b | T-M6-02 | E1 | T-M6-03 |
| G3 | T-M6-01 (watch-card half → M8) | E3 | T-M6-09 |
| G5 | T-M6-03 | E5 | T-M6-03 |
| G6 | T-M6-08 | E10 | T-M6-08 |
| G7 | T-M6-02 | E13 | T-M6-03 |
| G8 | T-M6-03 (docs only) | G4 · E9 · E12 | M8 (roadmap rows) |
| G10 | T-M6-09 | G2 · E2 · E7 · E8 · E11 | won't do (no card) |

G9, E4 and E6 are roadmap rows outside M6 and M8 (`ROADMAP.md`, "Later").

## Done When
- [ ] cards every card of M6 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) (manual check)
- [x] owner-slice the owner has seen, on his own machine and in a UI project of his choice: a uxui-producer mock set of one screen (2–3 options, with screenshots when the project has Playwright, otherwise the HTML pages), the ux-reviewer's review page of it opened in a browser, and his pick recorded with task:approve --pick (manual check)
- [x] matrix every acceptance scenario of the M6 cards has a passing test
- [x] lint every card that has not started yet (M6 and later) passes card lint
- [x] approvals no owner-approved file changed after its approval
- [x] release-workflow the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step, and its registry wait fits the job
- [x] project-checks the project's own checks pass on Linux, macOS and Windows (CI matrix green)
- [ ] owner the owner tried the UX/UI loop end to end, task:new, a parallel pair of cards that both changed CHANGELOG.md, the ready lint, the M6 flow numbers in task:report M6 and the M6 retro note, and accepts them (manual check)

## Task List
- [x] T-M6-01 Two cards that both add a CHANGELOG line can run side by side, and task:merge keeps both lines — passed 2026-12-13 08:59 (7 commands) · full suite deferred to gate
- [x] T-M6-02 A long verify no longer fails on files another session or another card in progress changed, and a card's evidence keeps the numbers it names — passed 2026-12-13 09:07 (7 commands) · full suite deferred to gate
- [x] T-M6-03 Agents stop the shells they started, never use git stash, report only after verify has finished, and tests stay out of other lanes' way — passed 2026-12-13 09:20 (7 commands) · full suite deferred to gate
- [x] T-M6-04 A review becomes one short page the owner opens in a browser: verdict, scored axes, images side by side, findings — passed 2026-12-13 09:21 (7 commands) · full suite deferred to gate
- [x] T-M6-05 A uxui-producer makes 2–3 HTML mock options of a screen before it is built, with screenshots when the project has Playwright — passed 2026-12-13 09:36 (7 commands) · full suite deferred to gate
- [x] T-M6-06 A ux-reviewer scores mocks and built screens on heuristics, WCAG 2.2 AA, tokens, states and the picked option, recorded as a ux review round — passed 2026-12-13 12:05 (7 commands) · full suite deferred to gate
- [x] T-M6-07 A milestone starts from a one-page problem brief, a discovery card can end in "do not build", and every risk names its trigger — passed 2026-12-13 21:09 (8 commands) · full suite deferred to gate
- [x] T-M6-08 task:lint says when a card is not ready: no owner pick yet, an open owner question, no dev-server line on a UI card, or a project rule the card misses — passed 2026-12-13 21:29 (7 commands) · full suite deferred to gate
- [x] T-M6-09 task:new hands out card ids no two sessions can share, and a running task:merge cannot be committed into halfway — passed 2026-12-13 21:56 (8 commands) · full suite deferred to gate
- [x] T-M6-10 task:report shows flow numbers measured from evidence, task:retro writes a retro note with three lines for the owner, and docs/ai-sdlc.md maps the life cycle — passed 2026-12-13 22:13 (9 commands) · full suite deferred to gate
- [x] T-M6-11 The release workflow waits long enough for npm to show a just-published package, and a release check is never reported as timed out by mistake — passed 2026-12-13 21:13 (8 commands) · full suite deferred to gate
- [x] T-M6-12 The M4 review findings are closed: broken evidence never crashes STATE.md, packs never replace a hand-written skill, a reinstall never touches the plan, and the setup docs say what setup does — passed 2026-12-14 16:52 (10 commands) · full suite deferred to gate
- [x] T-M6-13 check-secrets does not report sk- inside a word (a URL slug) as an OpenAI key — passed 2026-12-12 04:24 (5 commands) · full suite deferred to gate
- [ ] T-M6-14 The merge lock knows a folder by any spelling of its path (the v0.5.0 release commit is red on macOS and Windows) — started 2026-12-15 06:22 · not verified yet · lane 1 · .claude/worktrees/T-M6-14

## Risks
- **A broken engine blocks its own milestone.** Trigger: a card's change makes `task:verify`, `task:merge` or the lint
  refuse good work (T-M6-01, 02, 08 and 09 change exactly those). What we do: each card is verified by the engine it
  changes (`saf:refresh` before verify), its tests cover the refusal and the way out, and `task:start --restart` /
  `task:abandon` stay available
- **Ignoring plan files hides a real change.** Trigger: a card edits a spec it should not and verify says "not
  counted". What we do: only plan paths outside `touch`, only during the run or in plan-only commits; an uncommitted
  plan edit still counts; the evidence lists every ignored file and the reviewer reads it
- **The PreToolUse hook costs every Bash call.** Trigger: sessions feel slower or the hook blocks a harmless command.
  What we do: with no lock file the hook returns before parsing anything; it blocks only git sub-commands that write
  the main folder while a merge runs; D-035 offers the no-hook option
- **Screenshots run the project's own Playwright.** Trigger: a mock loads something from the network or a browser is
  missing. What we do: every non-`file:` request is aborted; a missing browser is an error with the project's own
  install hint; SAF never installs anything (D-033)
- **Twelve cards, four of them L.** Trigger: a card passes its size cap. What we do: the hard stop at 2 × the cap makes
  the designer split it (an added `split` card); the budget ask of D-023 comes at 3 added cards
- **The owner's answers can change the plan.** Trigger: he picks another option in D-031 … D-035. What we do: the
  cards follow the recommended options and name them; a different answer changes the named card before it starts
- **Release:** after M6 closes, SAF releases it by itself under D-015. Trigger: npm is slow again. What we do: T-M6-11
  makes the wait long enough and still bounded
