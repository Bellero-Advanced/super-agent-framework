# Spec — review stop rule and taste-judged cards

Decision: [D-025](../DECISIONS.md) (proposed — brief idea 3 and the GPS Thailand third-round finding; its
recommended defaults are what the card builds unless the owner says otherwise). Card: T-M5-07. Extends
[review-rounds.md](review-rounds.md); the owner's answer is recorded with [owner-approvals.md](owner-approvals.md).

## 1. Purpose

AEGIZOR's town plaza art failed review twice; a third round was about to start when the owner deferred it. GPS
Thailand's record shows 38 second-round and 5 third-round reviews. A third round on the same thing mostly burns tokens:
either the spec is wrong or the work needs the owner's taste. So after a set number of failed review rounds a card is
**held**: no further round is recorded and the card cannot be verified or merged until the owner picks one of four
answers. Work judged by taste (art, scenes, game feel, UI look) also gets a format that forces options up front: a
cheap sample with 2–3 options shown side by side, before any pipeline is built around one of them.

## 2. Rules

### Held cards

1. A card is **held** when it has at least `REVIEW_STOP.fails` failed review rounds (`kit/tools-saf/lib/reviews.mjs`)
   and no `stop` approval of the card ([owner-approvals.md](owner-approvals.md) rule 1) newer than its newest failed
   round.
2. The `task:review <id> fail` that makes a card held records its round as usual (and reopens a main-folder card as
   review-rounds rule 5 says), then prints:
   `■ <id> is held: <k> review rounds failed (<kinds>) — do not start another round. Ask the owner once, with these options: more (the designer checks the spec and the card first, then one more round) · accept (the owner takes the work as it is) · defer (the card moves to a later milestone) · cut (the card is removed or split). Record the answer: <task:approve <id> --stop <pick> --said "…">`.
3. While a card is held: `task:review <id>` with a result is refused (exit 1, the rule-2 text); `task:verify <id>` is
   refused before any command runs (exit 1, the rule-2 text, no attempt counted); `task:merge <id>` is refused
   (exit 3, the rule-2 text). `task:review <id>` without a result still lists the rounds.
4. After the owner's answer (the newest `stop` approval):
   - `more` — the card is no longer held; review, verify and merge work again. The next failed round holds it again
     (rule 1: the approval is no longer newer than the newest fail).
   - `accept` — the card is no longer held; it may be verified and merged without another review round. The report's
     review cell shows `<rounds> (<fails> fail) · owner accepted`.
   - `defer` or `cut` — verify and merge stay refused with
     `<id>: the owner chose <pick> — the designer moves or removes the card (<task:abandon command> first)`.
5. The session summary shows one line per held card:
   `⚠ <id> held after <k> failed reviews — ask the owner: more · accept · defer · cut`.

### Taste-judged cards

6. A card may set `taste: true` (work judged by taste: art, scenes, game feel, UI look). A value other than `true` or
   `false` → plan issue `<file>: taste must be true or false`.
7. A card with `taste: true` needs a section `## Options` (Thai `## ตัวเลือก`) with between `TASTE_LIMITS.min` and
   `TASTE_LIMITS.max` list items (`reviews.mjs`), each one option the owner can pick; otherwise plan issue
   `<file>: a taste card needs "## Options" with <min>–<max> options shown side by side`.
8. `task:start` of a taste card prints `taste card — show the options side by side and record the owner's pick with <task:approve <id> --files … --pick …>`.
9. The designer agent template says, for taste-judged work: first one cheap sample card (`taste: true`) whose options
   are shown side by side; only after the owner's pick is recorded (a `files` approval with `--pick`) do pipeline cards
   follow; when the `impeccable` companion is installed ([companion-tools.md](companion-tools.md)), UI options are
   produced or critiqued with it. The spec-reviewer agent template says: on a second failed round, the report names
   the options the owner will be asked (rule 2).
10. The generated `/saf` command's review step says: a held card is reported to the owner with the four options of
    rule 2 — never start a third round on your own; on `more`, the designer checks the spec and the card before the
    builder starts again.

## 3. Data

- `REVIEW_STOP`, `TASTE_LIMITS`, `isHeld(rounds, approvals)`: `kit/tools-saf/lib/reviews.mjs`
- Refusals in verify and merge: `kit/tools-saf/lib/task.mjs` · plan checks and summary line: `plan.mjs` · report cell:
  `report.mjs` · text (en, th): `text.mjs` · picks: `latestPick` in `approvals.mjs`

## 4. Edge cases and errors

- A lane card: rounds and approvals live in the main folder; the lane's own verify cannot see them, so the refusal
  that counts for a lane card is `task:merge`'s (rule 3) and `task:review`'s.
- A card reviewed after merge (already done): review-rounds already refuses `fail` there; nothing is held.
- `--restart` keeps the rounds (review-rounds rule 6), so a restarted card stays held until the owner answers.
- `accept` on a card whose last verify failed: it still needs a passing verify; only the review round is waived.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| STOP-AC-01 | a main-folder card with `REVIEW_STOP.fails` − 1 failed rounds and a passing verify | `task:review <id> fail --kind spec-mismatch` | the round is recorded and the rule-2 text printed; a further `task:review <id> pass` and `task:verify <id>` are refused, exit 1, no new round, attempts unchanged | integration |
| STOP-AC-02 | the held card of AC-01 | `task:approve <id> --stop more --said "one more"`, verify, then `task:review <id> fail --kind docs` | verify runs; the new fail holds the card again | integration |
| STOP-AC-03 | a held card | `--stop accept` then `task:verify` and `task:report M1` | verify passes without another round; the review cell ends with `owner accepted` | integration |
| STOP-AC-04 | a held lane card | `task:merge <id>`; then `--stop defer` and `task:merge <id>` again | refused with exit 3 both times, the second naming defer and `task:abandon` | integration |
| STOP-AC-05 | cards with `taste: true` and no Options section · one option · `TASTE_LIMITS.max` + 1 options · `taste: "yes"` · `taste: true` with two options | `task:state --check` | the rule-7 issue · the rule-7 issue · the rule-7 issue · the rule-6 issue · no issue | unit |
| STOP-AC-06 | a held card | session summary | the rule-5 line is present; after `--stop more` it is gone | unit |

Every row fails on the code before T-M5-07: no card is ever held today and `taste` is ignored.

## 6. Out of scope

- Judging taste automatically; image budgets and ledgers (creative pack, M7)
- Stopping on failed **verify** runs (they are counted in the effort view, [owner-progress.md](owner-progress.md))
