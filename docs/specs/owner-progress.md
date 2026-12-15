# Spec — owner-visible progress: card budget, slice gate, report lead, effort view

Decision: [D-023](../DECISIONS.md) (proposed — brief ideas 1, 2 and 4; its recommended defaults are what the cards
build unless the owner says otherwise). Cards: T-M5-04 (budget) · T-M5-05 (slice gate and report lead) · T-M5-06
(effort view) · T-M7-24 (rule 10: self-fix cards, friction F-029). Owner answers are recorded with [owner-approvals.md](owner-approvals.md).

## 1. Purpose

AEGIZOR's M1 was planned as a vertical slice and ended with 226 cards; the engine proved every card, yet the owner saw
no visible progress for a month and paused the project. GPS Thailand's M4 grew to 74 cards. Both lacked three things
this spec adds: a **budget** — the number of cards the owner agreed to, with every added card carrying its reason and
the owner asked once the added cards pass a threshold; a **slice gate** — something the owner can see, use or play
before a set number of cards are done, enforced by `task:start`; and a **report that leads with what the owner can
see** and shows where the effort went, instead of card counts.

## 2. Rules

### Budget (T-M5-04)

1. A milestone may set `budget: <n>` in its frontmatter: the number of cards planned when the owner said Go. Not a
   positive integer → plan issue `<file>: budget must be a positive whole number`. A milestone without `budget` loads
   as today and shows `no budget` where rule 6 shows the numbers.
2. A card may set `added: <reason>`: the card was added after the owner's Go. Reasons are `ADDED_REASONS`
   (`kit/tools-saf/lib/budget.mjs`): `review-bounce` (a review found work the card could not hold) · `fix` (a fault
   found after a card passed) · `scope` (new scope the owner asked for) · `self-fix` (a friction self-fix card) ·
   `split` (a card split after the hard stop) · `cleanup` (the end-of-milestone review-backlog card). Another value →
   plan issue `<file>: added must be one of …`.
3. In a milestone with `budget`, **planned** = its cards without `added`, **added** = its cards with `added`. Planned
   above the budget → plan issue
   `<file>: <p> cards have no "added:" but the budget is <n> — give each card added after Go its reason, or ask the owner to raise the budget`.
   A card with `self_fix:` in such a milestone must have `added: self-fix` (plan issue otherwise).
4. **When to ask.** `askStep(n)` = the larger of `BUDGET_LIMITS.minStep` and `BUDGET_LIMITS.share × n` rounded up
   (`budget.mjs`). `seen` = the `added` count stored in the milestone's newest `budget` approval (0 when none). The
   owner must be asked when added ≥ seen + `askStep(n)`. `task:approve <M> --budget <pick>` stores the added count of
   that moment as `seen` in the record.
5. While the ask is due: the session summary shows
   `⚠ Budget <M>: <planned> planned · <added> added (<reason> <count>, …) — ask the owner: continue, cut or split; record the answer with <task:approve command>`,
   and `task:start` refuses a card with `added` of that milestone with the same text (exit 1, nothing written).
   Planned cards still start. `cut` and `split` are answers for the designer, who changes the plan; `continue` only
   moves `seen`.
6. `STATE.md`, `.saf/plan.md` and the session summary show, for the active milestone and for each planned milestone
   with side cards: `budget <n> · planned <p> · added <a> (<reason> <count>, …)`.
7. `task:report <M>` has a section "Budget": the three numbers, a table of added cards (id · reason · title), and the
   owner's budget answers (date · pick · words).
8. `task:friction draft` prints `added: self-fix` in self-fix drafts; the card template documents `added`; the
   designer agent template says: every new milestone sets `budget`, and every card written after Go carries `added`.

### Slice gate and report lead (T-M5-05)

9. A gate may set `slice: <k>`: the owner has seen what the gate's text describes before more than `k` cards of the
   milestone are done. `k` is a positive whole number not above the number of cards in `cards:`; at most one gate per
   milestone has `slice`; a gate with `slice` has no `run:`. Any miss → plan issue naming the gate.
10. When at least `k` cards of the milestone (side cards of other milestones and cards with `added: self-fix` not
    counted — friction F-029: a self-fix card is not part of what the owner looks at) are done and the milestone
    has no `slice` approval for that gate, `task:start` refuses every card of the milestone:
    `✗ <M> slice gate <gate id>: <done> cards are done and the owner has not seen "<gate text>" — show it to the owner, then record it with <task:approve <M> --slice <gate id> --said "…">`
    (exit 1, nothing written), and the session summary shows the same line with `⚠`.
11. `task:verify <M>` reports a slice gate as passed when its approval exists (`pass: true`, `by: "approval <n>"`) and
    as a manual check not yet done otherwise; STATE.md, the plan mirror, the report and the HTML view show it with the
    words they use for a passed gate and a manual gate.
12. A milestone file may have a section `## Owner can see` (Thai `## เจ้าของเห็นอะไร`). `task:report <M>` starts,
    right after its title and note, with the section "What the owner can see": that section's text, then the slice
    gate (`seen <date>: "<words>"` or `not seen yet — due after <k> cards`), then every owner approval of the milestone
    and its cards (date · kind · pick · words). Without the section: one line
    `the milestone file has no "Owner can see" section`. The card table and every other section follow, unchanged.
