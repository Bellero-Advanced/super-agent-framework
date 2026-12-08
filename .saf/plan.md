<!-- Generated from docs/plan/ by npm run task:state — do not edit: change cards in docs/plan/tasks/ or the milestone file, then run the command -->
# Plan: Super Agent Framework — M5 The owner sees progress, and work cannot bloat
Status: active
Source: `docs/plan/milestones/M5.md` · full status: `docs/plan/STATE.md` · a card becomes done only through `npm run task:verify -- <id>`
budget 10 · planned 10 · added 0

## Goal
Bring the lessons of AEGIZOR and GPS Thailand into SAF (owner order 2026-12-08, [brief](../../archive/M5-owner-brief.md),
[D-022](../../DECISIONS.md)). AEGIZOR was paused after a month: the engine proved 224 cards, yet the owner saw no
visible progress and the cost kept growing. After M5, every SAF project — this one first — has a **card budget** the
owner agreed to, with every added card carrying its reason and the owner asked once additions pass a threshold; a
**slice gate** that stops the milestone until the owner has seen something real; a report that **leads with what the
owner can see** and shows where the effort went; reviews that **stop after two failed rounds** and ask the owner;
**owner approvals** bound to the approved files; a rolling **review backlog**; a **card lint** that catches card
mistakes before start; and **standing orders** read literally. The companion tools **impeccable** and **graphify**
(owner order 2026-12-08 in the planning session) are detected and used by the agents without SAF ever installing or
running them. The first card unblocks releasing: `main` is red since the 0.2.0 release commit (friction F-019).

## Scope
- **Card budget for M5 itself: 10 planned cards** (`budget: 10`, brief idea 1 applied to SAF). Cards added after the
  owner's Go carry `added: <reason>` once T-M5-04 lands, and SAF asks the owner once additions reach the threshold of
  [D-023](../../DECISIONS.md) (b). Self-fix cards (D-017, on in this repository) count as added
- **Release blocker** ([spec rules 23–24](../../specs/auto-release.md), [D-030](../../DECISIONS.md), friction F-019):
  T-M5-01 — `policies.release.checks` runs before `--prepare` commits; this repository bumps every engine `VERSION`
  copy and stops pinning a literal version in the package test. Turns `main` green again, so it runs first. Built and
  reviewed with the `security-review` skill (it changes the release path)
- **Companion tools** ([spec](../../specs/companion-tools.md), [D-029](../../DECISIONS.md), owner order in the
  planning session): T-M5-02 — `saf companions` (detection only), agent sentences, `/saf-setup` shows the result,
  `docs/companions.md` with install, privacy and conflicts. D-013 unchanged: SAF never fetches, installs, pins or runs
  them. Placed second so the owner sees it before the slice gate
- **Owner approvals** ([spec](../../specs/owner-approvals.md), [D-024](../../DECISIONS.md), idea 5): T-M5-03 —
  `task:approve`, verify refuses a changed approved file, `--check` for gates. Budget, slice and stop answers are
  recorded through it, so it comes before them
- **Owner-visible progress** ([spec](../../specs/owner-progress.md), [D-023](../../DECISIONS.md), ideas 1, 2, 4):
  T-M5-04 (budget and added reasons) → T-M5-05 (slice gate and report lead) → T-M5-06 (effort view)
- **Review stop and taste cards** ([spec](../../specs/review-stop.md), [D-025](../../DECISIONS.md), idea 3):
  T-M5-07
- **Review backlog** ([spec](../../specs/review-backlog.md), [D-026](../../DECISIONS.md), idea 6): T-M5-08. From then
  on non-blocking review notes of M5 go to the backlog, not to `docs/plan/notes/`; until it lands they go to
  `docs/plan/notes/M5-review-notes.md` as before
- **Card lint** ([spec](../../specs/card-lint.md), [D-027](../../DECISIONS.md), idea 7, friction F-010 · F-015):
  T-M5-09 (L, four steps)
- **Standing orders** ([spec](../../specs/standing-orders.md), [D-028](../../DECISIONS.md), idea 14): T-M5-10 —
  last, because it adds the `live-order` rule to the lint
- Every card changes `kit/`, runs `npm run saf:refresh` and lists `npm run saf:refresh -- --check` in "Done when";
  every card adds its own line under `## Unreleased` in `CHANGELOG.md`; cards that add an engine script also list
  `package.json`, `examples/todo-api/package.json`, both CLAUDE templates and `CLAUDE.md` (the Commands block test)
