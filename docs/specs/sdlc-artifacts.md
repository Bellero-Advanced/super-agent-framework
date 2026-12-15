# Spec — life-cycle artifacts: problem brief, discovery cards, ready lint, flow metrics and the retro note

Decision: [D-031](../DECISIONS.md) (proposed; the cards follow option a). Cards: T-M6-07 (rules 1–8, brief, discovery,
pre-mortem; SDLC-AC-01 … 04, 13 … 15) · T-M6-08 (rules 9–16, ready lint, dev server, path rules; SDLC-AC-05 … 09, 16) ·
T-M6-10 (rules 17–22, flow metrics, retro, life-cycle page; SDLC-AC-10 … 12, 17). Research: [M6 research note](../plan/notes/M6-research.md) §1.2, §2, §5.2. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): G6 and E10 (rules 12–15), friction F-010 (rule 15). Builds on
card lint ([card-lint.md](card-lint.md), D-027) and the owner-progress report ([owner-progress.md](owner-progress.md)).

## 1. Purpose

SAF covers the middle of the life cycle well — specs, cards, proof, review — but the two ends are thin. Before the
build there is no written problem, no card type for finding out whether to build at all, and "ready" is only what
the lint happens to catch. After the build nobody looks back: the friction log, review rounds and the backlog are
there, but no one page says what went well, and nobody measures the flow. This spec adds a short problem brief per
milestone, a discovery card that produces documents only, a definition of ready as lint rules (not a meeting), flow
metrics computed from evidence only (never estimated), and a retro note at milestone close.

## 2. Rules

### Problem brief

1. A brief is `docs/plan/briefs/<M>.md` with the headings of `BRIEF_HEADINGS`: who it is for · the job story
   ("When … I want to … so I can …") · one outcome signal · the four risks (value, usability, feasibility,
   viability) · out of scope. The kit ships `docs/plan/briefs/_template.md` in every document language.
2. A milestone may set `brief: <path>`. The plan check reports an issue when the path is not under
   `docs/plan/briefs/`, the file is missing, or a heading of `BRIEF_HEADINGS` is missing.
3. Lint rule `brief-missing` (warn): a card of a `planned` or `active` milestone that sets no `brief:`.
4. `task:report <M>` shows the brief's outcome signal line right after "What the owner can see" when the milestone
   has a brief.

### Discovery card

5. A card may set `kind: discovery` (`CARD_KINDS`: `build` — the default — and `discovery`; any other value is a plan
   issue). Every `touch` entry of a discovery card must lie inside `DISCOVERY_PATHS`; otherwise a plan issue names the
   entry.
6. A discovery card sets `output:` — a non-empty list of files; without it the plan check reports an issue.
   `task:verify` fails a discovery card when an `output` file is missing or empty after the commands, with one line
   per file (the commands still run and are recorded).
7. A discovery card may close with "do not build": its `## Outcome` section's first line is kept by the report, which
   lists the milestone's discovery cards with that line.

### Pre-mortem

8. The designer agent template and the milestone template ask that each item under `## Risks` names a trigger and
   what we do when it fires (Atlassian pre-mortem); lint rule `risk-trigger` (warn) names a risk item of the card's
   milestone that has no "Trigger:" text.

### Definition of ready (lint)

9. Lint rule `ready-pick` (error): a card that depends on a card with `taste: true` while that taste card has no
   recorded owner pick (`task:approve <taste card> --pick …`).
10. Lint rule `ready-question` (error): a card whose `## Owner questions` section holds an unchecked item (`- [ ]`).
    Rules 9 and 10 are errors, so `task:start` refuses the card (card-lint rule 13); `task:next` and
    `task:next --parallel` leave such a card out too and name why (`waits for the owner: <rule>`) — field feedback G16:
    a card waiting for the owner's pick was offered and started.
11. Lint rule `ready-scenarios` (warn): a card with a spec whose Acceptance table has rows, but no `scenarios:`.
12. A card may set `dev_server:` to one of `DEV_SERVER` (`required` · `allowed` · `none`); another value is a plan
    issue. Lint rule `dev-server` (warn): a UI card — its `touch` overlaps the UI rule's paths (`UI_PATHS`, the one
    table setup also writes into `.claude/rules/ui.md`) or it is a taste card — without `dev_server:`.
13. The implementer and qa-runner templates say: with `dev_server: required` the agent starts the project's dev server
    on the lane's port (`task:env`); a server that will not start is a blocker to report, never a reason to skip the
    screenshot or PDF evidence the card asks for.
