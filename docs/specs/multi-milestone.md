# Spec — several active milestones at once

Decisions: [D-037](../DECISIONS.md) (decided, owner order 2026-12-15: several milestones may be active at once, no fixed
count, limited only by collisions and the machine) and [D-038](../DECISIONS.md) (decided 2026-12-15 — the design defaults below). Cards: T-M7-02 (rules 1–10, 23) · T-M7-03 (rules 11–17) · T-M7-04
(rules 18–22) · T-M7-07 (rule 24). Field feedback ([December 2026](../plan/feedback/field-2026-12.md)): E24, G22.
Builds on [lane-caps.md](lane-caps.md), [parallel-sessions.md](parallel-sessions.md), [role-lanes.md](role-lanes.md),
[verify-evidence.md](verify-evidence.md), [owner-progress.md](owner-progress.md), [auto-release.md](auto-release.md),
[test-mode.md](test-mode.md) rules 22–27. The machine side (how many lanes) is [machine-capacity.md](machine-capacity.md).

## 1. Purpose

Today the plan refuses a second `status: active` milestone (`validatePlan` in `plan.mjs`): work that does not depend on
the active milestone can only borrow a lane through `side_cards` of a planned milestone, capped by
`workflow.sideLanes.max`. A real project (E24) needed one main milestone plus several side milestones, each with its own
lanes, and one active milestone blocked its move to SAF. After this spec any number of milestones may be active. What
limits the work is what already limits cards: two cards never run together when their files collide, the lane caps
count every card in progress whatever its milestone, and the number of code lanes comes from the machine
([machine-capacity.md](machine-capacity.md)). Each milestone keeps its own budget, slice gate, exit gates and release.

## 2. Rules

### Several active milestones

1. Any number of milestones may have `status: active`; the plan check no longer refuses a second one, and no setting or
   schema key limits the count. Only the owner moves a milestone to `active` or `done` (unchanged).
2. `activeMilestones(plan)` (`plan.mjs`) returns the active milestones in milestone order (by the number after `M`:
   `M2` before `M10`). Every engine command that read "the active milestone" reads all of them: `task:start`,
   `task:next` (with and without `--parallel`), the next proposal `task:merge` prints, `STATE.md`, `.saf/plan.md`, the
   session summary, the Stop hook, `task:probe`, `task:friction` (self-fix target), `task:new`.
3. A card can start when its milestone is active, or when it is a side card (rule 23). `task:start` of a card whose
   milestone is planned and not a side card refuses with a reason that names every active milestone (or says none is).
   With exactly one active milestone the refusal stays today's words (rule 11); the list is added only when no milestone
   or more than one is active, and then the words say "an active milestone", not "the active milestone".

### No collisions

4. Pick order (`task:next --parallel`): round robin over the active milestones in milestone order, so every active
   milestone gets a lane before any gets a second (D-038). A card's rank is the number of cards of its milestone that
   already hold a lane (in progress, or failed and waiting for a re-verify) plus the startable cards before it in that
   milestone; lower ranks come first, ties in milestone order; then the side cards as today. With one active milestone
   the order is exactly today's. `task:start` of a milestone card checks only the lane caps, as today (the pick order
   is advice to the person or session choosing; a side card still starts only in capacity the active milestones leave).
5. Two cards never run at the same time when the comparable `touch` of one (`comparableTouch` in `parallel.mjs`: the
   always-allowed and `workflow.sharedAppend` entries left out) overlaps the comparable `touch` (today) **or** the
   `dont_touch` of the other (new; both directions; field feedback G22). The skip reason is
   `touch overlaps dont_touch of <id>[ (in progress)] at <pairs>`. This holds inside one milestone and across
   milestones.
6. The lane caps are shared by every active milestone: the code-lane cap ([machine-capacity.md](machine-capacity.md))
   and the main-folder lane (exactly one card, [lane-caps.md](lane-caps.md) rule 2) count every card in progress, of
   any milestone. A milestone has no slots of its own.
7. `task:start` checks rules 5–6 against every card in progress, of any milestone, before it writes anything (as
   `parallelBlock` does today for the active milestone).
8. A self-fix card ([friction-log.md](friction-log.md), `task:friction`) belongs to the milestone of the card its
   friction entry names when that milestone is active, otherwise to the first active milestone; the check "a self-fix
   card belongs to the active milestone" accepts any active milestone. The self-fix limit counts per milestone.
9. `task:new <M>` is unchanged per milestone: on any active milestone it needs `--added <reason>`.
10. Budget asks, slice gates, owner waits and held reviews stay per milestone: an ask or a slice gate of one milestone
    refuses only that milestone's cards; the other active milestones go on.

### What everyone sees

11. With exactly one active milestone, `STATE.md`, `.saf/plan.md`, the session summary, `task:next` (text and `--json`)
    and the probe question are byte-equal to today's output for the same plan.
12. `STATE.md` with several active milestones: one block per active milestone in milestone order, each the block of
    today (heading, in progress, next, budget, slice, card table) under a heading from the text table
    (`activeHeading(id, title)` in `text.mjs`, en and th); then the side-lane blocks; then the milestone list.
