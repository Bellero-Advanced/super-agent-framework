# Spec — where reviews repeat

## 1. Purpose

Show a builder which finding recurred on a card and which check to repeat before asking for another independent review. A fix inside a card is easy to miss in the existing added-card rework metric.

## 2. Rules

1. `node tools/saf/bin/factory.mjs <M> [--json]` reads the local plan, prints advice and writes nothing. Human output follows the document language. JSON uses stable keys and contains the same figures and action identifiers. No extra dependencies, network, provider calls or decision recording.
2. Include only the milestone's listed cards in plan order, once each. Report total cards, cards reviewed, cards with failed rounds, rounds, failed rounds, cards with a recurring finding, and rework cards added for the existing `REWORK_REASONS`. Explain the last count separately from failures within a card.
3. Per affected card, show the failed-round count and each recurring kind with its count and round numbers. A kind recurs when present in multiple distinct failed rounds of that card, across axes. Count a failed round once overall even with multiple kinds. A later pass preserves the history. Provide a concrete next check per recurring kind, for example mapping an uncovered acceptance row to a failing test. Give neutral guidance for unknown kinds. Never score people or change holds.
4. Distinguish absent reviews from unreadable histories, list unreadable card ids, flag the results as incomplete and omit those histories from review counts. Keep valid histories usable. Show a clear empty state for no repeated kinds. Reject unknown milestones and bad arguments with a nonzero exit and a useful diagnostic. Do not print raw reviewer notes or owner words.

## 3. Data

Use `loadPlan`, `REVIEW_KINDS` and the rework definition in `kit/tools-saf/lib/flow.mjs`. Put localized guidance and the recurrence rule in `kit/tools-saf/lib/factory.mjs`.

## 4. Edge cases and errors

Ignore reviews for a retired card even when its id shares the milestone prefix. Different cards with a single finding each do not make that finding recurrent on either card.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| FACT-AC-01 | one card fails for spec and tests, fails across axes for tests again and passes, another card fails for spec | run analysis | three failures across two cards, only the first repeats missing-test, correct round numbers and action, no added rework | unit |
| FACT-AC-02 | a retired card with failures, an added fix card, a duplicate kind in a round and an unreadable review | run analysis | retired card excluded, added rework counted separately, no spurious recurrence, incomplete evidence identified | unit |
| FACT-AC-03 | English and Thai Git fixtures with notes and a milestone without reviews | run text and JSON from the installed engine twice | deterministic localized guidance or explicit empty state, consistent figures, no notes or file changes | integration |
| FACT-AC-04 | an unknown milestone and an unsupported option | invoke the CLI | each exits nonzero with a diagnostic distinguishing unknown milestone from usage, no writes | integration |

There is no factory diagnostic on the current engine. The retro totals kinds without a per-card recurrence test.

## 6. Out of scope

Enforcing review outcomes, assigning work, changing gate thresholds or estimating productivity.
