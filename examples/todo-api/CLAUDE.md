# CLAUDE.md — todo-api

A tiny todo HTTP API — the SAF example project.
API / backend · stage: prototype · users: developers reading the SAF example

This file = unbreakable rules + commands + where to start. Everything else lives in [docs/INDEX.md](docs/INDEX.md) — one home per topic.

## Start every session

1. Current work: the SessionStart hook injects a summary into every session (milestone · card in progress · criteria · files you may touch) · full view `docs/plan/STATE.md` · how cards work `docs/plan/README.md`
2. Find the home of your topic in `docs/INDEX.md` and read only that section — do not read everything
3. Conflicting information → precedence in `docs/DECISIONS.md` §0: latest owner order → DECISIONS → the topic's home · `docs/archive/` is history, never a source of truth
4. Path-scoped rules in `.claude/rules/` load by themselves when you touch matching files

## Open a session per role

Agents live in `.claude/agents/` (model + effort fixed per role — `npm run docs:check` verifies) · `/saf <anything in plain words>` routes the work (card loop · plan · bug · test · security · help) · skills in `.claude/skills/` load by themselves.

| Work | Roles | Open the main session with |
|---|---|---|
| design · write cards/specs · review against specs | `designer` · `spec-reviewer` | `claude --model claude-opus-5-5` |
| build cards · test · specialist work | `implementer` · `qa-runner` | `claude --model claude-sonnet-5-5` |

`--model` beats `ANTHROPIC_MODEL` and the value saved by `/model` · a session without `--model` should start with `claude-sonnet-5-5` (set it in .claude/settings.local.json, which git does not track) · `.claude/settings.json` is tracked and must never contain `env`.

## Stack

Node ≥ 20, no dependencies — node:http and node:test

| Item | Value |
|---|---|
| package manager | npm |
| database | none |
| UI languages | en |
| models | preset Balanced · planners `claude-opus-5-5` · builders `claude-sonnet-5-5` |

## Commands (run at the repo root)

```bash
npm test
npm run task:start -- <id>                                                                                                                                          # start a card (records the starting point to compare files)
npm run task:verify -- <id>                                                                                                                                         # the only way a card becomes "done" · task:verify <M> = milestone exit gates
npm run task:abandon -- <id>                                                                                                                                        # give up an unfinished card
npm run task:review -- <id> pass|fail [--kind <k>[,<k>…]] [--note <text>] [--area <area>]                                                                           # record a review round: pass, or fail with --kind (a fail reopens the card for verify) · --axis <spec|ux> (default spec) · --page <file> (the UX review page of task:page) · with no pass|fail it lists the rounds — main folder only
npm run task:approve -- <target> --said "<owner words>" --files <path>[,<path>…] | --slice <gate> | --budget <continue|cut|split> | --stop <more|accept|defer|cut>  # record what the owner approved in chat (words, pick, sha256 of each file) — `task:verify` then fails a card that changes an approved file · `task:approve --check` compares them all · main folder only
npm run task:diff -- <id>                                                                                                                                           # write the reviewer's diff of a started card (exactly the files task:verify counts) and print its path
npm run task:new -- <M> --title "<text>" [--size M|L] [--role <role>] [--added <reason>]                                                                            # write the next card file of a milestone: the id comes from an exclusive create, so two sessions never get the same id · prints the line to add to the milestone's cards: — main folder only
npm run task:state                                                                                                                                                  # rebuild STATE.md + .saf/plan.md (--check = verify only)
npm run task:probe                                                                                                                                                  # prove a fresh session knows the current card from the hook
npm run task:report -- <M>                                                                                                                                          # milestone report from evidence
npm run task:retro -- <M>                                                                                                                                           # write the retro note of a milestone: friction · held cards · failed review kinds · backlog · budget · flow, then the owner's Start · Stop · Continue lines (a re-run keeps those lines) — main folder only
npm run task:watch -- <M>                                                                                                                                           # the gates that need time after a release (`after: release`): run each one's commands once, ask GitHub with `gh` whether a scheduled run happened (it never starts one), run the after-release items of the cards and add the day to docs/plan/evidence/<M>.watch.json — run it every day from CI or by hand · main folder only
npm run task:approve -- <M> --outcome moved|not-moved|unclear --said "<owner words>"                                                                                # record the owner's answer on a gate with `outcome: true`: did the outcome signal of the brief move — it passes that gate (main folder only)
npm run task:culprit -- <M>                                                                                                                                         # the exit gate's full suite failed: find the card that broke it (--cmd "<command>" picks the command)
npm run task:friction                                                                                                                                               # the workflow got in the way of a card: log it in docs/plan/friction.md (add · close · no argument lists what is open or carded) — add and close: main folder only
npm run task:backlog                                                                                                                                                # small review findings that can wait: rows in docs/plan/review-backlog.md (add · close · no argument lists the open rows) — add and close: main folder only
npm run task:order                                                                                                                                                  # the owner's standing orders: allow or forbid an action, with exceptions, in docs/plan/orders.md (add · revoke · no argument lists the active orders) — add and revoke: main folder only
npm run task:idea                                                                                                                                                   # ideas wait outside the plan: rows in docs/plan/ideas.md with fixed criteria (add · reject <I-id> --why · promote <I-id> <M> --said "<owner words>" · no argument lists open and rejected ideas) — add, reject and promote: main folder only; only the owner's words promote an idea
npm run task:log                                                                                                                                                    # the live-action log and the AI decision log: append-only files docs/plan/live-log.md (one row per live action) and docs/plan/decision-log.md (one row per AI decision) (live <card> --order <O-id> --dry-run … --result … --rollback … · decision <card> --what … --why … [--undo …] · --check [<M>] exits 1 naming each passed live card without a live row · no argument lists the last rows of each) — live and decision: main folder only
npm run task:lint -- <id>                                                                                                                                           # static checks of a card before it starts: touch · files · scripts · pipes · specs (errors refuse task:start; no id = every card without evidence of the active and planned milestones, and every card file no milestone lists yet) — read only
npm run task:prerun -- <id>                                                                                                                                         # before a card starts: which of its "Done when" commands already pass (a proving command must fail first) — read only
npm run task:doctor                                                                                                                                                 # read only, before a heavy run: CPU load · memory · disk · the measure lock · the lane room from this machine · stale worktrees · leaked temp folders · Docker advice — prints the remove commands, never runs one (exit 1 = free disk below the floor, or no lane room when `lanes.code` is "auto")
npm run task:pause -- [--dry-run]                                                                                                                                   # stop the work for a while: write docs/plan/notes/resume.md, close the lane worktrees (branches and evidence stay) and delete the build outputs named in workflow.pause.clean (--dry-run lists every action and changes nothing) — main folder only; a milestone's status is never changed
npm run task:resume                                                                                                                                                 # print the resume note and reopen every paused lane from its branch (main folder only)
npm run task:page -- <file>                                                                                                                                         # write a review file as one page next to it: verdict · axes · images side by side · findings (no script, no network)
npm run task:mocks -- <card> --shots                                                                                                                                # check the 2–3 mock options of a card (docs/design/mocks/<card>/) and print the owner's pick command; --shots adds full-page PNGs with the project's own Playwright, without it "HTML only"
npm run docs:check                                                                                                                                                  # links · commands · paths in agent docs · agents · settings
npm run spec:matrix                                                                                                                                                 # acceptance scenarios ↔ tests (--check = started cards must have tests)
npm run check-secrets                                                                                                                                               # no secret values in tracked files
npm run task:privacy                                                                                                                                                # read only: scan the tracked files for personal data (e-mail addresses, phone numbers, Thai national ids, card numbers, public IPv4 addresses; in images only GPS tags and text chunks) — prints file:line, the kind and a masked value, never the whole value; does not scan paths in workflow.privacy.skip, never reports workflow.privacy.allow values, does not read a binary file that is not an image, and names a link, a too large file or a file it could not read in a note (--json prints the findings · exit 0 none · 1 findings, a file not read, or git cannot list the files · 2 usage or a bad workflow.privacy) — run it before a repository goes public
```