- Not in M5 (see "Next milestones"): ideas 8–13 and 15–19 and the AEGIZOR comparisons

## Done When
- [ ] cards every card of M5 passed task:verify and has a spec review pass round recorded with task:review (or the owner's recorded accept after a held review) (manual check)
- [ ] owner-slice the owner has seen, on his own machine: saf companions reporting impeccable and graphify, the M5 budget line in the session summary and STATE.md, one of his answers recorded with task:approve, and task:report M5 opening with 'What the owner can see' (manual check)
- [ ] matrix every acceptance scenario of the M5 cards has a passing test
- [ ] lint every card that has not started yet (M4 and later) passes card lint
- [ ] approvals no owner-approved file changed after its approval
- [ ] release-workflow the release workflow publishes only through npm trusted publishing on a v* tag, after the guards step
- [ ] project-checks the project's own checks pass on Linux, macOS and Windows (CI matrix green)
- [ ] owner the owner tried the budget ask, a slice gate, a held review, the review backlog, card lint and a standing order in this repository, and accepts them (manual check)

## Task List
- [x] T-M5-01 A release commit is never made red: --prepare runs the release checks first, and this repository bumps every engine VERSION copy — passed 2026-12-08 10:40 (8 commands)
- [x] T-M5-02 saf companions shows whether impeccable and graphify are installed and how to add them, and the agents use them when present — passed 2026-12-08 10:50 (7 commands) · full suite deferred to gate
- [x] T-M5-03 task:approve records the owner's words and pick, and task:verify fails a card that changed a file the owner approved — passed 2026-12-08 11:01 (7 commands) · full suite deferred to gate
- [x] T-M5-04 Each milestone has a card budget: added cards carry a reason, and past the threshold SAF asks the owner before more added cards start — passed 2026-12-08 11:14 (8 commands) · full suite deferred to gate
- [x] T-M5-05 A slice gate stops the milestone until the owner has seen real progress, and the milestone report opens with what the owner can see — passed 2026-12-08 11:18 (8 commands) · full suite deferred to gate
- [x] T-M5-06 The milestone report shows where the effort went: starts, verify runs, review rounds and merge runs per card — passed 2026-12-08 11:35 (7 commands) · full suite deferred to gate
- [x] T-M5-07 After two failed review rounds a card is held until the owner picks more, accept, defer or cut, and taste cards list their options up front — passed 2026-12-08 11:45 (7 commands) · full suite deferred to gate
- [x] T-M5-08 Low-severity review findings go to a review backlog, and the next card that touches the file is shown them at start — passed 2026-12-08 11:50 (8 commands) · full suite deferred to gate
- [x] T-M5-09 task:lint finds card mistakes before a card starts, and task:start refuses a card with a lint error — passed 2026-12-08 12:01 (7 commands) · full suite deferred to gate
- [ ] T-M5-10 Standing orders are recorded with explicit exceptions, and a card that acts on a live system must name the orders that allow it — started 2026-12-08 12:06 · not verified yet · lane 1 · .claude/worktrees/T-M5-10

## Side lane (M4)
- [ ] T-M4-03 Reinstalling SAF into a project that already has a plan keeps docs/plan and its evidence in place

M4: no budget

## Risks
- **A broken engine blocks its own milestone:** each card is verified by the engine it changes (`saf:refresh` before
  verify). A wrong budget, slice or lint rule could refuse every later start — the card's tests cover the refusal and
  the way out (an approval, a `lint ok` mark), and `task:start --restart` / `task:abandon` stay available
- **More refusals annoy:** budget and slice refusals stop work on purpose. Wrong thresholds are data
  (`BUDGET_LIMITS`, `REVIEW_STOP`) the owner can change by a decision row, not by an agent
- **Lint false positives** (`pipe`, `touch-tests`) could block good cards — the `lint ok` mark exists for that, and
  warnings never block
- **Approvals are only as honest as the main session:** the engine cannot prove the owner said it (stated in the docs)
- **Companions are third-party:** graphify sends documents to the Claude API and can edit `CLAUDE.md`; impeccable asks
  to run a script. SAF only detects and documents; the guide says what to decline. Detection reads the home folder —
  reviewed with the `security-review` skill (read only, no link following, bounded search)
- **Release:** after M5 closes, SAF releases it by itself under D-015. The release commit now runs `npm test` before it
  is made (T-M5-01), so a red release commit should not happen again; 0.2.0 stays unpublished (D-030)
