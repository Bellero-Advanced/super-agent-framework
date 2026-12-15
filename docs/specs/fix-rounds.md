# Spec — quick fix rounds, failing test names, and runs the machine broke

Decision: [D-036](../DECISIONS.md) (decided; old M8 scope "AEGIZOR comparisons" e2e scope by touched files). Card:
T-M7-18. Field feedback ([December 2026](../plan/feedback/field-2026-12.md)): G20 (1) and (3), G19 (1) and (3).
Amends [test-mode.md](test-mode.md) §6 (tests that read touched files) and builds on `keep:`
([verify-evidence.md](verify-evidence.md)) and the measure lock (`measure.mjs`).

## 1. Purpose

A fix round re-runs a 35–40-minute suite to check a one-line fix (G20); the evidence shows "872/873 passed" and nobody
knows which test failed; a verify killed mid-run leaves Docker stacks behind until the machine's address pool is full
and the next card fails for a reason that has nothing to do with it (G19). After this spec a builder can run a quick
round that never counts as a pass, evidence keeps the failing test names by default, a project names one cleanup
command SAF runs after an interrupted run and before the next, and an infrastructure failure is "not measured", not a
failed card.

## 2. Rules

### Quick rounds (G20 (1))

1. `task:verify <id> --quick` runs the card's "Done when" commands with every full-suite command replaced by the
   targeted run of [test-mode.md](test-mode.md) (`stack.commands.testFiles`) over the card's changed test files, its
   scenario tests **and** the test files that read a file in its `touch` (the `touch-tests` list of card lint). It
   records the attempt as `quick: true` and never sets the card to done; the output ends with "quick round — run
   task:verify <id> for the pass".
2. Without `stack.commands.testFiles`, `--quick` refuses with the reason and runs nothing.
3. `task:verify <id>` without `--quick` is unchanged: it is the only pass.

### Failing test names (G20 (3))

4. New setting `workflow.keepDefault`: regular expressions kept from every command's output in evidence, added to a
   card's `keep:` (same limits, `KEEP_LIMITS`). Default `["^not ok ", "✖ ", "FAIL "]`; `[]` turns it off.

### Interrupted runs and the machine (G19 (1) and (3))

5. New setting `workflow.cleanup`: one command (default empty). `task:verify` runs it after an interrupt (`SIGINT`,
   `SIGTERM`, `SIGHUP`): first it stops the running command's process tree, then runs the cleanup with a timeout
   (`FIX_ROUNDS.cleanupTimeoutMs`), then exits with the signal's code. It also runs the cleanup before the first
   command of a verify when the previous verify of any card on this machine was interrupted (a marker under the git
   common folder, removed after the cleanup).
6. New setting `workflow.infraErrors`: regular expressions. When a command fails and its output matches one, the
   attempt is "not measured": `task:verify` exits 75 (as the measure lock does), the evidence records `infra: <pattern>`
   and does not count it as a failed attempt, and the message says the machine failed, not the card.
7. Both settings are project settings, explained in `choices.mjs` (en, th) and `docs/config-reference.md`; the testing
   rule template says to name compose projects by lane so the cleanup can find them.

## 3. Data

- `FIX_ROUNDS`, quick rounds, the interrupt marker: `kit/tools-saf/lib/task.mjs` and `kit/tools-saf/lib/run.mjs` ·
  targeted files: `kit/tools-saf/lib/testmode.mjs` · `touch-tests`: `kit/tools-saf/lib/lint.mjs` · settings: schema,
  `config.mjs`, `choices.mjs`

## 4. Edge cases and errors

- The cleanup command itself fails or times out → one warning line; the exit code is still the signal's.
- A quick round on a lane card → recorded in the lane's evidence like any attempt; `task:merge` still needs a pass.
- `workflow.infraErrors` matching a real test failure message → the project's choice of patterns; the evidence shows
  which pattern matched.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| FIXR-AC-01 | a card with "Done when" `npm test` and touch `lib/a.mjs`; `test/a.test.mjs` imports `a.mjs`; `testFiles` set | `task:verify <id> --quick` | runs `node --test test/a.test.mjs` instead of `npm test`; evidence `quick: true`; status not done | unit |
| FIXR-AC-02 | no `stack.commands.testFiles` | `task:verify <id> --quick` | refused, nothing run | unit |
| FIXR-AC-03 | a command printing `not ok 3 - parses dates` among 200 lines | `task:verify` | the evidence keeps that line with the default `keepDefault`; with `[]` it is not kept beyond the tail | unit |
| FIXR-AC-04 | `workflow.cleanup` writing a marker file; a long command | `task:verify` sent `SIGINT` | the child is gone, the cleanup ran, exit 130 | integration |
| FIXR-AC-05 | an interrupted verify marker present | the next `task:verify` of another card | the cleanup runs before its first command; the marker is gone | integration |
| FIXR-AC-06 | `workflow.infraErrors: ["address pool"]`; a command failing with "all predefined address pools have been fully subnetted" | `task:verify` | exit 75; evidence `infra: address pool`; the attempt count unchanged | unit |

Every row fails on today's code: there is no `--quick`, `keepDefault`, `cleanup` or `infraErrors`.

## 6. Out of scope

- Dependency graphs of tests (test-mode §6 stays for "affected" tests beyond `touch-tests`) · retries of failed tests