13. `.saf/plan.md`: one mirror section (Goal · Scope · Done When · Task List · Risks) per active milestone, in milestone
    order.
14. The session summary: one group per active milestone in milestone order (milestone · done/total · in progress ·
    next · its budget and slice asks), then the side lanes. When more than `MULTI_LIMITS.summaryFull` (`plan.mjs`)
    milestones are active, each one after that many gets one line (id · done/total · in progress) so the summary
    stays short.
15. `task:next` without `--parallel`: one section per active milestone (`<id> — <n> card(s) can start:` …), then one
    `in progress:` line. `--json` with several active milestones: `{ milestones: [{ milestone, startable, waiting? }],
    active, waiting?, side }` (the top-level `waiting` holds side cards that wait for the owner, as today's key does); `task:next --parallel --json`: `milestones: [<ids>]` in place of `milestone`. With one active
    milestone both JSON shapes are today's (rule 11).
16. `task:probe`: with several active milestones the question asks for every active milestone with its done count and
    every card in progress; the answer passes only when it names each active milestone with its `<done>/<total>` and
    every card in progress.
17. The Stop hook's reminder lists main-folder cards in progress of every milestone (unchanged code path, now with
    cards of several milestones).

### Gates and releases

18. `npm run task:verify -- <M>` runs only `<M>`'s gates and counts only `<M>`'s cards (unchanged). It refuses, before
    any gate command, while a main-folder card of any milestone is in progress or the merge lock is held — the gate's
    commands run in the main folder and must not see another card's unfinished work. The refusal names the card (or
    the lock's card) and says to wait or abandon. Lane cards in progress do not stop it.
19. `task:culprit <M>`: a failing commit maps to a card of any milestone — the card id in the commit subject first,
    then the most overlap with the evidence `files.changed` of every card with evidence. When the card belongs to
    another milestone, the output names that milestone.
20. `task:release`: G-branch counts only main-folder cards in progress (a lane card works in its own worktree), and
    fails while the merge lock is held. `--prepare` and `--tag` hold the merge lock (`MERGE_LOCK`,
    [parallel-sessions.md](parallel-sessions.md) rule 8) from their first write until they end, so no `task:merge`
    lands between the release commit and its push; `task:merge` refuses meanwhile with the lock's holder `release <M>`.
21. The release dry run, and the release-log entry `--prepare` writes, list "also released": the ids of cards of other
    milestones whose id appears in a commit subject between the previous release tag and HEAD (none → the line is left
    out).
22. G-milestone stays as it is: when a card of another milestone merges after `<M>`'s gate, the guard already asks to
    run `task:verify <M>` again; the new gate runs on the code that will be released.

### Side cards

23. `side_cards` keep working unchanged for a planned milestone: they are walked after every active milestone's cards,
    `workflow.sideLanes.max` counts only side cards, and a side card of a milestone that becomes active is an ordinary
    card of it. Several active milestones are the way to run a whole milestone beside another; a side card lends one
    card of a milestone the owner has not said Go on.

### Docs

24. The plan README templates (en, th) and this repository's `docs/plan/README.md`, `docs/card-lifecycle.md`, the
    designer agent template and the `/saf` command templates (en, th) say: several milestones may be active; the owner
    says Go per milestone; what keeps their cards apart (rules 5–6); the pick order (rule 4); a gate waits for the main
    folder (rule 18); when to use a second active milestone and when a side card (rule 23). No text says "one active
    milestone at a time" any more.

## 3. Data

- `activeMilestones`, `MULTI_LIMITS`, the plan check, `startableMilestone`, `renderState`, `renderMirror`,
  `sessionContext`: `kit/tools-saf/lib/plan.mjs`
- pick order and pairing: `walkOrder`, `pickParallel`, `cardClash` in `kit/tools-saf/lib/parallel.mjs`
- `startCard` (`parallelBlock`), `verifyMilestone`, `mergeCard` (next proposal), `probeTarget`, `PROBE_QUESTION`:
  `kit/tools-saf/lib/task.mjs` · `task:next`: `kit/tools-saf/bin/saf.mjs`
- self-fix target: `kit/tools-saf/lib/friction.mjs` · culprit: `kit/tools-saf/lib/culprit.mjs` · release guards and
  the lock: `kit/tools-saf/lib/release.mjs`, `kit/tools-saf/lib/mergelock.mjs`
- headings and lines: `kit/tools-saf/lib/text.mjs` (en, th)

## 4. Edge cases and errors

- No active milestone → today's "no milestone is status: active" messages; side cards still start (unchanged).
- Two active milestones whose todo cards all overlap each other → the round robin starts one; the others wait with the
  overlap reason. Nothing is a plan error: overlaps are a matter of when, not whether.
- A card in progress of a milestone the owner set back to `planned` or `paused` → it is still in progress (verify,
  merge, abandon work); no new card of that milestone starts.
- A milestone moved to `done` while another stays active → its release goes through rule 20 while the other's lane
  cards keep running.
