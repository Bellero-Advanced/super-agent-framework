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
| start | main session | `npm run task:start -- <id>` (code-lane role → `npm run task:start -- <id> --worktree`) |
| build | the agent `npm run task:start -- <id>` named | touch only files in `touch` |
| verify | same agent | `npm run task:verify -- <id>` until it passes |
| review | `spec-reviewer` (read only) | `npm run task:diff -- <id>`, then the card id · the review types · the diff path |
| real tests | `qa-runner` | when the card touches UI · multiplayer · performance |
| land | main session | commit · lane card → `npm run task:merge -- <id>` |

Give the `spec-reviewer` the card id, the review types the card needs (a comma list of `text` · `data` · `security` · `refactor`, as its agent file defines them; none fits → name no type) and the path `npm run task:diff -- <id>` prints: the file holds exactly the files `npm run task:verify -- <id>` counted as the card's — never build a diff by hand.

Forward the implementer's rule coverage table with each review request.

The reviewer is always a new agent that has not seen the builder's session; the builder never reviews its own card.

After every spec review the main session records the result with `npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]` (`pass`, or `fail` with the kinds that
apply). On `fail` the card is open again: the builder fixes it and runs `npm run task:verify -- <id>` again, no restart. `task:review` does not commit: commit the round file `docs/plan/evidence/reviews/<id>.json` alone (before `npm run task:merge -- <id>`)
with `git commit -m "chore(plan): review <id> round <n>" -- docs/plan/evidence/reviews/<id>.json`.
After you amend a card or spec of a lane card, run `npm run task:sync-plan -- <id>` in the main folder before the next fix round: it copies the card, its specs and milestone file into the lane as one plan-only commit that `npm run task:verify -- <id>` does not count. `npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]` with `fail` prints the same hint when those files differ.

**UX/UI loop** (a project with the `uxui-producer` and `ux-reviewer` roles): a card that builds a screen goes producer (mock options) → `ux-reviewer` on the mocks → the owner picks one (`task:approve … --pick`) → build → verify → spec review and `ux-reviewer` on the build → owner. Call the `ux-reviewer` after the producer's mocks and after a screen card passed verify; the main session records its result with `npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]` and the options `--axis ux --page <review file>` (a UX fail counts with spec fails for the review stop). The loop is in docs/card-lifecycle.md, section "UX/UI loop".

A non-blocking finding is not a failed round: the `spec-reviewer` reports it with the file it concerns (and `lintable` when a tool could catch it), and the main session records it with `npm run task:backlog -- add --card <id> --file <path> [--lintable] <note>` in docs/plan/review-backlog.md — not in docs/plan/notes/ (old notes files stay as history). The next card that touches the file shows the row at `npm run task:start -- <id>`; `task:backlog` does not commit, so commit the file alone.

A card that reached the review-stop limit of failed rounds is held: report it to the owner with the four options the command prints (`more` · `accept` · `defer` · `cut`) and never start a third round on your own; on `more`, the designer checks the spec and the card before the builder starts again. Record the answer with the `task:approve <id> --stop <pick> --said "…"` command that the held text prints.

When the owner approves a concrete thing in chat (a file, a sample, a screen), record it at once with `npm run task:approve -- <target> --said "<owner words>" --files <path>[,<path>…] | --slice <gate> | --budget <continue|cut|split> | --stop <more|accept|defer|cut>`, quoting the owner's words; never record an approval the owner did not give. Commit the record alone, as the command prints. A card that later changes an approved file fails `task:verify` until the owner approves again.

A lane card whose spec review failed (`task:review … fail`) stays in its lane: the builder fixes it in the worktree, runs `npm run task:verify -- <id>` there and commits the fix and the evidence on the card branch before `npm run task:merge -- <id>`. With `--kind framework` the command also writes the friction file: the main session commits that file (`friction.md` in the plan folder) alone in the main folder.

While `npm run task:merge -- <id>` runs, nobody commits, stashes or switches branches in the main folder — a commit there swallows the half-done merge. `npm run task:merge -- <id>` holds `MERGE_LOCK` in the git folder; `npm run task:start -- <id>`, `npm run task:abandon -- <id>` and `npm run task:release -- <M>` with `--prepare` or `--tag` refuse while it is held, and a hook (`PreToolUse` on Bash) blocks `git commit`, `merge`, `rebase`, `stash`, `reset`, `checkout`, `switch`, `cherry-pick`, `revert`, `pull` and `am` in the main folder. Wait for the merge to finish, then go on.

The main session waits for the agent's report and never says "passed" before it has read the result line in that report. A report that says a command is "still running" is not a report — ask the agent to finish and report again.

