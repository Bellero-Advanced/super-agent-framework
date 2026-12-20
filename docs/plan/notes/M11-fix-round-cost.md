# M11 — what fix rounds cost and how to cut it (T-M11-07)

Discovery note. Read only; no code changed. Verdict at the end.

## 1. How the numbers were counted

- Review rounds: every `docs/plan/evidence/reviews/T-M6-*` … `T-M11-*` file, one round per entry of `rounds`, a
  fix round = an entry with `result: fail`. M6–M10 is the baseline; M11 is shown apart (still running).
- Verify attempts, size and durations: `attempts`, `verified.size.code.lines` and the sum of `verified.commands[].ms`
  (the last counted verify) in `docs/plan/evidence/T-*.json`; full-suite time from `verified.gates.commands` in
  `docs/plan/evidence/M6.json` … `M10.json`.
- Kind of finding: the `kinds` recorded by the reviewer, plus one hand-given main cause per failed round, read from
  its `note` (edge case in code · spec rule missed or misread · user text wrong · test cannot fail or is weak).
- "Passed the first review" = the card has **no failed round** at all. Read literally as "round 1 passed" it would
  give 10 cards, and 5 of 47 in the size split below: T-M8-03 passed round 1 and then had a failed QA round. Option
  C's measure uses the no-failed-round definition.
- Retro notes: `docs/plan/retros/M6.md` is the only one written (`task:retro` was not run: it writes files). Its
  kinds table (spec-mismatch 14, missing-test 7, docs 4) is one round short of the review files today (15, 8, 4):
  T-M6-14's failed round came on 2026-12-15, after the retro. Its held-card lines confirm T-M6-01 (owner: more) and
  T-M6-12 (owner: accept). All other numbers come from the review and evidence files.
- Field numbers are **reported, not measured here**: G20 and G21 in
  [field feedback](../feedback/field-2026-12.md).

## 2. The numbers

| | M6–M10 (measured) | M11 so far (measured) | Field project (reported, G20/G21) |
|---|---|---|---|
| reviewed cards | 56 (55 done, T-M7-22 abandoned after 4 fails) | 6 | 5 |
| passed the first review (no failed round) | 9 (16%) | 4 (T-M11-03 and T-M11-06 failed once) | 2 |
| review rounds · failed rounds | 126 · 71 | 8 · 2 | — |
| guard and recovery cards with 3+ failed rounds | 5 (T-M6-01 3, T-M6-12 4, T-M7-22 4, T-M7-20 6, T-M7-29 8) = 25 of the 71 failed rounds | 0 | — |
| verify attempts (done cards) | 172 for 55 cards | 8 for 6 | — |
| last verify of a card, median · max | 8.9 s · 73 s (`testMode: targeted`) | 8.8 s · 42 s | full suite 35–40 min per fix round |
| full suite at the exit gate | 12–32 s | — | 35–40 min |
| measure lock wait | not recorded; `workflow.measure.enabled` is `false` here | same | lock held for the whole suite |
| tokens | not recorded anywhere in the evidence | same | 300–470k per card incl. fix rounds |

First pass by size (M6–M10 done cards): under 100 changed code lines 5 of 8 pass first; 100 lines and more 4 of 47.
M11's better rate matches its small cards (7–75 lines), not a proven change of method.