14. New setting `workflow.lintRequires`: a list of `{ touch, command?, file?, level, why }` (`level` `error` or `warn`;
    at least one of `command` and `file`). For a card whose `touch` overlaps the entry's `touch` glob: when `command`
    is set, some "Done when" command must contain it; when `file` is set, the card's `touch` must cover that file.
    Otherwise lint rule `path-requires` reports at the entry's level with its `why`. Schema-checked; default `[]`;
    listed in `choices.mjs` (en, th) and `docs/config-reference.md`.
15. Every new rule lives in `LINT_RULES` and can be silenced on a "Done when" line with
    `— lint ok: <rule>: <reason>` as today, except the owner-wait rules `ready-pick` and `ready-question`: only the
    owner's answer clears them, and a mark that names one is itself a `lint-mark` error that says so. F-010 (a combined `node --test` command hiding a missing file) stays covered
    by `test-alone`; rule 14 lets a project demand that a new test file is registered where its runner needs it.
16. `docs/plan/README.md` (the template in every language and this repository's copy) names the ready checks in one
    short list.

### Flow metrics (evidence only)

17. `flowOf(plan, mid, now)` computes, from the plan, the evidence and the review rounds only: per done card the cycle
    (first passing `verified.at` minus `started.at`); throughput (done cards); first-pass share (done cards whose first
    verify attempt passed); review fail share (cards with a failed round among cards with any round); rework (cards
    with `added: review-bounce` or `added: fix`); aging work in progress (cards in progress with their age at `now`,
    oldest first). No target, no estimate, no future date.
18. A card whose evidence lacks a usable `started.at` or `verified.at` is listed as "no times" and left out of the
    numbers — never a crash.
19. `task:report <M>` has a "Flow" section with these numbers and a link to the research sources in the docs page of
    rule 22; the metric names and their one-line meanings are one table (`FLOW_METRICS`, en and th).

### Retro note

20. `task:retro <M>` writes `docs/plan/retros/<M>.md`: a generated part between `RETRO_MARKERS` (friction entries whose
    card is in the milestone, opened and closed · held cards and the owner's answers · failed review kinds counted ·
    backlog rows added by and folded into the milestone's cards · added cards against the budget · the flow table of
    rule 17) and below it three owner lines — Start · Stop · Continue — that a re-run keeps byte for byte. Main folder
    only (refused in a lane); writes only that file; never commits.
21. An unknown milestone, or a retro file whose markers are broken, is refused with the reason and nothing written.
22. `docs/ai-sdlc.md` maps each life-cycle phase to the SAF artifact and gate that covers it (brief → spec → mocks →
    cards → verify → reviews → release → retro), cites the research sources, and names what SAF leaves out on purpose
    (sprints, story points, velocity, deploy metrics that the deploy system owns).

## 3. Data

- `BRIEF_HEADINGS`, `CARD_KINDS`, `DISCOVERY_PATHS` (`docs/**`), `DEV_SERVER`: `kit/tools-saf/lib/plan.mjs`
- `UI_PATHS`: moved out of `generate.mjs` into `kit/tools-saf/lib/config.mjs`; setup and lint read the same table
- New lint rules: `LINT_RULES` in `kit/tools-saf/lib/lint.mjs`
- `workflow.lintRequires`: schema `kit/tools-saf/schema/saf.config.schema.json` · defaults `config.mjs` · explanation
  `choices.mjs`
- `FLOW_METRICS`, `flowOf`: `kit/tools-saf/lib/flow.mjs` · `RETRO_MARKERS`, `task:retro`: `kit/tools-saf/lib/retro.mjs`
- Templates: `kit/tools-saf/templates/<lang>/docs/plan/briefs/_template.md`, the milestone and card templates

## 4. Edge cases and errors

- A milestone with no cards → flow numbers are zero and say so; the retro still writes.
- A card restarted with `task:start --restart` → its cycle counts from the newest start (the evidence keeps only that).
- A taste card that is itself not done but has a pick → `ready-pick` is satisfied (the pick is what matters).
- `workflow.lintRequires` entry with neither `command` nor `file` → refused by the schema check with the path.
- `kind: discovery` with `touch: ["docs/**", "src/x.ts"]` → plan issue naming `src/x.ts`.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| SDLC-AC-01 | a milestone with `brief: docs/plan/briefs/M1.md` and that file missing; then present without the outcome heading; then complete | `task:state --check` | an issue naming the file; an issue naming the heading; no issue | unit |
| SDLC-AC-02 | a planned milestone without `brief:` and one card | `task:lint <id>` | a `brief-missing` warning; with a brief, none | unit |
| SDLC-AC-03 | a card `kind: discovery` with `touch: [docs/x.md, src/a.js]`; then one without `output:`; then `kind: spike` | `task:state --check` | an issue naming `src/a.js`; an issue naming `output`; an issue naming the kind | unit |
| SDLC-AC-04 | a started discovery card whose `output` file is empty after its commands | `task:verify` | fails with a line naming the file; with the file written it passes | integration |
| SDLC-AC-05 | card B depends on taste card A without a pick; then A's pick recorded | `task:lint B` | `ready-pick` error, then none | unit |
| SDLC-AC-06 | a card with `## Owner questions` holding `- [ ] which colour?`; then `- [x] which colour?` | `task:lint <id>` | `ready-question` error, then none; `task:next --parallel` leaves the card out with `waits for the owner: ready-question`, then lists it | unit |
| SDLC-AC-07 | a project with the UI rule; a card touching `web/app.css` without `dev_server:`; then with `dev_server: required`; then `dev_server: maybe` | `task:lint` · `task:state --check` | a `dev-server` warning; none; a plan issue naming the value | unit |
| SDLC-AC-08 | `workflow.lintRequires: [{ touch: "web/**", command: "npm run lint", level: "error", why: "web code is linted" }, { touch: "test/**", file: "test/runner.mjs", level: "warn", why: "register new tests" }]`; a card touching `web/a.ts` and `test/b.test.mjs` without either | `task:lint <id>` | one `path-requires` error with "web code is linted" and one warning with "register new tests"; adding the command and the file to `touch` clears both | unit |
| SDLC-AC-09 | `workflow.lintRequires: [{ touch: "web/**", level: "error", why: "x" }]` | config validation | refused naming the entry | unit |
| SDLC-AC-10 | a milestone with three done cards (one passed at its second attempt, one `added: fix`), one card with a failed review round, one in progress started at a known time, and one evidence file without `started` | `flowOf` with a fixed `now`; `task:report` | the cycle of each done card, throughput 3, first-pass 2 of 3, review fail 1 of the reviewed cards, rework 1, the in-progress age at `now`, the broken card listed as "no times"; the report has the "Flow" section | unit |
| SDLC-AC-11 | a milestone; then the retro file with owner lines written under the markers | `task:retro M1` twice | the generated part holds the friction, held, review-kind, backlog, budget and flow parts; the second run keeps the owner lines byte for byte; only that file changed | integration |
| SDLC-AC-12 | a lane worktree; then a retro file with one marker removed | `task:retro M1` | refused in the lane; refused for the broken file; nothing written | integration |
| SDLC-AC-13 | a planned milestone whose `## Risks` holds one item with "Trigger:" and one without | `task:lint <card of it>` | one `risk-trigger` warning quoting the start of the item without a trigger | unit |
| SDLC-AC-14 | a milestone with a complete brief and a done discovery card whose `## Outcome` starts "do not build: no user asked" | `task:report M1` | the outcome-signal line follows "What the owner can see"; the discovery card is listed with "do not build: no user asked" | unit |
| SDLC-AC-15 | the kit templates | the docs test runs | `docs/plan/briefs/_template.md` exists in en and th with every `BRIEF_HEADINGS` heading; the milestone template's `## Risks` asks for a trigger and what we do | unit |
| SDLC-AC-16 | `docs/plan/README.md` in the kit templates (en, th) and this repository | the docs test runs | the ready list names each of `ready-pick`, `ready-question`, `ready-scenarios`, `dev-server` and `path-requires` | unit |
| SDLC-AC-17 | `docs/ai-sdlc.md` | the docs test runs | it names each phase of rule 22 with its SAF artifact or command and links at least one source per phase, and names what SAF leaves out | unit |

Every row fails on today's code: none of `brief:`, `kind:`, `output:`, `dev_server:`, `workflow.lintRequires`, the new
lint rules, `flowOf` or `task:retro` exist (today unknown card fields are ignored, an unknown config key is refused by
the schema, and SDLC-AC-09 is refused today only because the whole key is unknown — the test asserts the message names
the entry, which today's message does not).

## 6. Out of scope

- An idea bank and promoting ideas into a brief — M7 ([idea-bank.md](idea-bank.md); M8 merged into M7, D-036)
- Outcome checks after release (time gates) — M7 ([time-gates.md](time-gates.md))
- DORA deployment metrics, story points, sprints, velocity
- Blocking `task:start` on a warning (warnings never block, as in [card-lint.md](card-lint.md))