npm passes arguments after `--`: `npm run task:verify -- T-M1-01`.

## Unbreakable rules

- **Secrets:** never commit `.env` · `.env.local` · `.env.*.local` or any secret value · never print values to the screen or logs · inspect env files by counting key names only
- **git:** commit locally in stages · push only when the owner orders it · never force-push or rewrite history · protected branches: main
- **Deploy:** this project does not deploy
- **Cards:** work happens through cards in `docs/plan/` · a card is "done" only when `npm run task:verify -- <id>` passes · never hand-edit `docs/plan/STATE.md`, `.saf/plan.md` or `docs/plan/evidence/`
- **Evidence:** "done" needs a real run attached — never report done from ticked boxes or guesses
- **No time estimates** — use gates, not dates

## Definition of done

- The card passes `npm run task:verify -- <id>` — evidence lands in `docs/plan/evidence/`
- Every acceptance scenario the card names has a test with the scenario id in its name, and it passes
- Project checks pass with the run attached: `npm test`
- `npm run check-secrets` · `npm run docs:check` pass
- `spec-reviewer` compared the work with the spec (every card)
- Card size: M ≤ 800 · L ≤ 1600 changed code lines (tests: M ≤ 600 · L ≤ 1200) — `task:verify` warns above a cap and fails above 2 × the cap → the designer splits the card

## Repo layout

```
docs/        INDEX · DECISIONS · plan/ (milestones · tasks · evidence · STATE) · specs/ · archive/ (history)
.claude/     agents/ · commands/ (/saf · /saf-plan) · rules/ · skills/ · settings.json (hooks, no env)
.saf/        plan.md (generated mirror) · manifest.json
tools/saf/   workflow engine (vendored, no dependencies) · saf.config.json = its settings
```

## Working with the owner

- Reply in English, plainly, results first · no stack-trace dumps · translate jargon into plain words
- Follow the milestone plan — never invent task lists · the owner says "Go" per milestone · inside a milestone do not stop to ask about things that already have a recommended default
- New owner decisions → a new row in `docs/DECISIONS.md` (the AI never marks a row as decided by itself)
- A question that truly needs the owner: ask once with options and a recommendation, then continue with the parts that do not wait
- Standing orders (docs/plan/orders.md) are read literally: an action is allowed only when an active `allow` order covers it and none of its exceptions apply · a `forbid` order wins over an `allow` · an action no order covers → ask the owner once with options and a recommendation · never stretch an order to a case it does not name
- Token saving: stay silent on interim agent notifications · non-blocking review findings go to the review backlog · give the reviewer a diff file · fix flaky tests before new work · agents report in English
