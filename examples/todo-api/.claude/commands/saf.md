---
description: Say what you want in plain words — SAF routes it (build through the card loop · plan · bug · test · security · question · how to use SAF), proves it with real runs and reports briefly
argument-hint: <what you want, in plain words — or "help">
---

# /saf — one entry point

Request: $ARGUMENTS

## 1. Route

Read the injected status (or `docs/plan/STATE.md`) first, then pick **one** route:

| The request is… | Route |
|---|---|
| empty, "help", "how do I use this", "what can you do" | **Help** (section 4) — answer it yourself, change nothing |
| a question about this project ("where is…", "why does…", "what's the status") | answer from `docs/INDEX.md` → the topic's home and the code · change nothing |
| "idea …", "it would be nice if …", a thought for later | the idea bank: `npm run task:idea -- add --title "<text>" --problem "<text>" --who "<text>" --signal "<text>" [--source <text>]` — never a card and never a change to a milestone; the command refuses an idea with a missing criterion. Only the owner's words promote one: `task:idea promote <I-id> <M> --said "<the owner's words>"` |
| plan a milestone, or new work that is in no milestone yet | `/saf-plan` — never invent work: ask the owner once whether to add it |
| a bug, error, crash, flaky test | the `debug-protocol` skill — root cause with evidence before any edit |
| "run the tests", "is it working", numbers | the `test-runner` skill (hand it to `qa-runner`) |
| security, secrets, "is this safe" | the `security-review` skill |
| build or change something | the card loop (section 2) |
| `loop`, "keep the lanes busy" | the loop (end of section 2) |

Unclear between two routes → ask one short question with a recommendation.

## 2. Card loop (build or change)

1. Match the request to a card in `docs/plan/tasks/` of an active milestone. The owner's "Go M<n>" activates that milestone and may leave other
   milestones active: several can be active at once, with their cards kept apart by `touch` and `dont_touch`, the lane caps shared by every active milestone (the code lanes and the one main-folder card count all cards in progress), the pick order of `task:next --parallel` round robin over the active milestones so each gets a lane before any gets a second, and a milestone's gate (`task:verify <M>`) waiting for the main folder to be free. A second active milestone is for running a whole milestone beside another; a side card only lends one card of a milestone the owner has not said Go on. No card yet but it belongs to an active
   milestone → `designer` writes the card first, then continue. Unmet `depends` come first.
2. Run it:

| Step | Who | Command |
|---|---|---|
| start | main session | `npm run task:start -- <id>` |
| build | the agent `npm run task:start -- <id>` named | touch only files in `touch` |
| verify | same agent | `npm run task:verify -- <id>` until it passes |
| review | `spec-reviewer` (read only) | `npm run task:diff -- <id>`, then the card id · the review types · the diff path |
| real tests | `qa-runner` | when the card touches UI · multiplayer · performance |
| land | main session | commit |

Give the `spec-reviewer` the card id, the review types the card needs (a comma list of `text` · `data` · `security` · `refactor`, as its agent file defines them; none fits → name no type) and the path `npm run task:diff -- <id>` prints: the file holds exactly the files `npm run task:verify -- <id>` counted as the card's — never build a diff by hand.

Forward the implementer's rule coverage table with each review request.

The reviewer is always a new agent that has not seen the builder's session; the builder never reviews its own card.

After every spec review the main session records the result with `npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]` (`pass`, or `fail` with the kinds that
apply). On `fail` the card is open again: the builder fixes it and runs `npm run task:verify -- <id>` again, no restart. `task:review` does not commit: commit the round file `docs/plan/evidence/reviews/<id>.json` alone
with `git commit -m "chore(plan): review <id> round <n>" -- docs/plan/evidence/reviews/<id>.json`.

**UX/UI loop** (a project with the `uxui-producer` and `ux-reviewer` roles): a card that builds a screen goes producer (mock options) → `ux-reviewer` on the mocks → the owner picks one (`task:approve … --pick`) → build → verify → spec review and `ux-reviewer` on the build → owner. Call the `ux-reviewer` after the producer's mocks and after a screen card passed verify; the main session records its result with `npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]` and the options `--axis ux --page <review file>` (a UX fail counts with spec fails for the review stop). The loop is in docs/card-lifecycle.md, section "UX/UI loop".