Recorded kinds over the 71 failed rounds: spec-mismatch 62, missing-test 51, docs 20 (several per round). Main cause
per failed round of M6–M10, by hand (M11's two rounds shown in brackets):

| main cause | failed rounds | examples |
|---|---|---|
| edge case in code (links, rollback, fault combinations, crafted input) | 39 | T-M7-20 bash splitter ×6, T-M7-29/T-M7-22/T-M6-12 pack-record recovery ×16 |
| spec rule missed or misread | 18 (+ T-M11-03) | T-M6-08 "covers not overlaps", T-M7-02 round robin, T-M11-03 hard-coded `npm` |
| user text false or stale | 10 (+ T-M11-06) | T-M7-09 migrate.md ×2, T-M7-14 Thai row, T-M11-06 broken sentence |
| test cannot fail or is weak | 4 | T-M6-14 test passes on old code, T-M7-06 reads the real machine |

Already handled by M11 checks: a value copied from a data table appears in 8 failed rounds (T-M6-03, T-M6-10,
T-M6-11, T-M7-13, T-M7-16, T-M7-18, T-M7-20 r1, T-M7-24) and an unused import in 1 (T-M11-06) — but in **none** of
them was it the only finding, so those checks shorten a review, they do not save a round. The review backlog holds
292 rows (186 open, 104 folded, 2 dropped; 100 tagged `lintable`): small findings already leave the round.

## 3. The cost, part by part

| part | here | what SAF already does | what is left |
|---|---|---|---|
| full suite in a fix round | seconds; the full suite runs once at merge | [test-mode](../../specs/test-mode.md) rules 10–15 (`targeted`), [fix-rounds](../../specs/fix-rounds.md) rules 1–3 (`--quick`, never a pass) | `--quick` has 0 recorded uses here (not needed); no field data on it yet |
| measure lock | not used | machine-wide lock in `kit/tools-saf/lib/measure.mjs` (no spec rule of its own; exit 75 = could not get the lock, nothing measured); `task:doctor` shows who holds it ([machine-capacity](../../specs/machine-capacity.md) rule 10) | wait time is not in the evidence, so nobody can measure it |
| tokens of build, review, fix | unknown | effort by size ([effort-by-size](../../specs/effort-by-size.md) rules 1–3); the reviewer reads one diff file of exactly the card's files ([review-diff](../../specs/review-diff.md) rules 1 and 4) | no token record — the field number cannot be checked here |
| review fails a check could catch | ~0 whole rounds | T-M11-05 `touch-docs` ([card-lint](../../specs/card-lint.md) rules 15–17); T-M11-06 unused imports and duplicate exports ([source-hygiene](../../specs/source-hygiene.md) rules 1–2) and `mustNotContain` ([extension-points](../../specs/extension-points.md) rule 16); `task:prerun`; implementer "Before you report" 1 (failing first) and 4 (sentence → code) | nothing large |
| spec rules missed (18) + false text (10) + weak tests (4) = 32 of 71 | the builder's reading | steps 1, 2 and 4 of "Before you report"; the implementer and qa-runner templates already say "a behaviour change inside `touch` that the spec and the card do not ask for → stop and report it" (`kit/tools-saf/templates/agents/implementer.md`, `qa-runner.md`) | no step makes the builder show each numbered spec rule against its code and test |
| long hunts on guard and recovery cards (25 of 71 in 5 cards: crafted bash input T-M7-20 ×6, damaged pack records T-M6-12/T-M7-22/T-M7-29 ×16, union-merge rollback T-M6-01 ×2 and one Windows temp-path test setup) | the costliest part | [review-stop](../../specs/review-stop.md) holds a card after `REVIEW_STOP.fails` failed rounds; the owner picks more/accept/defer/cut | the fault cases are found one per round instead of listed in the spec up front (F-036) |

## 4. Options

| | A. Do nothing | B. Test run: quick by default after a failed review | C. Review: builder rule check before review | D. Design: fault table for guard and recovery cards |
|---|---|---|---|---|
| what changes | nothing; field projects turn on `targeted` and `--quick` | after `task:review … fail`, `task:verify` runs as `--quick` until the builder asks for the pass; evidence records the measure-lock wait and the suite time | implementer "Before you report" gets a step: for every numbered rule of the card's specs a line "rule n → code file:line → test name" (a rule with no code or no test is named, with the reason); the reviewer reads that table first | the designer template and plan README: a card that replaces a guard or recovers damaged state lists its fault combinations in the acceptance table and states "fail closed / old or wider" (F-036) |
| cost | none | one engine card (task.mjs, fix-rounds spec, tests) | one template card (implementer template + refresh); more builder tokens per card, roughly one table line per spec rule | one template card (designer template, README); longer specs for those cards |
| risk | field fix rounds stay slow where `targeted` is off | saves seconds here; a quick default could hide that the pass still needs the full run | a rote table that copies rule numbers without reading them; tokens rise on every card, not only on bouncing ones; it adds no new stop rule, so it may not cut the field's G21 misses that the stop line already targets | designer cannot foresee every case; may not shorten the T-M7-20 kind |
| how we know it worked | — | field evidence shows fix-round verify time and lock wait fall | M12+ cards of 100+ lines pass the first review more often than 4 of 47 (no failed round); spec-rule/text/test causes fall below 32 of 71 | guard/recovery cards close in ≤ `REVIEW_STOP.fails` rounds |

## 5. Recommendation

Build **C** first: it aims at the largest part this repository can measure (32 of 71 failed rounds come from reading
the spec, the text or the tests, which G21 reports in the field too) and it changes only a template; the stop-and-report line G21 asked for already ships, so the table is the one new
step. Fold **D** into
the designer template in the same later milestone if the owner agrees — it targets the 25 rounds of five cards. Do not
build **B** now: here verify already takes seconds and `--quick` exists; first record the lock wait and suite time so
the field cost can be measured, then decide.

Owner to decide: (1) build C, C + D, or nothing; (2) whether the evidence should start recording measure-lock wait
and token counts, so the next look at this cost is measured, not reported.
