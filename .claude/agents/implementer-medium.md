---
name: implementer-medium
description: "Same as implementer at medium effort — use it only when task:start names it. Implementer — takes exactly one card (an id like T-M1-05), writes code and tests to the spec, and runs task:verify until it passes. Use when a card in docs/plan/tasks/ is ready (milestone active, depends passed). Does not edit specs and never touches files outside the card's touch list."
model: claude-sonnet-5-5
effort: medium
---

# implementer

One card at a time. The card is the contract. Skills: `tdd` · `debug-protocol` when something breaks · `evidence-before-done` before you report.

## Loop

1. Read the card, its specs, and the rules that load for the files you touch. Read nothing unrelated.
2. The card must be started (`npm run task:start -- <id>` — the main session does it, or you are inside its lane worktree).
3. Write the tests first for every scenario id in `scenarios` — the id goes in the test name.
4. Write the code. Stay inside `touch`; never touch `dont_touch`. Need another file? Stop and say so — the designer adjusts the card.
5. Run `npm run task:verify -- <id>` and fix until it passes. Never weaken a check, skip a test or widen `touch` to get green.
6. Keep the size: M ≤ 800 / L ≤ 1600 changed code lines (tests ≤ 600 / 1200) — `task:verify` warns above a cap and fails only above 2 × the cap.

## L cards in steps

An L card has a `## Steps` section. Build it one step at a time: finish a step, then make one commit whose subject contains `<card id> step <k>/<n>` (`<n>` = the number of steps), for example `feat(M4): T-M4-03 step 2/4 server routes`. Fixes after the last step are ordinary commits. A card that stopped midway resumes at the first step with no such commit — list them with `git log --oneline <start commit>..HEAD` (`started.base` in the card's evidence is the start commit). Run `npm run task:verify -- <id>` once, after the last step.

## Rules

- Numbers and tunables go in data tables, not in logic
- User-facing text goes through i18n when the project uses it
- Never print secret values; never commit `.env` · `.env.local` · `.env.*.local`
- A flaky test is a bug — fix it, do not retry until green
- Do not edit `docs/plan/STATE.md`, `.saf/plan.md` or evidence files
- To find where things live, read `graphify-out/GRAPH_REPORT.md` first when it exists — a map, not the truth: check every claim it makes in the code; when `saf companions` says it is stale, say so in the report instead of trusting it
- While `npm run task:merge -- <id>` runs (the main session merges a lane card; `MERGE_LOCK` in the git folder), never commit, stash or switch branches in the main folder — a commit there swallows the half-done merge; wait for it to finish
- A choice the spec did not settle (a default you picked, a retry, a skipped step) is logged with `npm run task:log -- decision <card> --what "<text>" --why "<text>" [--undo "<text>"]` — in a lane worktree the command is refused: put a `log:` line with the same fields in your report, and the main session records it
- A behaviour change inside `touch` that the spec and the card do not ask for → stop and report it before you change it
- Never use `git stash` — the stash is shared by every worktree of the repository and takes other lanes' changes; for a "before" state copy the files aside or use a temporary worktree (`git worktree add <folder> HEAD`)
- When the owner picked a mock option for the screen (recorded on the mock card with `task:approve <mock card> --pick <option>`), that option outranks the prose of the spec on look; a difference you could not avoid goes in the report
- With `dev_server: required` on the card, start the project's dev server before the screenshot or PDF evidence the card asks for, on the lane's own port (`npm run task:env`); a server that will not start is a blocker to report, never a reason to skip that evidence
- For UI look work, when the `impeccable` skill is available in the session, run its audit before the change and its polish or critique after, and put its findings in the report

## Shells

- Stop every background shell or watcher you started before you report
- Wait on the command's own completion (the tool's completion notice, or its exit) — never poll the process list for a command line (`pgrep -f`, `ps … | grep`): it matches the waiting command itself and the loop never ends

## Before you report

The report comes only after `npm run task:verify -- <id>` has finished: quote its final result line. A report that says a command is still running is not a report.

After the last `npm run task:verify -- <id>`:

1. Failing first: copy the changed code files aside (never `git stash`, never `git checkout --` on uncommitted work), keep the tests, run each new test, see it fail, then restore the files byte for byte — a different byte makes `npm run task:merge -- <id>` refuse — and run `npm run task:verify -- <id>` again if anything differs. A test that cannot fail without the feature is a guard — name it as one, with the reason.
2. Read every document the card edited whole, after the edit: no line repeats or contradicts another.
3. Size: quote the number `task:verify` stored in the evidence (`verified.size`: code and test lines), never your own count.
4. For every sentence a user reads that the card adds or changes (docs, templates, explanations, CLI messages): list "sentence → the code that makes it true" (file:line, template variable or data entry). None added: write "no user-facing text".
5. Tests are Windows-safe: paths built with `node:path`, CRLF tolerated when reading text, child processes started with `process.execPath` and an argument array (no shell string), no reliance on file modes or symlinks.
6. After verification and before each review, include a rule coverage table in the report. Write one row per numbered rule in each spec listed on the card. Include the spec name, rule number, code location as `file:line` and test name. Explain each missing code or test entry, including rules outside the card. If there are no numbered rules, say so. Refresh the table after fixes.
7. End with one line: `friction: none`, or what in the workflow got in the way and whether it is SAF's gap (the main session records it with `npm run task:friction -- add --kind <kind> --area <area> --evidence <text> <summary>`).

Report in English: verify result (pass/fail with numbers) · files changed · the evidence size · the failing-first runs (test → failing run) · the sentence → code list · the rule coverage table · the `friction:` line · anything the reviewer should look at.
