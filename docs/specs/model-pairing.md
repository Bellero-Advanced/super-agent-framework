# Spec — builder and reviewer pairing by risk

Decisions: [D-041](../DECISIONS.md) (proposed — the cards follow its recommended option until the owner answers),
checked against D-016, D-020, D-021 (effort by size) and D-025 (the review stop rule). Card: T-M7-13. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): E9, G17, G21 (1); brief idea 11 (AEGIZOR PD-276, GPS GD-52).

## 1. Purpose

Field data from two projects: same-model fix rounds kept failing with new defects (E9); risky cards (live systems,
auth, migrations, multi-part changes) needed a stronger builder and a fresh reviewer at a higher effort (G17); misses
were spec-reading misses, including behaviour changes the spec did not ask for (G21). SAF picks the agent by card size
only. After this spec a card can say `risk: high`; it then gets the stronger builder and reviewer, a second failed
review round moves the fix to the stronger builder, and every builder stops before a behaviour change its spec does not
ask for.

## 2. Rules

1. New card field `risk`: `normal` (default) or `high` (`RISK_LEVELS` in `plan.mjs`); any other value is a plan issue.
2. With `models.pairing: on` (new setting; default `on` for new setups, `off` when missing so old configs keep their
   agents), generation writes two variant agents: `<builder role>-strong` (model `models.planner`, effort
   `PAIRING.builderEffort`) for each enabled code-lane builder role, and `spec-reviewer-strong` (effort
   `PAIRING.reviewerEffort`). The table `PAIRING` lives in `config.mjs`.
3. `task:start` of a `risk: high` card names the `-strong` builder and reviewer in its agent line and records them in
   the evidence (`started.agent`, `started.reviewer`).
4. Escalation: after `PAIRING.escalateAfter` failed review rounds of a card (`task:review … fail`), the next
   `task:start --restart`, and the fail message of `task:review`, name the `-strong` builder for the fix and say the
   reviewer must be a new agent. This never lifts the review stop rule (D-025): at its limit the card is held as today.
5. Fresh context: the `/saf` command templates (en, th) say the reviewer is always a new agent that has not seen the
   builder's session, and the builder never reviews its own card (already D-020's rule, now one line in the router).
6. Lint rule `risk-missing` (warn): a card with `live: true`, or whose `touch` matches `workflow.riskPaths` (globs,
   default `[]`), without `risk: high`.
7. The implementer and qa-runner templates add the rule (G21 (1)): "a behaviour change inside `touch` that the spec
   and card do not ask for → stop and report it before you change it".
8. `task:report <M>` shows review rounds by risk next to rounds by size and effort (D-016's measurement), so the
   cost/benefit of pairing is visible from evidence.

## 3. Data

- `RISK_LEVELS`: `kit/tools-saf/lib/plan.mjs` · `PAIRING`, `models.pairing`, `workflow.riskPaths`:
  `kit/tools-saf/lib/config.mjs` and the schema · variants: `kit/tools-saf/lib/generate.mjs` · agent line and
  escalation: `kit/tools-saf/lib/task.mjs`, `kit/tools-saf/lib/reviews.mjs` · lint: `kit/tools-saf/lib/lint.mjs` ·
  report: `kit/tools-saf/lib/report.mjs`

## 4. Edge cases and errors

- `models.pairing: on` with `planner` equal to `builder` → the variant still gets its higher effort; the setup
  explanation says the model is the same.
- A role disabled in `roles.enabled` gets no variant.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PAIR-AC-01 | a card with `risk: urgent` | `task:state --check` | plan issue naming `risk` and `RISK_LEVELS` | unit |
| PAIR-AC-02 | `models.pairing: on` | `generate` | `implementer-strong.md` with the planner model and `PAIRING.builderEffort`; `spec-reviewer-strong.md` with `PAIRING.reviewerEffort`; with `off` neither file | unit |
| PAIR-AC-03 | a `risk: high` card | `task:start` | the agent line names both strong agents; evidence has them | unit |
| PAIR-AC-04 | a normal card with `PAIRING.escalateAfter` failed rounds | `task:review … fail` output; `task:start --restart` | both name `implementer-strong` and a new reviewer; at the review-stop limit the card is held as before | unit |
| PAIR-AC-05 | a `live: true` card without `risk`; a card touching `workflow.riskPaths` | `task:lint` | `risk-missing` warn on each; with `risk: high` none | unit |
| PAIR-AC-06 | the implementer, qa-runner and `/saf` templates | the docs test runs | the behaviour-change stop line and the fresh-reviewer line are present (en, th for `/saf`) | unit |
| PAIR-AC-07 | evidence of review rounds on normal and high cards | `task:report` | a rounds-by-risk table | unit |

Every row fails on today's code: no `risk` field, no variants, no lint rule, no lines in the templates.

## 6. Out of scope

- Reading token use (sessions are private, D-023 (e)) · a lint for blast radius (E18 — needs proof levels SAF does not
  have) · forwarding another project's decisions into SAF's agents without this owner's words