13. The milestone templates (`templates/<lang>/docs/plan/milestones/M1.md`) carry `budget`, an `## Owner can see`
    section and a slice gate; the designer agent template says: name in `## Owner can see` what the owner can see,
    use or play when the milestone closes, and set a slice gate early (`k` at most half the planned cards).

### Effort view (T-M5-06)

14. Card evidence gains counters that survive a restart: `task:start --restart` moves the old `attempts` into
    `before.attempts` (added to any earlier value) and adds 1 to `before.starts`; `task:merge` adds 1 to `merges` on
    the card's evidence in the main folder for every run that reaches the merge checks, passed or not — a passing run
    carries the counter in the merge's own commit, a run that was rolled back commits the evidence file alone through
    the plan-file commit the lane start already uses (`chore(plan): <id> merge run <n>`), so the main folder stays
    clean for the next merge. A card that was abandoned loses its counters (its evidence is removed, as today).
15. `task:report <M>` has a section "Where the effort went" after "Budget": one row per card that has evidence — id ·
    agent (from `started.effort.agent`, or the role) · starts (1 + `before.starts`) · verify runs (`attempts` +
    `before.attempts`) · review rounds (failed rounds in brackets) · merge runs; a totals row; then the three cards with
    the most verify runs + review rounds + merge runs. A last line says the counts come from evidence only and token
    use is not recorded: the engine cannot read it.
16. Old evidence without the new fields counts as `before` 0 and `merges` 0.

## 3. Data

- `ADDED_REASONS`, `BUDGET_LIMITS`, `askStep`, `budgetOf(plan, mid)`: `kit/tools-saf/lib/budget.mjs`
- Plan parsing and checks, STATE and mirror: `kit/tools-saf/lib/plan.mjs` · start refusals and counters:
  `kit/tools-saf/lib/task.mjs` · report sections: `kit/tools-saf/lib/report.mjs` · HTML: `viewer.mjs` · text (en, th):
  `text.mjs`
- Picks: `latestPick` in `kit/tools-saf/lib/approvals.mjs`

## 4. Edge cases and errors

- The designer adds a card after Go and forgets `added` → planned exceeds the budget → plan issue (rule 3); every
  engine command that loads the plan refuses until it is fixed.
- The owner raises the budget instead of continuing → the designer changes `budget:` in the milestone file (the owner's
  Go covers it); the plan check then accepts more planned cards.
- `k` larger than the cards left → still enforced at `k` done; when a card is removed so `k` exceeds the card count,
  the plan check reports it (rule 9).
- A slice gate in a milestone that is already `done` → no refusal (nothing starts there).
- Side cards of the milestone count toward its done cards once the milestone is active (as for its exit gates).

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PROG-AC-01 | an active M1 with `budget: 2` and three cards without `added`; then one of them with `added: scope`; then `added: whim`; then `budget: 0` | `task:state --check` | the budget issue of rule 3 · no issue · the reason issue · the budget-value issue | unit |
| PROG-AC-02 | `budget: 4` and `askStep(4)` added cards (the test computes it from `BUDGET_LIMITS`), no approval | `task:start` of an added card · of a planned card · session summary | the added card is refused with the rule-5 line, nothing written; the planned card starts; the summary shows the `⚠ Budget` line | integration |
| PROG-AC-03 | the PROG-AC-02 plan after `task:approve M1 --budget continue --said "go on"` | `task:start` of the added card; then `askStep(4)` more added cards | starts; the ask is due again once added reaches seen + `askStep(4)`, not before | integration |
| PROG-AC-04 | a milestone with budget and added cards of two reasons | `task:state`, `task:report M1` | STATE.md and the mirror show the rule-6 line; the report has the Budget section with the added-card table | unit |
| PROG-AC-05 | gate `slice: 2` with `run:`, two slice gates, `slice: 9` with three cards | `task:state --check` | one plan issue each, naming the gate | unit |
| PROG-AC-06 | `slice: 1`, one card done, no slice approval | `task:start` of the next card; session summary; then `task:approve M1 --slice look --said "seen"` and start again | refused with the rule-10 line; the `⚠` line shows; after the approval the card starts | integration |
| PROG-AC-07 | a milestone with an `## Owner can see` section, a recorded slice approval and a `files` approval of one of its cards | `task:report M1`; `task:verify M1` | the report's first section after the title is "What the owner can see" with the section text, `seen <date>` and the approval; the gate evidence shows the slice gate passed `by: "approval 1"` | integration |
| PROG-AC-08 | a card started, verified twice, restarted, verified three times, merged once with failing checks and once passing, with one failed and one passed review round | `task:report M1` | the effort row shows starts 2 · verify runs 5 · review rounds 2 (1) · merge runs 2, a totals row, the top-three list and the token line | integration |
| PROG-AC-09 | `slice: 2`; two done cards, one of them `added: self-fix` | `task:start` of a third card | starts (one counted done card); with both counted cards done it is refused | unit |

Every row fails on the code before its card: `budget`, `added`, `slice` and the counters are not read today (the
frontmatter keys are ignored), and the report has none of these sections.

## 6. Out of scope

- Token or money cost per card (Claude Code does not hand usage to the engine; the owner uses `/cost`)
- Changing a budget by command — the milestone file is the plan, edited by the designer under the owner's Go
- Enforcing that the slice is really visible — the owner's recorded look is the proof
