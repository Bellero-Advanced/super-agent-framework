# Spec — gates that need time after release

Decision: [D-036](../DECISIONS.md) (decided; brief idea 18, old M8 scope). Card: T-M7-17. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): E12, E31; the [M6 research note](../plan/notes/M6-research.md)'s
outcome check after release. Builds on gates ([owner-progress.md](owner-progress.md)), the brief's outcome signal
([sdlc-artifacts.md](sdlc-artifacts.md)), [owner-approvals.md](owner-approvals.md) and [auto-release.md](auto-release.md).

## 1. Purpose

Some proof only exists after a release: seven clean days in a row, a scheduled job that really ran, a screenshot of
live data, whether the outcome signal of the brief moved. SAF's gates run once, before the release. After this spec a
milestone can have time gates that count after its release tag, a check finds a scheduled run that silently did not
fire, a card can defer one proof item to after release with a named owner, and the owner records whether the outcome
moved.

## 2. Rules

1. A gate may set `after: release` (new gate field). `task:verify <M>` skips it (recorded as `pending: after release`),
   and its pending state never fails the gate run; `task:release` does not wait for it.
2. A time gate may set `days: <n>`: it passes when its `run:` commands passed on `n` consecutive calendar days (in
   `people.timeZone`) after the release tag's date. `npm run task:watch -- <M>` runs the time gates' commands once and
   appends a dated result to `docs/plan/evidence/<M>.watch.json` (engine-written); a failed day restarts the count.
3. A time gate may set `expect: { workflow: <file>, everyHours: <n> }`: `task:watch` asks GitHub (`gh run list
   --workflow <file>`) for the newest run; when none started within `n` + `TIME_GATE.graceHours` hours, the gate fails
   for that day with "no scheduled run since <time>" and prints the manual dispatch command (`gh workflow run <file>`)
   — it never dispatches (a live action). Without `gh` the line says so and the day is not counted.
4. A time gate may set `outcome: true`: it passes when the owner's answer is recorded with
   `task:approve <M> --outcome moved|not-moved|unclear --said "<owner words>"`; `task:watch` prints the brief's outcome
   signal line and the command. Any answer passes the gate; the answer is shown in `task:report`.
5. A card's "Done when" item may end with `— after release: <who>`. `task:verify <id>` does not run it, records it as
   `afterRelease` in the evidence and passes the card when every other item passes; the item runs in `task:watch <M>`
   once the release tag exists and is recorded there. A milestone with such items gets them listed under the gate
   `post-ship` (a time gate the plan check expects when any of its cards has one).
6. The session summary and `STATE.md` show `after release: <k> of <n> time gates passed` for a released milestone
   with time gates, until all pass.
7. `task:report <M>` has a section "After release": each time gate with its days, the scheduled-run check, the outcome
   answer and the post-ship items.

## 3. Data

- `TIME_GATE`, `task:watch`: `kit/tools-saf/lib/timegates.mjs` (new) · gate fields: `parseMilestone` in
  `kit/tools-saf/lib/plan.mjs` · the `afterRelease` mark: `kit/tools-saf/lib/task.mjs` (verify) and
  `kit/tools-saf/lib/prerun.mjs` · `--outcome`: `kit/tools-saf/lib/approvals.mjs` · report: `kit/tools-saf/lib/report.mjs`

## 4. Edge cases and errors

- No release tag yet → `task:watch` says the milestone is not released and runs nothing.
- Two `task:watch` runs on one day → one result for the day (the later run replaces it).
- The time zone changes → days are recounted from the stored timestamps.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| TGATE-AC-01 | a milestone with gates `tests` and `clean` (`after: release`, `days: 3`) | `task:verify <M>` | `clean` is pending and does not fail; the gate run passes when `tests` passes | unit |
| TGATE-AC-02 | a release tag dated day 0; watch results pass on days 1, 2, fail on 3, pass on 4, 5, 6 | the gate state | not passed after day 5; passed after day 6 | unit |
| TGATE-AC-03 | `expect: { workflow: nightly.yml, everyHours: 24 }` and a fake `gh` whose newest run is 30 hours old (grace below 6) | `task:watch` | the day fails with "no scheduled run since …" and the `gh workflow run nightly.yml` line; no dispatch called | unit |
| TGATE-AC-04 | an `outcome: true` gate | `task:approve M1 --outcome moved --said "ยอดขึ้น"`; then `task:report` | gate passes; the report shows the answer and words | unit |
| TGATE-AC-05 | a card whose "Done when" item `npm run shot:live` ends with `— after release: owner` | `task:verify <id>`; after a tag, `task:watch` | the card passes with `afterRelease` recorded and the command not run; `task:watch` runs it and records it under `post-ship` | integration |
| TGATE-AC-06 | a card with an after-release item and a milestone without a `post-ship` gate | `task:state --check` | plan issue naming the milestone and `post-ship` | unit |
| TGATE-AC-07 | a released milestone with 1 of 2 time gates passed | `sessionContext` | `after release: 1 of 2 time gates passed` | unit |

Every row fails on today's code: no gate field `after`, no `task:watch`, no `--outcome`, no after-release mark.

## 6. Out of scope

- Running `task:watch` on a schedule (the project's CI or a person runs it; SAF runs no background process)
- Deploying, smoke tests and auto-revert (E21 — the discovery card T-M7-10 decides whether SAF builds a ship step)
