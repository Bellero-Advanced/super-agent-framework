# Spec — verify counts only the card's own work, and evidence keeps the lines that matter

Decision: [D-031](../DECISIONS.md) (proposed; field feedback rows marked "fix now"). Card: T-M6-02. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): G1 (rules 1–3, 5–6), G1b (rule 4), G7 (rules 7–10). Friction:
F-020 and F-012 (a designer's amendment of the card or its spec counts as the card's change, rule 3).

## 1. Purpose

`task:verify` counts every file that changed in the folder since the card started as the card's own. Three things go
wrong. A long main-folder verify (about 30 minutes in one field project) fails because another session edited a plan
or docs file while the commands ran — eight lost runs in one day. A designer who amends the card or its spec mid-build
makes the card fail "outside touch", so cards list unrelated plan files in `touch` as a workaround (T-M5-01 lists
five). And when card A runs a long verify while card B, started later, edits files in its own `touch`, A fails on B's
files (G1b: 11 files) — a changed file goes to another card only through A's start snapshot, so only a card that
started *before* A can own it. Separately, evidence keeps only the last lines of each command, so the measured numbers
a card exists to prove (a p95, an error count) are often cut off. With this spec, plan files changed by someone else
no longer count against a card, files of another card in progress belong to that card whatever the start order, and a
card can name the output lines its evidence must keep.

## 2. Rules

### Files that are not the card's

1. `PLAN_PATHS` lists the plan and decision files: the milestone and card folders, `docs/specs/**`,
   `docs/DECISIONS.md`, `docs/INDEX.md`, `docs/plan/notes/**` and `docs/plan/feedback/**`. A file inside the card's
   `touch` is always counted, whatever these rules say. Rules 2–4 decide whose change a file is, so they apply to a file in the card's `dont_touch`
   too (field feedback G13): a change that is not the card's never fails it as a forbidden file; a `dont_touch` file the
   card itself changed still fails.
2. **During the run.** Verify lists the changed files before the first command (it does today) and again after the
   last. A file outside `touch` that matches `PLAN_PATHS`, was not changed in the first list, and is changed in the
   second, is not counted: verify prints `not counted: <file> — changed during verify, not by this card` and records it
   in `verified.ignored` with reason `during-run`.
   **Fail fast (field feedback G16).** Rules 3 and 4 are applied to the first list as well: a file outside `touch` that
   still counts there fails the attempt before any command runs (`failBeforeCommands`, as the size stop does), so a
   long test suite is not run for a card that will fail on its files anyway.
3. **Designer amendments.** A file outside `touch` that matches `PLAN_PATHS`, has no uncommitted change, and was
   changed since the card's start commit **only** by commits that change no file in the card's own `touch` (commits
   that are not the card's; field feedback G1c follow-up: a main-session commit that closes a submodule card — a
   submodule pointer plus a one-line spec fix — is such a commit) is not counted: verify prints
   `not counted: <file> — commit <short sha> is not this card's` and records it with reason `plan-only` and the commit
   ids. The rule is per file and per commit: a plan file that any commit touching the card's own `touch` also changed
   still counts. An uncommitted change to such a file still counts (commit the amendment first) — so nothing changes
   for a card that really edits plan files.
4. **Other cards in progress (G1b).** A changed file that is outside the verifying card's `touch` and matches the
   `touch` of another card in progress in the same folder (`activeCards`, any start order, for a card of a submodule
   its `touch` within that submodule and the submodule's own folder) belongs to that card: not counted, printed
   `not counted: <file> — in the touch of <card> (in progress)` and recorded with reason `other-card` and the card id.
   A changed file that matches **both** the verifying card's `touch` and another in-progress card's `touch` is a real
   overlap: the verify fails with `<file> is in the touch of <card> too — a real overlap, not attributed`, unless the
   file matches `workflow.sharedAppend` (T-M6-01), which stays the verifying card's own.
5. Ignored files are not in `verified.files.changed`, are not counted for size, and do not fail `dont_touch`.
   `task:merge` treats a file in `verified.ignored` like a file the card never changed.
6. The evidence page and `task:report` list the ignored files of each card under the card, with their reason.

### Lines the evidence keeps

7. A card may set `keep:` — a list of regular expressions (at most `KEEP_LIMITS.patterns`, each at most
   `KEEP_LIMITS.patternChars` characters). A pattern that does not compile, or too many or too long, is a plan issue
   naming the card.
8. For each "Done when" command, verify keeps every output line that matches any pattern, read from the **whole**
   output (not only the tail), in order, at most `KEEP_LIMITS.lines` per command, each cut at `KEEP_LIMITS.lineChars`;
   secrets are redacted exactly as in the tail. They are stored as `commands[i].kept`; a count of matched lines over
   the limit is stored as `keptDropped`.
9. Gate commands and merge checks keep no lines (only card commands). A card without `keep:` writes no `kept` field —
   its evidence is byte-for-byte as before.
10. The evidence page shows the kept lines of a command above its tail; the card template documents `keep:` in one line.

## 3. Data

- `PLAN_PATHS`: `kit/tools-saf/lib/plan.mjs` · the counting: `cardFiles` and `verifyCard` in `kit/tools-saf/lib/task.mjs`
  (other cards in progress: `activeCards` in `plan.mjs`)
- `KEEP_LIMITS`: `kit/tools-saf/lib/run.mjs` (beside `RUN_LIMITS`) · card field `keep`: `parseCard` in `plan.mjs`
- Evidence fields: `verified.ignored` (`{ file, reason, hash, commits?, card? }`, reason `during-run` · `plan-only` · `other-card`; `hash` is the file's content at verify, and `task:merge` treats the file as unchanged only while it still matches), `verified.files.overlap` (written only when rule 4 finds a real overlap), `commands[i].kept`, `commands[i].keptDropped`

## 4. Edge cases and errors

- A plan file changed during the run that the card's own command wrote → not counted (rule 2). A card that writes plan
  files on purpose lists them in `touch` (rule 1).
- A card edits a file in another in-progress card's `touch` and not its own → not counted for it (rule 4); the other
  card's verify counts it, so the change is still proved and reviewed there.
- The other card is abandoned before the verifying card runs again → it is no longer in progress, and the file counts
  against the verifying card again.
- A plan-only commit that also deletes a plan file → the deleted file is not counted (it is still a plan path).
- A commit that changes a plan file and a file in the card's `touch` → the card's commit: the plan file counts as before.
- A commit that changes a plan file and a file outside the card's `touch` (a submodule pointer, another card's code) →
  not the card's: the plan file is not counted; the other file is judged by the other rules (it still fails when no rule
  covers it).
