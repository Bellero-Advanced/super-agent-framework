# Spec — product evidence at milestone review

## 1. Purpose

Make a release decision traceable to its signal and the owner's actual answer. M7's Markdown report ends the signal mid-sentence and its HTML page omits it.

## 2. Rules

1. Extend [the brief](sdlc-artifacts.md) and [watch](time-gates.md). Read the first non-empty non-fenced paragraph under the outcome heading in either language. Join wrapped lines with spaces. Stop at a paragraph break, a new list item or a heading. Preserve the first-line contract for discovery cards.
2. Support an optional Measurement section as in [M8](../plan/briefs/M8.md). Ship equivalent English and Thai brief templates. List baseline, target, evidence source and decision rule as optional labeled text, with labels in the template language. Ignore unrecognized entries. Show missing fields as unknown when the section is present. Existing briefs need no migration.
3. `task:report <M>` and its `--html` page present the same product facts near the top, localized to the document language. Include the full signal, measurements, ideas promoted to this milestone (id, title and signal), discovery cards (id, status and outcome) and actual owner outcome with next action. Use only this milestone's records. Preserve existing report sections and the offline viewer's escaping and content policy.
4. Separate delivery from outcome. Distinguish an absent outcome gate, waiting for a release, awaiting the owner's answer and the latest recorded outcome. With no gate suggest planning an outcome check, before release collect the baseline, and after release ask for evidence via the existing watch and approval workflow. For moved suggest checking what to retain, for not-moved revisit the hypothesis, for unclear seek more evidence. Show the owner's words with their recorded answer. No automated inference, approval, mutation of evidence or change in gate semantics.
5. `task:watch` asks about the complete signal using the same parser. Missing or unreadable briefs and absent signals are distinguishable in reports. Do not read arbitrary files through a brief path. Include each discovery once even if also a side card.

## 3. Data

Use a shared product summary from the existing plan and brief/card text, localized via a data table. The approval picks stay in `APPROVAL_KINDS`. Use the existing release log and outcome evidence.

## 4. Edge cases and errors

Leave projects without a brief operable. Treat free text as data. Never treat card throughput, a passed gate or an unanswered outcome as a positive result.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PROD-AC-01 | wrapped M7-style signal followed by a blank line and more prose | generate reports and run the watch on a released fixture | both formats and the watch include the end of the first paragraph only | integration |
| PROD-AC-02 | English and Thai templates with partial measurement fields and special characters | generate both reports | equivalent localized fields, unknowns visible, HTML escaped with offline policy intact | integration |
| PROD-AC-03 | promoted and unpromoted ideas across milestones, discovery also listed as a side card | report one milestone | only its promotions appear and its discovery outcome appears once in the product summary in both formats | unit |
| PROD-AC-04 | no gate, pending release, released with no answer, then successive owner picks | report each state | distinct next actions, latest answer and words shown, outcomes never inferred and source records untouched | integration |
| PROD-AC-05 | old brief, no brief, missing brief file and empty signal | generate both formats | old plans work and missing evidence has an accurate explanation without a false success | unit |

Today only the first physical line is read. The HTML viewer lacks this evidence, and there is no measurement, promoted idea or next-action summary.

## 6. Out of scope

Analytics ingestion, automatic prioritization, extra mandatory headings and changes to the owner's approval process.
