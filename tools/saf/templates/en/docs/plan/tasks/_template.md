---
id: T-M1-01
milestone: M1
title: One line — what changes for the user
spec:
  - docs/specs/example.md
depends: []
size: M
role: implementer
risk: normal  # normal or high. high = a live system, auth, a migration or a change in many parts: with models.pairing on the card gets the stronger builder and a fresh stronger reviewer. task:lint warns (risk-missing) about a live: true card, or one touching workflow.riskPaths, that does not say risk: high
live: false  # true = the card acts on a live system (deploy, publish, production data, real users, money); then name the active allow orders of docs/plan/orders.md in orders:
orders: []
touch:
  - src/feature/**
  - test/feature/**
dont_touch: {{dontTouchYaml}}
# kind: discovery  # a card that finds out whether to build at all: it touches only docs/** and may end in "do not build" (default: build)
# output:  # a discovery card names the files it must write — verify fails while one is missing or empty
#   - docs/discovery/<topic>.md
# decision_output: docs/discovery/<topic>.json  # opt into a JSON decision check by listing this exact path in output and touch
# dev_server: required  # a card that changes UI files or is judged by sight: required = the agent starts the project's dev server{{#if lanesOn}} on the lane's own port ({{cmd.taskEnv}}){{/if}} before the screenshot evidence, allowed = it may, none = no server is needed (task:lint warns when a UI card says nothing)
keep: []  # output lines of a "Done when" command to keep in the evidence, as regular expressions (the limits: `KEEP_LIMITS` in `tools/saf/lib/run.mjs`) — e.g. ["p95=\\d+"]
scenarios:
  - FEAT-AC-01
---

# T-M1-01 — One line — what changes for the user

Copy this file to `docs/plan/tasks/M<n>/T-M<n>-<nn>.md` (files starting with `_` are ignored by the engine).
A card added after the {{owner}}'s Go carries `added: <reason>` in its frontmatter (the reasons: `ADDED_REASONS` in `tools/saf/lib/budget.mjs`); a card planned before Go has no `added`.
Size M ≤ {{sizeM}} changed code lines (tests ≤ {{testM}}) · L ≤ {{sizeL}} (tests ≤ {{testL}}) — `task:verify` warns above a cap and fails above {{hardStop}} × the cap: split the card.

## Why

The user-visible reason in one or two sentences. Link the spec section.

## What to do

- Concrete steps. Name files and functions. No time estimates.

## Outcome

Only for a discovery card (`kind: discovery`): the first line says what was found out — for example `do not build: no user asked for it` — and `task:report` shows that line. Delete this section on any other card.

## Options

Only for work judged by taste (art, scenes, game feel, UI look): add `taste: true` to the frontmatter and list the options to show side by side (the range is `TASTE_LIMITS` in `tools/saf/lib/reviews.mjs`) — the plan check counts the list items of this section. Delete this section on any other card.

- Option A — what the owner would see
- Option B — what the owner would see

## Owner questions

Only when the owner must answer before the card starts: one unchecked item (`- [ ] question`) per question; the owner answers in chat, then tick each item (`- [x]`). While one is unchecked, `task:lint` reports `ready-question` as an error, `task:start` refuses the card and `task:next` leaves it out. Delete this section on any other card.

- [ ] A question only the owner can answer

## Steps

Required for an L card, optional for an M card: numbered steps, each one piece of work a single commit can finish. Finish each step with one commit whose subject contains `<card id> step <k>/<n> <what the step did>` (`<n>` = the number of steps). The plan check refuses an L card with too few steps.

1. First step — what it finishes
2. Second step — what it finishes

## Out of scope

- What this card must not do (another card does it).

## Done when

Each command fails before the card (check: `{{cmd.taskPrerun}}`) or carries `— passes by design: <reason>` after the backticked command (anywhere else it is not read). Guard commands (the full suite, the engine checks) need no mark.

- `{{cmd.specMatrixCheck}}`
{{#each projectChecks}}
- `{{this}}`
{{/each}}