- A lane card: rule 3 applies to commits on the lane branch; amendments the designer commits on `main` never reach the
  lane's count today, and nothing changes there.
- A huge output with many matches → at most `KEEP_LIMITS.lines` kept, `keptDropped` says how many more.
- An output line that matches a secret pattern → redacted before it is matched and stored.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| VEV-AC-01 | a started main-folder card with `touch: [src/a.js]`; its one "Done when" command edits `src/a.js` and then writes `docs/DECISIONS.md` (standing in for another session) | `task:verify` | passes; prints `not counted: docs/DECISIONS.md — changed during verify, not by this card`; `verified.ignored` has it with reason `during-run`; `verified.files.changed` is `[src/a.js]` | integration |
| VEV-AC-02 | the same card, but the command writes `src/other.js` (not a plan path) | `task:verify` | fails with `src/other.js` outside touch, as today | integration |
| VEV-AC-03 | a started card; then a commit changing only `docs/specs/x.md` and the card file; the card's own change in `src/a.js` | `task:verify` | passes; `docs/specs/x.md` recorded as `plan-only` with the commit id | integration |
| VEV-AC-04 | the same, but the commit also changes `src/a.js` (in `touch`); then a variant where `docs/specs/x.md` has an uncommitted change; then a variant where the commit changes `docs/specs/x.md` and a code file outside `touch` (`src/other.js`; a submodule pointer is never listed for a root card, as `changedSince` ignores submodules) | `task:verify` | fails naming `docs/specs/x.md` in the first and the second; in the third `docs/specs/x.md` is recorded as `plan-only` and only `src/other.js` is named as outside `touch` | integration |
| VEV-AC-05 | a card with `keep: ["p95=\\d+"]` whose command prints 500 lines with `p95=41` on line 3 | `task:verify` | `commands[0].kept` is `["p95=41"]` although line 3 is not in the tail | integration |
| VEV-AC-06 | `keep: ["("]`; then more patterns than `KEEP_LIMITS.patterns` | `task:state --check` | an issue naming the card for each | unit |
| VEV-AC-07 | a card without `keep:` | `task:verify` | no `kept` or `keptDropped` field in any command record | integration |
| VEV-AC-08 | a passing lane card whose `verified.ignored` holds `docs/specs/x.md` changed on the branch with the recorded hash | `task:merge` | not refused for that file | integration |
| VEV-AC-09 | the late starter: card A (main folder, `touch: [src/a.js]`) started at t0; card B (`touch: [web/**]`) started at t1 after t0 and in progress (its evidence written by the test as a second main-folder card has it — a submodule card in SAF); B's file `web/x.js` changed after t1; A's command edits `src/a.js`. Then the same with B started before A and `web/x.js` changed again after t0 | `task:verify` of A | passes both times; prints `not counted: web/x.js — in the touch of <B> (in progress)`; `verified.ignored` holds it with reason `other-card` and B's id; `verified.files.changed` is `[src/a.js]` | integration |
| VEV-AC-10 | A with `touch: [src/a.js, CHANGELOG.md]` and B in progress with `touch: [src/a.js, CHANGELOG.md, web/**]`; `src/a.js` and `CHANGELOG.md` changed; `workflow.sharedAppend` default | `task:verify` of A | fails naming `src/a.js` as a real overlap with B; `CHANGELOG.md` is A's own and not named; after B is abandoned, A passes | integration |
| VEV-AC-11 | a started card with `touch: [src/a.js]` and an uncommitted `src/other.js` before verify; its one "Done when" command writes a marker file | `task:verify` | fails naming `src/other.js` outside touch; the marker file does not exist (no command ran); the attempt is recorded as failed | integration |

Today VEV-AC-01, 03, 05, 06, 08, 09 and 10 fail: every changed file counts and `keep` is ignored. VEV-AC-09 fails on
`web/x.js` outside touch in both orders (in the second the file changed again after A's start, which the test does).
VEV-AC-10 fails because today A passes — a file in A's own `touch` always counts, whoever else may touch it.
VEV-AC-02, 04 and 07 pass on today's code by design: they are the guards that the new rules do not open a hole (a code
file still counts, an uncommitted plan file still counts, a card without `keep:` is unchanged).

## 6. Out of scope

- A lock that stops other sessions from editing during a verify — the rules make the edit harmless instead
- Keeping whole command outputs in evidence (size)
- Lines of gate commands and merge checks (rule 8)