- Two machines, one branch: cards in progress are counted from tracked evidence wherever they started
  ([lane-caps.md](lane-caps.md) §4), so both machines see every milestone's cards.
- A gate refused by rule 18 writes no evidence.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| MMS-AC-01 | a plan with M1 and M2 both `status: active`, each with two todo cards | `task:state --check`; `task:start` of a card of each | no plan issue; both cards start (different files, lane room left) | unit |
| MMS-AC-02 | M1 active with cards A1, A2, A3; M2 active with B1, B2; nothing overlaps; code cap 3 | `task:next --parallel` | picked in the order A1, B1, A2 (round robin, milestone order); A3 and B2 skipped with "code lane is full" | unit |
| MMS-AC-19 | M1 active with A1 in progress and A2 todo; M2 active with B1 todo; nothing overlaps; code cap 2 | `task:next --parallel` | B1 picked; A2 skipped with "code lane is full" (M1 already holds a lane) | unit |
| MMS-AC-03 | M10 and M2 active | `activeMilestones` and `task:next` | M2 comes before M10 | unit |
| MMS-AC-04 | A1 (M1) in progress with `dont_touch: [src/b/**]`; B1 (M2) todo with `touch: [src/b/x.js]` (no touch overlap); then the same with the lists swapped | `task:next --parallel`; `task:start` of B1 | B1 skipped / refused with `touch overlaps dont_touch of A1 (in progress) at …` in both directions | unit |
| MMS-AC-05 | A1 (M1, main-folder role) in progress; B1 (M2, main-folder role) todo | `task:start` of B1 | refused: the main-folder lane is full, naming A1 | unit |
| MMS-AC-06 | M3 planned (no side cards), M1 and M2 active | `task:start` of a card of M3 | refused naming M1 and M2 as the active milestones | unit |
| MMS-AC-07 | M1 active with a slice gate whose ask is due; M2 active | `task:start` of a card of each | the M1 card refused with the slice ask; the M2 card starts | unit |
| MMS-AC-08 | an open `command-failed` friction entry naming a card of M2; M1 and M2 active; `workflow.selfFix: on` | the self-fix check of a card `self_fix: F-…` in M2 | accepted (no "belongs to the active milestone" issue); in a planned M3 it is refused | unit |
| MMS-AC-09 | the same plan with only M1 active, rendered before and after the card | `renderState`, `renderMirror`, `sessionContext`, `task:next --json` | byte-equal output (compat, rule 11) | unit |
| MMS-AC-10 | M1 and M2 active, a card of each in progress | `renderState`; `renderMirror`; `sessionContext` | two active blocks in milestone order with the text-table heading, each with its own in-progress card; two mirror sections; two summary groups | unit |
| MMS-AC-11 | `MULTI_LIMITS.summaryFull` + 1 active milestones | `sessionContext` | the last one gets a single line (id · done/total · in progress) | unit |
| MMS-AC-12 | M1 and M2 active; answers that name both with their counts and cards, and one that names only M1 | `task:probe` judge (`judgeProbe`) | the first passes, the second fails; with only M1 active the question text is today's | unit |
| MMS-AC-13 | a main-folder card of M2 in progress; then a held merge lock; then only a lane card of M2 in progress | `task:verify M1` | refused before any gate command naming the M2 card / the lock's card; with only the lane card the gates run | integration |
| MMS-AC-14 | M1's gate fails at a commit `merge(M2): T-M2-01 …` | `task:culprit M1` | names T-M2-01 and says it belongs to M2 | integration |
| MMS-AC-15 | M1 done and gated; a lane card of M2 in progress; then a main-folder card of M2 in progress | `task:release M1` (dry run) | G-branch passes with only the lane card; fails naming the main-folder card | unit |
| MMS-AC-16 | `task:release M1 --prepare` running (lock held by `release M1`) | `task:merge` of a lane card | exit 3 naming `release M1`; after the release ends the lock file is gone | integration |
| MMS-AC-17 | commits `merge(M2): T-M2-01 …` and `feat(M1): T-M1-02 …` after tag `v0.5.1`; releasing M1 | `task:release M1` dry run | an "also released" line names T-M2-01 and not T-M1-02 | unit |
| MMS-AC-18 | the plan README templates (en, th), `docs/card-lifecycle.md`, the designer and `/saf` templates | the docs test runs | each names several active milestones, the dont_touch pairing and the gate waiting for the main folder; none says one active milestone at a time | unit |

Every row fails on today's code: the plan check refuses a second active milestone, the pick walks one milestone,
`dont_touch` never stops a pairing, the gate and release ignore other milestones and the docs say one active at a time.
MMS-AC-09 is the exception: it is a guard that the one-milestone output does not change, and it passes by design before
and after.

## 6. Out of scope

- Lanes of their own per milestone (a milestone has no slots; rule 6)
- More than one card in the main folder (lane-caps rule 2) — a docs-only designer card in a worktree is a separate
  question (field feedback G23 (2), not in M7)
- Priorities between active milestones other than milestone order (a `priority:` field) — D-038 option, not built
- Removing `side_cards` (rule 23 keeps them)
