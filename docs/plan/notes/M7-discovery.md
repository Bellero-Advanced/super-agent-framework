# M7 discovery — AEGIZOR mechanisms, the drift probe and a ship step

Output of the discovery card [T-M7-10](../tasks/M7/T-M7-10.md) (brief [M7](../briefs/M7.md), "The four risks",
Viability). Sources: the [M5 owner brief](../../archive/M5-owner-brief.md) ("Other AEGIZOR mechanisms worth comparing",
idea 15), the [December 2026 field feedback](../feedback/field-2026-12.md) row E21, and a read-only look at the two
projects' own tools (AEGIZOR `tools/workflow/src/verify-scope.ts`, `e2e-scope.json`, `measure-core.ts`; jinkin-erp
`tools/workflow/src/ship.ts`, `ship-smoke.ts`). SAF's side is read from `kit/tools-saf/lib/` at the card's start and
from the specs of the M7 cards that are not merged yet (T-M7-05, T-M7-06, T-M7-17, T-M7-18 — they count once merged).

## Verdicts

| Item | Verdict |
|---|---|
| 1. e2e scope by touched files | do not build |
| 2. Per-lane ports and test databases | do not build |
| 3. Heavy-run queue gated by load | do not build |
| 4. Deploy gate | do not build |
| 5. Drift probe (brief idea 15) | do not build |
| 6. `ship` step (field E21) | do not build in M7 |

No item adds a card. The budget of M7 is untouched by this card.

## 1. e2e scope by touched files

- **AEGIZOR:** `verify-scope.ts` (PD-160, PD-170, PD-199) narrows a bare `pnpm e2e` line in a card's criteria by a
  hand-kept table `tools/workflow/e2e-scope.json` that maps source globs to e2e spec files, in three tiers (`none` ·
  `scoped` · `full`; unsure = full). In a lane it also narrows the whole-repo unit test line to the touched packages
  and their dependents. The known blind spot: a source path the table does not list maps to nothing, so the table must
  be kept in step with the code by hand (PD-199).
- **SAF:** `workflow.testMode` ([test-mode.md](../../specs/test-mode.md) rules 8–15, `kit/tools-saf/lib/testmode.mjs`
  `targetedFiles` · `targetedCommand` · `defersAtVerify`). In `targeted` mode a lane verify replaces the full suite by
  `stack.commands.testFiles` with the test files the card changed plus every test file holding one of the card's
  scenario ids; `task:merge` still runs the full suite (`mergeChecksFor`); `milestone` mode moves the full suite to the
  exit gate (`gatesWithFullSuite`) and `task:culprit` finds the card that broke it. T-M7-18 adds the same targeted run
  to fix rounds ([fix-rounds.md](../../specs/fix-rounds.md)).
- **Gap:** SAF selects tests by the card's scenario ids and changed test files, not by a source-path table.
- **Verdict: do not build.** The scenario id is already the link between a card and its tests, it is kept true by
  `spec:matrix --check`, and it has no hand-kept table to drift — the blind spot AEGIZOR documented. A path table would
  be a second, weaker way to say the same thing. A project that wants it can put its own selector behind
  `stack.commands.testFiles`.

## 2. Per-lane ports and test databases

- **AEGIZOR:** `lane-env.ts` and `local-db.ts` give each lane its own ports and test database name, printed by
  `pnpm task:env`.
- **SAF:** `task:env` (`laneEnvLines` in `kit/tools-saf/lib/task.mjs`) exports `SAF_LANE`, base + step × lane into
  every variable of `workflow.lanePorts.env`, and `SAF_LANE_DB` from the `workflow.laneDb` pattern; the setup choices
  `lane-ports` and `lane-db` (`kit/tools-saf/lib/choices.mjs`) explain both; `loadConfig` refuses a lane port above
  `MAX_PORT` ([lane-caps.md](../../specs/lane-caps.md) rule 3).
- **Gap:** none in kind. SAF does not create, migrate or drop the lane database — on purpose, the choice text says so;
  that is project tooling.
- **Verdict: do not build.**

## 3. Heavy-run queue gated by load per core

- **AEGIZOR:** `measure-core.ts` (PD-253 ②) runs heavy commands one at a time across worktrees, makes rows wait until
  the load per core is under a ceiling (a stricter one for perf, a separate one for heavy runs), and shows who holds
  the lock.
- **SAF:** `measure.mjs` — one lock for the whole repo across every worktree (`lockPathFor`), rows with `idle: true`
  wait until `loadPerCore()` is at most `workflow.measure.maxLoadPerCore`, exit 75 = not measured, `measure --status`
  shows the holder and the load. T-M7-05 sizes the number of code lanes from cores, free memory and free disk
  (`laneRoom` in `capacity.mjs`, [machine-capacity.md](../../specs/machine-capacity.md) rules 1–3), and T-M7-06's
  `saf doctor` shows the load, disk and measure lock before a heavy run.
