---
description: Plan a milestone — the designer breaks it into cards and specs, shows the owner, then stops and waits for Go
argument-hint: <milestone id or goal>
---

# /saf-plan — plan a milestone

Target: $ARGUMENTS

1. Hand the work to a designer agent: `designer` for large design work (a plan that adds a new spec file, or a decision row that affects more than one card), `designer-medium` for any other plan work. Give it: the milestone id (or the goal),
   `docs/plan/README.md`, the existing milestone file if any, and the specs in `docs/specs/` it touches.
2. The designer writes or updates:
   - `docs/plan/milestones/M<n>.md` — goal · scope · risks · exit gates · ordered `cards:` · `status: planned`
   - one card per step in `docs/plan/tasks/M<n>/` (copy `docs/plan/tasks/_template.md`) — size M ≤ 800 / L ≤ 1600
     code lines (`task:verify` fails above 2 × the cap — split the card), explicit `touch`, a "Done when" list of commands, `scenarios` from the spec
   - specs with acceptance scenarios in `docs/specs/` when a system is new
   - For a new commercial proposal, compare opportunities on the same terms, then choose a sales channel and predeclare a low-cost experiment and record its assumptions in the paid discovery decision's optional `goToMarket` section.
3. Run `npm run task:state -- --check` and `npm run docs:check`; fix every issue they report. Then run `npm run task:lint -- <id>` for each new card: fix every error and read every warning
   (a finding that is right to keep takes `— lint ok: <rule>: <reason>` after its command). Then run `npm run task:prerun -- <id>` for each new
   card: every proving "Done when" command must fail now, or carry `— passes by design: <reason>`.
4. Show the owner a short summary: goal · card list (id · title · size · role) · open questions with a recommendation.
5. **Stop.** Do not start any card until the owner says Go. Only the owner sets `status: active`.