A non-blocking finding is not a failed round: the `spec-reviewer` reports it with the file it concerns (and `lintable` when a tool could catch it), and the main session records it with `npm run task:backlog -- add --card <id> --file <path> [--lintable] <note>` in docs/plan/review-backlog.md — not in docs/plan/notes/ (old notes files stay as history). The next card that touches the file shows the row at `npm run task:start -- <id>`; `task:backlog` does not commit, so commit the file alone.

A card that reached the review-stop limit of failed rounds is held: report it to the owner with the four options the command prints (`more` · `accept` · `defer` · `cut`) and never start a third round on your own; on `more`, the designer checks the spec and the card before the builder starts again. Record the answer with the `task:approve <id> --stop <pick> --said "…"` command that the held text prints.

When the owner approves a concrete thing in chat (a file, a sample, a screen), record it at once with `npm run task:approve -- <target> --said "<owner words>" --files <path>[,<path>…] | --slice <gate> | --budget <continue|cut|split> | --stop <more|accept|defer|cut>`, quoting the owner's words; never record an approval the owner did not give. Commit the record alone, as the command prints. A card that later changes an approved file fails `task:verify` until the owner approves again.


The main session waits for the agent's report and never says "passed" before it has read the result line in that report. A report that says a command is "still running" is not a report — ask the agent to finish and report again.

Independent cards may run in parallel.

**Loop** (`/saf loop`): repeat — read `npm run task:next -- --parallel --json`; start every picked card in its lane with its agent (with worktrees off, in the main folder) and every card of `watch` that is not in `active` yet (a watch card holds no lane and has no worktree); when an agent reports, verify, review and merge as the card loop says; then read `npm run task:next -- --parallel` again. Before any report to the owner, dispatch every free lane first (`free lanes:` in the output) — unless a hard stop below applies: a hard stop is reported at once, without dispatching. The loop starts only cards of active milestones and side cards. A card that only watches something over days (`watch: true`) holds no lane and is listed under `watch:`. `LOOP_LIMITS` is in `tools/saf/lib/parallel.mjs`. The loop stops and reports to the owner when:

- a card has `live: true` and no active allow order covers it (standing orders);
- `LOOP_LIMITS.failStreak` verifies or review rounds failed in a row across the loop (a passing verify resets the count);
- the owner must answer something: a ready-pick, a ready-question, a budget ask, a slice ask or a held review;
- the plan has issues (`task:state --check`);
- nothing can start and nothing is in progress.

## 3. Report

Reply in English, results first: what changed for the user · which card · the verify result with real
numbers · anything the owner must decide (once, with options and a recommendation). No stack traces.
Never say "done" without real run output (the `evidence-before-done` skill).

## 4. Help (answer this yourself)

Show the owner, in English:

- **Commands:** `/saf <anything>` (this) · `/saf-plan <M or goal>` (designer writes cards and specs, then waits for Go) ·
  `/saf-setup` (change settings — re-runs the interview)
- **Skills load by themselves** when the work matches: `debug-protocol` · `tdd` · `code-review` · `security-review` · `writing-for-agents` · `handoff` · `evidence-before-done` · `test-runner`
- **Roles:**

| Role | Model | Effort | Does |
|---|---|---|---|
| `designer` | `claude-opus-5-5` | high | Writes milestone plans, cards and specs. Never edits product code. |
| `spec-reviewer` | `claude-opus-5-5` | high | Read-only. Compares a finished card with its spec and reports every mismatch. |
| `implementer` | `claude-sonnet-5-5` | high | Takes one card, writes code and tests, runs task:verify until it passes. |
| `qa-runner` | `claude-sonnet-5-5` | medium | Runs real tests (e2e, load, perf, screenshots) and reports real numbers. Never fixes code to pass. |

- **Open a session per role:**
  - design · write cards/specs · review against specs (`designer` · `spec-reviewer`): `claude --model claude-opus-5-5`
  - build cards · test · specialist work (`implementer` · `qa-runner`): `claude --model claude-sonnet-5-5`
- **Card commands:** `npm run task:start -- <id>` → work → `npm run task:verify -- <id>` → review → commit · status `docs/plan/STATE.md` ·
  how it works `docs/plan/README.md`
- **Try:** `/saf what is the next card?` · `/saf the login page crashes on submit` · `/saf run the tests`

## 5. Releases

`policies.release.auto` is `off`: a release (a version bump pushed, a tag, a publish) happens only when the owner orders it.
`npm run task:release -- <M>` is always safe to run — it only shows every guard and the next version.