- **Gap:** AEGIZOR has two load ceilings (perf and heavy); SAF has one ceiling and a per-row `idle` switch.
- **Verdict: do not build.** A project that wants e2e runs gated by load sets `idle: true` on its `e2e` row — a
  setting, not new code. A second ceiling would only matter on a machine already capped by T-M7-05's lane room.

## 4. Deploy gate

- **AEGIZOR:** full e2e before a deploy, a retry on known transient cloud errors, and a staging-only rule.
- **SAF:** `task:release` guards (`releaseGuards` in `kit/tools-saf/lib/release.mjs`): `guardCi` demands a completed,
  successful CI run with every job green for the exact HEAD, and `policies.release.checks` runs the project's own
  commands (this repository: `npm test`) on the bumped files before the release commit, undoing everything on a
  failure. A live action needs a card with `live: true` and an active `allow` order
  ([standing-orders.md](../../specs/standing-orders.md) rules 6–8) — a "staging only" rule is an `allow` order whose
  exception names production; T-M7-14 adds the live-action row with dry run and rollback
  ([audit-logs.md](../../specs/audit-logs.md) rules 2 and 5).
- **Gap:** SAF has no retry list of known transient errors of a cloud provider.
- **Verdict: do not build.** "Full e2e before deploy" is a `policies.release.checks` line, "staging only" is a standing
  order, and which cloud errors are transient is provider knowledge that belongs to the project's deploy script, not
  to a provider-neutral engine.

## 5. Drift probe (brief idea 15)

- **GPS:** compare documented rules with the live system — GD-92 (a server cron job deleted data against a CLAUDE.md
  rule), GD-64 (a feature dropped out of production and nobody noticed).
- **SAF:** after T-M7-17 ([time-gates.md](../../specs/time-gates.md) rules 1–5) a milestone gate may set
  `after: release` with `days: <n>` and `run:` commands that `task:watch` runs once a day and records; `expect:` catches
  a scheduled run that never fired; a card's "Done when" item may be marked `— after release: <who>`. T-M7-20
  ([extension-points.md](../../specs/extension-points.md)) gives the project a place for its own checks that
  `saf upgrade` never touches.
- **Gap:** SAF has no command that reads a live system — it cannot know what "the live system" is for a given project.
- **Verdict: do not build.** The probe itself (is the feature still served, is the cron job still the documented one)
  is a project command; T-M7-17 already runs such a command every day after a release and keeps the result as
  evidence. An engine probe would need per-provider access and would itself be a live action.

## 6. `ship` step (field E21)

- **jinkin-erp:** `npm run ship` (`ship.ts`, `ship-smoke.ts`, their T-M7-57) — checks gates, pushes `main`, waits for
  two named GitHub workflows (CI and a Cloudflare Pages deploy), smoke-tests the live site (four checks against a fixed
  URL, with a retry budget for slow propagation), pushes a tag; on a failure it pushes a revert commit whose tree is the
  old `origin/main`, waits for that deploy and smoke-tests it; exit 5 = "a person must look", with the provider's
  rollback steps. About 870 lines of code and 1570 lines of tests, all tied to one host, one URL and two workflow
  names.
- **SAF:** `task:release` covers the npm and GitHub release path (guards, `--prepare`, CI wait through `guardCi`,
  `--tag`); live actions need an allow order and a `live: true` card; T-M7-14 logs each live action with its rollback;
  T-M7-17 holds the gates that need time after a release (clean days, a missed scheduled run, post-ship evidence — E12,
  E31); T-M7-20 lets a project keep its own `ship` script and guards through `saf upgrade`.
- **Gap:** SAF has no generic "push, wait for deploy, smoke the live site, revert on failure" command.
- **Verdict: do not build in M7.** One project asked; its working version is almost all provider-specific (deploy
  workflow names, the smoke checks and URL, the propagation retry, the rollback text), so a generic engine command
  would still need every project to write that part, and its size (an L card at least, likely two) is the budget risk
  the M7 brief names. The parts that are not provider-specific are already in M7: the allow order before the push, the
  live-action row with rollback, time gates and post-ship evidence, and a place for the project's own script. Revisit
  when a second project asks for the same flow — then a `deploy` domain pack (a runbook skill and a smoke-check
  checklist under [domain-packs.md](../../specs/domain-packs.md), text only, D-013) is the cheaper first step, before
  any engine command.

## Not asked, noted

- "Card per system" sizing (AEGIZOR PD-243), listed next to the four comparisons in the M5 brief, is covered by the
  size caps M/L ([card-sizes.md](../../specs/card-sizes.md), `workflow.sizes`) and the split rule of `task:verify`.
