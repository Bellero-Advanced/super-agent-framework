# Spec — the self-driving loop: free lanes are dispatched, watch cards hold no lane

Decision: [D-036](../DECISIONS.md) (decided; brief idea 17, old M8 scope). Card: T-M7-16. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): G4, the second half of G3, G23 (3), G9. Builds on
[multi-milestone.md](multi-milestone.md), [machine-capacity.md](machine-capacity.md),
[standing-orders.md](standing-orders.md) and [review-stop.md](review-stop.md).

## 1. Purpose

Lanes sit idle because the main session only acts on an event (G4: a project ran a 20-minute cron of
`task:next --parallel` to wake it up). A card that only watches something for days holds a lane all that time (G3), and
cards held only by a lane cap look the same as cards waiting for a dependency (G23 (3)). After this spec the `/saf`
router has a loop with hard stops, `task:next --parallel` says how many lanes are free and which cards only a cap
holds, a watch card never holds a lane, and the Stop hook can remind the session to fill free lanes before it reports.

## 2. Rules

1. `task:next --parallel` prints `free lanes: code <n> · main <n>` (after the picks are counted) and lists the cards
   held only by a lane cap (`held by a cap:`) apart from cards that wait for a dependency, the owner or an overlap.
   `--json` adds `free: { code, main }` and `capHeld: [ids]`.
2. New card field `watch: true` (default false): a card that only watches over time. Its `touch` must lie under
   `docs/**` (plan check), it never counts toward the code or main lane caps, `task:start` never opens a worktree for
   it, and `task:next --parallel` lists it apart (`watch:`). Its verify and review are as for any card.
3. The `/saf` command templates (en, th) have a `loop` route (`/saf loop`): repeat — read `task:next --parallel
   --json`; start every picked card in its lane with its agent; when an agent reports, verify, review and merge as the
   card loop says; then read `task:next --parallel` again — and before any report to the owner, dispatch every free
   lane first, unless a hard stop (rule 4) applies: a hard stop reports at once, without dispatching. The route is
   there whatever `workflow.worktrees` says (with lanes off, only main-folder lanes are free).
4. Hard stops of the loop (it reports to the owner and stops): a card with `live: true` not covered by an active allow
   order (standing orders); `LOOP_LIMITS.failStreak` failed verifies or review rounds in a row across the loop; any owner
   wait (ready-pick, ready-question, a budget ask, a slice ask, a held review); plan issues; `task:merge` exit 4 or 5;
   nothing startable and nothing in progress.
5. New setting `workflow.loop`: `off` (default) or `on`. With `on`, the Stop hook blocks once (the existing
   `stop_hook_active` rule) when cards are startable and lanes are free, naming the cards — only cards `task:start`
   would not refuse (no live card without an allow order, no budget or slice ask), and never while a hard stop applies: "free lanes — dispatch <ids>
   before you report". With `off` the Stop hook is today's.
6. The loop never starts a card the owner has not said Go on: only cards of active milestones and side cards
   ([multi-milestone.md](multi-milestone.md) rule 3).

## 3. Data

- `LOOP_LIMITS`: `kit/tools-saf/lib/parallel.mjs` · free lanes and cap-held: `pickParallel` · `watch` field and its
  plan check: `kit/tools-saf/lib/plan.mjs` · Stop hook: `stopGuidance` in `plan.mjs` · `workflow.loop`: schema,
  `config.mjs`, `choices.mjs` · the route: `kit/tools-saf/templates/{en,th}/commands/saf.md`

## 4. Edge cases and errors

- A watch card in progress and a main-folder card in progress at once: the watch card touches only `docs/**`, and
  verify gives a changed file to the in-progress card whose `touch` matches it ([verify-evidence.md](verify-evidence.md)
  rule 4).
- The fail streak counts across milestones; a passing verify resets it.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| LOOP-AC-01 | code cap 2, four non-overlapping todo code cards, one card waiting for a dependency | `task:next --parallel` and `--json` | `free lanes: code 0 · main 1`; two cards under `held by a cap:`; the waiting card listed with its reason, not as cap-held; JSON has `free` and `capHeld` | unit |
| LOOP-AC-02 | a watch card in progress and a code cap of 1 | `task:next --parallel` | one code card picked (the watch card holds no lane); the watch card under `watch:` | unit |
| LOOP-AC-03 | a watch card whose `touch` includes `src/x.js` | `task:state --check` | plan issue naming the card and `docs/**` | unit |
| LOOP-AC-04 | `workflow.loop: on`, a startable card and a free lane, then the same with `stop_hook_active` | Stop hook | blocks once naming the card; then lets the session end; with `off` it does not block | unit |
| LOOP-AC-05 | the `/saf` templates (en, th) | the docs test runs | a `loop` route with the dispatch-before-report rule and every hard stop of rule 4 | unit |

Every row fails on today's code: none of these lines, fields or settings exist.

## 6. Out of scope

- A background process or a scheduler (SAF runs none, D-017) · starting Claude sessions from the engine
