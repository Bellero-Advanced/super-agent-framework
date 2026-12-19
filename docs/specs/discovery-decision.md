# Spec — Test demand before a build

## 1. Purpose

An owner can distinguish a useful experiment from a reason to ship. A discovery can finish successfully while the feature stays on hold. Extend [discovery cards](sdlc-artifacts.md) and [owner file approvals](owner-approvals.md).

## 2. Rules

### Check the decision (T-M9-01)

1. Opt in on a discovery card with `decision_output: docs/discovery/<topic>.json`. It must be a literal project-relative path in both `output` and `touch`. Reject a declaration on another kind, an empty value, globs, traversal, links in any path component and files outside that directory. A missing result before discovery starts is normal. Leave cards without this field unchanged.
2. Use one JSON object. Require specific, nonblank text for the target `segment`, recurring `pain`, `currentAlternative`, `uncertainty`, `contradictions`, `smallestSlice`, `nonGoals`, `reason` and `nextStep`. State what is unknown or that no contradiction has been seen. Do not invent an observation. Reject blank strings and template placeholders. Semantic quality and truth are for human review.
3. Before gathering results, write and commit the `experiment` in the same file. Name the cheapest `test`, `metric` (count of people performing a specified action), positive integer `threshold` to reach, `timebox` and `stopRule`. Declare `paid` (boolean). Afterwards add `observed` (nonnegative integer on that metric, or null if unknown) and `stopTriggered` (boolean). The reviewer checks predeclaration against history. SAF checks structure and compares the recorded result, without inferring chronology or running an experiment.
4. Record `use` and `payment` separately. Each is an object with a `status` of `observed`, `reported` or `unknown` and a `note`. Observed and reported signals need a nonblank `source` reference. Use anonymized summaries only. Observed use means actual behavior. Observed payment means a completed payment or binding paid commitment. Praise, interviews and intent alone are reported. Unknown requires an explanation in the note.
5. Accept `decision` values `build`, `iterate` and `stop`. Build requires observed use, observed payment when paid, threshold reached, and no triggered stop. A triggered stop requires stop. Iterate names the next test and stop explains what would justify reconsideration. Both are valid conclusions even with unknown demand. If the card has an Outcome line, require a matching leading decision word (also accept “do not build” for stop). Keep existing report extraction.
6. `node tools/saf/bin/discovery.mjs <discovery-id>` reads only local files. Show the segment, problem and alternative, both signal statuses and sources, uncertainty, contradictions, experiment, target versus observed, decision, reason, next step, slice and exclusions. Name invalid or missing fields with a corrective action. Use project language for labels and guidance. Exit zero for a valid conclusion, nonzero for invalid input or missing evidence. No writes, network, execution of content or disclosure of raw file contents on errors.
7. Check the same rules after discovery verification commands run. Record field errors with output failures. On success bind path and SHA-256 of the checked bytes in `verified.decision` even for an unchanged file. Keep normal output checks on other files. Supply English and Thai copyable examples, clearly labeled fictional, including how to predeclare a test, handle weak signals and run the check.

### Hold the build (T-M9-02)

8. For build cards follow `depends` through build cards to each nearest opted-in discovery on each branch. Visit each card once. A discovery can run a follow-up experiment after a stop. The new discovery represents a fresh decision for builds linked to it. Keep ordinary dependency, review, order, budget and slice rules. Unrelated work and legacy discovery do not acquire an approval requirement.
9. Each required decision needs a passed discovery, valid current build result and matching verified path and digest. A missing or changed declaration after verification cannot silently remove this requirement. Require the current file approval per owner-approvals rule 7 on that exact path and digest, targeted to that discovery, with `--pick build` and the owner's actual words. A milestone approval, unrelated pick, approval alone or older superseded approval cannot release it. Never write approval automatically.
10. Use one shared readiness result for normal and parallel `task:next`, loop dispatch and `task:start` including worktrees, restarts and resume. Recheck on entry before changing state or creating a lane. A hold names the discovery, reason and next action. Keep holds local to affected builds. A held card consumes no new slot. Recheck on main before lane merge so a later change cannot slip through using an older lane copy. Refuse lane edits to approvals for opted-in discovery targets. Preserve existing verify and review gates.
11. Show how to record the owner's explicit choice with `task:approve <discovery-id> --files <decision-file> --pick build --said "<owner words>"`. For a failed threshold or stop, recommend a new experiment or dropping the build. For changed evidence, require verification and a current approval. Never treat Go on a milestone as file approval.

### Test a sales channel (T-M9-03)