Independent cards may run in parallel — `npm run task:next -- --parallel` lists the safe set.

**Loop** (`/saf loop`): repeat — read `npm run task:next -- --parallel --json`; start every picked card in its lane with its agent (with worktrees off, in the main folder) and every card of `watch` that is not in `active` yet (a watch card holds no lane and has no worktree); when an agent reports, verify, review and merge as the card loop says; then read `npm run task:next -- --parallel` again. Before any report to the owner, dispatch every free lane first (`free lanes:` in the output) — unless a hard stop below applies: a hard stop is reported at once, without dispatching. The loop starts only cards of active milestones and side cards. A card that only watches something over days (`watch: true`) holds no lane and is listed under `watch:`. `LOOP_LIMITS` is in `tools/saf/lib/parallel.mjs`. The loop stops and reports to the owner when:

- a card has `live: true` and no active allow order covers it (standing orders);
- `LOOP_LIMITS.failStreak` verifies or review rounds failed in a row across the loop (a passing verify resets the count);
- the owner must answer something: a ready-pick, a ready-question, a budget ask, a slice ask or a held review;
- the plan has issues (`task:state --check`);
- `npm run task:merge -- <id>` exits 4 or 5;
- nothing can start and nothing is in progress.

## 3. Report

Reply in Thai, results first: what changed for the user · which card · the verify result with real
numbers · anything the owner must decide (once, with options and a recommendation). No stack traces.
Never say "done" without real run output (the `evidence-before-done` skill).

## 4. Help (answer this yourself)

Show the owner, in Thai:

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
| `release-operator` | `claude-sonnet-5-5` | medium | The only role that touches live systems — only on an explicit owner order, dry run first, logged. |

- **Open a session per role:**
  - design · write cards/specs · review against specs (`designer` · `spec-reviewer`): `claude --model claude-opus-5-5`
  - build cards · test · specialist work (`implementer` · `qa-runner` · `release-operator`): `claude --model claude-sonnet-5-5`
- **Card commands:** `npm run task:start -- <id>` → work → `npm run task:verify -- <id>` → review → commit · status `docs/plan/STATE.md` ·
  how it works `docs/plan/README.md`
- **Try:** `/saf what is the next card?` · `/saf the login page crashes on submit` · `/saf run the tests`

## 5. Releases

`policies.release.auto` is `on`: when the owner has closed a milestone (`status: done`), run its release yourself, one step at a
time, and stop at the first step that is refused.

1. `npm run task:release -- <M>` — the dry run: every guard and the plan, nothing is changed. It refuses until every CI job of HEAD (the commit the release starts from) is finished and green (`G-ci`).
2. `npm run task:release -- <M> --prepare` — commits the version bump with the CHANGELOG (every card fragment in `changelog.d/` folded into the new section and deleted) and the release log, then pushes that commit.
3. Wait until every CI job has finished green on that exact commit (`npm run task:release -- <M>` shows it as `G-ci`).
4. `npm run task:release -- <M> --tag` — tags the release commit and pushes the tag; it refuses while any CI job is not green.
5. Report in Thai: the version, the commit, the tag, and every guard that refused.

Never force a push, move or delete a tag, or publish by hand — a refused guard is reported to the owner, not worked around.

## 6. Self-fix (SAF fixes its own proven bugs)

`workflow.selfFix` is `on`: a friction entry of kind `command-failed` or `doc-drift` that one size M card with a test can fix becomes a card
in an **active** milestone without waiting for the owner's Go — at most 3 such cards per milestone
(`SELF_FIX_LIMITS.perMilestone` in `tools/saf/lib/friction.mjs`). The engine checks every condition (`npm run task:state -- --check`).

1. `npm run task:friction -- draft` prints a draft with `self_fix: <F-id>` and `added: self-fix` (keep both lines). Replace `T-M<n>-??` with the next free card id, fill
   `touch` (a test file included) and "Done when" (a command that runs that test file), and save it as the card file.
2. Append the card id to `cards:` of the milestone the card belongs to (an active one) — only that one line of the milestone file.
3. Run `npm run task:friction -- close <F-id> carded <card id>`.
4. Run the normal card loop with the test written first and failing before the fix (the `tdd` skill); the `spec-reviewer`
   checks that the test exercises the friction's evidence. When the card passes `npm run task:verify -- <id>` (a lane card: `npm run task:merge -- <id>`),
   the engine closes the entry as fixed in `docs/plan/friction.md`: commit that file alone right after (an uncommitted main
   folder refuses the next merge).

Anything else — another kind, size L (a self-fix card is size M), no test, the cap reached — waits for `designer` and the owner's Go (`/saf-plan`).