12. Prompt planners of new commercial proposals in both languages to compare alternatives on the same basis, choose a low-cost channel experiment and predeclare its assumptions with the experiment. Opt in by adding a top-level `goToMarket` object to a paid decision. Reject malformed objects and use with unpaid experiments. Preserve documents that omit the field.
13. Require specific text for `seller` (responsible role), `channel`, `unit` (one monetary unit throughout), `horizon` (payback period), and a boolean `requiresSelfService`. Record `evidence` using rule 4's status, note and source conventions for that channel. Distinguish observed acquisition from reported interest or forecasts. Record `selfService` as true if customers could buy without human selling, false if they needed it, null if unknown.
14. Record `cash` (all acquisition spend), `minutes` (all human acquisition effort including unsuccessful leads), `hourlyRate` (loaded cost), `customers` (distinct new paying customers from that channel) and `contribution` (per new customer over the horizon, after variable delivery and support costs, before acquisition). Each must be a safe integer or explicitly null for unknown. Allow negative contribution, require a positive rate and keep other counts and spend nonnegative. Use the same cohort throughout.
15. In addition to rule 5, a build requires observed channel evidence, known inputs, positive customers, known self-service outcome and, when required, actual self-service. Require contribution strictly above acquisition cost per paying customer (CAC), calculated as (cash + minutes × hourlyRate / 60) / customers. Compare without rounding or unsafe arithmetic. Unknown or zero customer count makes CAC unavailable. Accept honest iterate or stop results under the existing rules. Show the channel case, inputs, evidence, self-service requirement and outcome, CAC or its unavailability, and contribution in the localized check. Apply the same validation at verification and in existing build holds.

## 3. Data

Keep field definitions, allowed values, diagnostics and decision checks in `kit/tools-saf/lib/discovery.mjs`. Reuse the existing approval reader and current-file selection. No separate decision ledger.

## 4. Edge cases and errors

Missing, malformed, unreadable or linked outputs fail closed for the affected work. Check path safety before any output read, including the legacy output checker on an opted-in path. A failed check never discards a prior approval or modifies the decision. No history or customer systems are queried by the checker.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| DISC-AC-01 | English and Thai example fixtures with observed use, payment unknown and a paid proposal | run the checker before and after replacing iterate with build | iterate shows the gap and next test, build fails for payment, no files change | integration |
| DISC-AC-02 | nonempty JSON with missing alternative, placeholder source, missing timebox, negative observed count or contradictory Outcome | verify each case | commands run and field errors prevent passing | integration |
| DISC-AC-03 | a reached threshold, a missed threshold, null result and triggered stop | check paid and unpaid builds, iterate and stop | only supported builds pass, stop always remains available, triggered stop rules out iterate, successful verify records exact path and hash | unit + integration |
| DISC-AC-04 | invalid declarations, file or parent links, missing output and a legacy discovery | check plan and verify as applicable | unsafe reads refused, no leaked contents, a pre-start missing result is allowed and legacy behavior stays intact | integration |
| DISC-AC-05 | a passed iterate or stop discovery, a dependent feature, a follow-up discovery and unrelated maintenance | get next work normally, in parallel and via loop, then start directly | only the feature waits, reason and recovery shown, no lane or evidence created for it | integration |
| DISC-AC-06 | valid build, missing approval, wrong target, wrong pick or superseded approval | try a normal and worktree start, then approve correctly | only the current discovery approval for those exact bytes releases the build | integration |
| DISC-AC-07 | a previously eligible build, then edit, remove or replace the output or remove its declaration or edit its approval in a lane | propose, restart, resume a paused lane or merge an older lane | stale decisions hold before mutation, lane edits to discovery approvals cannot merge, approving changed bytes alone cannot replace verification | integration |
| DISC-AC-08 | multiple decisions including one blocked through an intermediate build, plus a separate legacy chain | schedule and start, then satisfy the last hold | every linked decision counts, the legacy chain stays eligible and existing owner gates still apply | integration |
| DISC-AC-09 | new commercial proposal and a paid decision with missing seller, malformed costs or missing reported source | inspect both planning languages and check the decision | planners prompt for channel comparison and a cheap test, invalid fields fail by name, older decisions remain valid | unit + integration |
| DISC-AC-10 | paid threshold met, observed acquisition, cash 100, 60 minutes at 300 per hour, two paying customers | compare contribution of 200 and 201 per customer, then vary effort | CAC is 200, equality fails, 201 passes and a fractional loss still fails without rounding | unit + integration |
| DISC-AC-11 | unknown costs, zero customers, reported acquisition or assisted sales where self-service is required | run both localized checks, verify and inspect dependent readiness | unsupported build fails, valid iterate or stop shows the gap and holds the build, valid assisted sales can pass when allowed | integration |

Before T-M9-03 the checker ignores the sales channel even if acquisition costs exceed contribution. Earlier decisions without this section are regression guards.

## 6. Out of scope

No analytics service, demand score, automatic customer research, billing, automatic feature selection or retroactive migration. The owner and reviewer judge the evidence and whether the proposed build fits the approved slice.
