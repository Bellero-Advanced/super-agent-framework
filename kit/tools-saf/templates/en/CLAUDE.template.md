# CLAUDE.md — {{project.name}}

{{#if project.pitch}}
{{project.pitch}}
{{/if}}
{{typeLabel}} · stage: {{project.stage}}{{#if project.domain}} · domain: {{project.domain}}{{/if}}{{#if project.users}} · users: {{project.users}}{{/if}}

This file = unbreakable rules + commands + where to start. Everything else lives in [docs/INDEX.md](docs/INDEX.md) — one home per topic.

## Start every session

1. Current work: the SessionStart hook injects a summary into every session (milestone · card in progress · criteria · files you may touch) · full view `docs/plan/STATE.md` · how cards work `docs/plan/README.md`
2. Find the home of your topic in `docs/INDEX.md` and read only that section — do not read everything
3. Conflicting information → precedence in `docs/DECISIONS.md` §0: latest {{owner}} order → DECISIONS → the topic's home · `docs/archive/` is history, never a source of truth
4. Path-scoped rules in `.claude/rules/` load by themselves when you touch matching files

{{#if projectRules}}
## {{projectRulesHeading}}

{{#each projectRules}}
@{{.path}}
{{/each}}

{{/if}}
## Open a session per role

Agents live in `.claude/agents/` (model + {{#if effortBySize}}effort by card size{{else}}effort fixed per role{{/if}} — `{{cmd.docsCheck}}` verifies) · `/saf <anything in plain words>` routes the work (card loop · plan · bug · test · security · help) · skills in `.claude/skills/` load by themselves.

| Work | Roles | Open the main session with |
|---|---|---|
{{#each sessionRows}}
| {{.work}} | {{.roles}} | `claude --model {{.model}}` |
{{/each}}

`--model` beats `ANTHROPIC_MODEL` and the value saved by `/model` · a session without `--model` should start with `{{models.sessionDefault}}` (set it in .claude/settings.local.json, which git does not track) · `.claude/settings.json` is tracked and must never contain `env`.

## Stack

{{#if stack.summary}}
{{stack.summary}}

{{/if}}
| Item | Value |
|---|---|
| package manager | {{stack.packageManager}}{{#if stack.monorepo}} (monorepo){{/if}} |
| database | {{stack.database}} |
| UI languages | {{uiLanguagesText}}{{#if people.i18nRequired}} — every user-facing string goes through i18n{{/if}} |
| models | preset {{presetName}} · planners `{{models.planner}}` · builders `{{models.builder}}` |

## Commands (run at the repo root)

```bash
{{#each readyCommands}}
{{.cmd}}
{{/each}}
{{cmd.taskStart}}            # start a card (records the starting point to compare files)
{{cmd.taskVerify}}           # the only way a card becomes "done" · task:verify <M> = milestone exit gates
{{cmd.taskAbandon}}          # give up an unfinished card
{{cmd.taskReview}}          # record a review round: pass, or fail with --kind (a fail reopens the card for verify) · --axis <spec|ux> (default spec) · --page <file> (the UX review page of task:page) · with no pass|fail it lists the rounds — main folder only
{{cmd.taskApprove}}  # record what the owner approved in chat (words, pick, sha256 of each file) — `task:verify` then fails a card that changes an approved file · `task:approve --check` compares them all · main folder only
{{cmd.taskDiff}}            # write the reviewer's diff of a started card (exactly the files task:verify counts) and print its path
{{#if lanesOn}}
{{cmd.taskSyncPlan}}        # copy the card, its specs and milestone file from the main folder into a lane card as one plan-only commit — after you amended them during a fix round (main folder only)
{{cmd.taskStartLane}}        # open a lane in its own worktree (code-lane cards)
{{cmd.taskMerge}}            # merge one lane card back (exit 3 refused · 4 conflict · 5 merge checks failed)
{{cmd.taskNext}}             # read only: cards that can start together
{{cmd.taskEnv}}              # export lines (ports) for servers you start by hand inside a lane
{{/if}}
{{cmd.taskNew}}              # write the next card file of a milestone: the id comes from an exclusive create, so two sessions never get the same id · prints the line to add to the milestone's cards: — main folder only
{{cmd.taskState}}            # rebuild STATE.md + .saf/plan.md (--check = verify only)
{{cmd.taskProbe}}            # prove a fresh session knows the current card from the hook
{{cmd.taskReport}}           # milestone report from evidence
{{cmd.taskRetro}}            # write the retro note of a milestone: friction · held cards · failed review kinds · backlog · budget · flow, then the {{owner}}'s Start · Stop · Continue lines (a re-run keeps those lines) — main folder only
{{cmd.taskWatch}}            # the gates that need time after a release (`after: release`): run each one's commands once, ask GitHub with `gh` whether a scheduled run happened (it never starts one), run the after-release items of the cards and add the day to docs/plan/evidence/<M>.watch.json — run it every day from CI or by hand · main folder only
{{cmd.taskApproveOutcome}}  # record the {{owner}}'s answer on a gate with `outcome: true`: did the outcome signal of the brief move — it passes that gate (main folder only)
{{cmd.taskCulprit}}          # the exit gate's full suite failed: find the card that broke it (--cmd "<command>" picks the command)
{{cmd.taskFriction}}         # the workflow got in the way of a card: log it in docs/plan/friction.md (add · close · no argument lists what is open or carded) — add and close: main folder only
{{cmd.taskBacklog}}          # small review findings that can wait: rows in docs/plan/review-backlog.md (add · close · no argument lists the open rows) — add and close: main folder only
{{cmd.taskOrder}}            # the {{owner}}'s standing orders: allow or forbid an action, with exceptions, in docs/plan/orders.md (add · revoke · no argument lists the active orders) — add and revoke: main folder only
{{cmd.taskIdea}}             # ideas wait outside the plan: rows in docs/plan/ideas.md with fixed criteria (add · reject <I-id> --why · promote <I-id> <M> --said "<{{owner}} words>" · no argument lists open and rejected ideas) — add, reject and promote: main folder only; only the {{owner}}'s words promote an idea
{{cmd.taskLog}}              # the live-action log and the AI decision log: append-only files docs/plan/live-log.md (one row per live action) and docs/plan/decision-log.md (one row per AI decision) (live <card> --order <O-id> --dry-run … --result … --rollback … · decision <card> --what … --why … [--undo …] · --check [<M>] exits 1 naming each passed live card without a live row · no argument lists the last rows of each) — live and decision: main folder only
{{cmd.taskLint}}           # static checks of a card before it starts: touch · files · scripts · pipes · specs (errors refuse task:start; no id = every card without evidence of the active and planned milestones, and every card file no milestone lists yet) — read only
{{cmd.taskPrerun}}         # before a card starts: which of its "Done when" commands already pass (a proving command must fail first) — read only
{{cmd.taskDoctor}}          # read only, before a heavy run: CPU load · memory · disk · the measure lock · the lane room from this machine · stale worktrees · leaked temp folders · Docker advice — prints the remove commands, never runs one (exit 1 = free disk below the floor, or no lane room when `lanes.code` is "auto")
{{cmd.taskPause}}           # stop the work for a while: write docs/plan/notes/resume.md, close the lane worktrees (branches and evidence stay) and delete the build outputs named in workflow.pause.clean (--dry-run lists every action and changes nothing) — main folder only; a milestone's status is never changed
{{cmd.taskResume}}          # print the resume note and reopen every paused lane from its branch (main folder only)
{{cmd.taskPage}}           # write a review file as one page next to it: verdict · axes · images side by side · findings (no script, no network)
{{cmd.taskMocks}}           # check the 2–3 mock options of a card (docs/design/mocks/<card>/) and print the {{owner}}'s pick command; --shots adds full-page PNGs with the project's own Playwright, without it "HTML only"
{{cmd.docsCheck}}            # links · commands · paths in agent docs · agents · settings
{{cmd.specMatrix}}           # acceptance scenarios ↔ tests (--check = started cards must have tests)
{{cmd.checkSecrets}}         # no secret values in tracked files
{{cmd.taskPrivacy}}  # read only: scan the tracked files for personal data (e-mail addresses, phone numbers, Thai national ids, card numbers, public IPv4 addresses; in images only GPS tags and text chunks) — prints file:line, the kind and a masked value, never the whole value; does not scan paths in workflow.privacy.skip, never reports workflow.privacy.allow values, does not read a binary file that is not an image, and names a link, a too large file or a file it could not read in a note (--json prints the findings · exit 0 none · 1 findings, a file not read, or git cannot list the files · 2 usage or a bad workflow.privacy) — run it before a repository goes public
{{#if measureOn}}
{{cmd.measure}}              # heavy commands one at a time on this machine (exit 75 = not measured, run later)
{{/if}}
```

{{#if pendingCommands}}
Not set up yet (add the script, then re-run setup): {{#each pendingCommands}}{{.key}} → {{.cmd}}{{#unless @last}} · {{/unless}}{{/each}}

{{/if}}
{{#if pmNpm}}
npm passes arguments after `--`: `npm run task:verify -- T-M1-01`.

{{/if}}
## Unbreakable rules

- **Secrets:** never commit {{envFilesText}} or any secret value · never print values to the screen or logs · inspect env files by counting key names only
- **git:** commit locally in stages · {{#if pushOwner}}push only when the {{owner}} orders it{{else}}push is allowed{{#if policies.autoDeployBranches}} except to {{policies.autoDeployBranches}} (deploys automatically and counts as a release){{/if}}{{/if}}{{#if policies.noForcePush}} · never force-push or rewrite history{{/if}}{{#if policies.protectedBranches}} · protected branches: {{policies.protectedBranches}}{{/if}}{{#if pushOwner}}{{#if policies.autoDeployBranches}} · pushing {{policies.autoDeployBranches}} deploys automatically{{/if}}{{/if}}
- **Deploy:** {{#if deployNone}}this project does not deploy{{else}}{{#if deployOwner}}only when the {{owner}} orders it{{else}}allowed{{/if}}{{#if policies.deploy.target}} · target: {{policies.deploy.target}}{{/if}}{{#if policies.deploy.exceptions}} · exceptions: {{policies.deploy.exceptions}}{{/if}}{{/if}}
- **Cards:** work happens through cards in `docs/plan/` · a card is "done" only when `{{cmd.taskVerify}}` passes · never hand-edit `docs/plan/STATE.md`, `.saf/plan.md` or `docs/plan/evidence/`
- **Evidence:** "done" needs a real run attached — never report done from ticked boxes or guesses
- **No time estimates** — use gates, not dates
{{#if policies.forbiddenPaths}}
- **Never touch:** {{policies.forbiddenPaths}}
{{/if}}
{{#if policies.ownerOnlyPaths}}
- **{{owner}} only (never edit or move):** {{policies.ownerOnlyPaths}}
{{/if}}
{{#if policies.externalServices}}
- **External services you may touch:** {{policies.externalServices}} — nothing else
{{/if}}
{{#if people.i18nRequired}}
- **i18n:** every user-facing string goes through i18n keys ({{uiLanguagesText}})
{{/if}}

## Definition of done

- The card passes `{{cmd.taskVerify}}` — evidence lands in `docs/plan/evidence/`
- Every acceptance scenario the card names has a test with the scenario id in its name, and it passes
{{#if projectChecks}}
- Project checks pass with the run attached: {{#each projectChecks}}`{{this}}`{{#unless @last}} · {{/unless}}{{/each}}
{{/if}}
- `{{cmd.checkSecrets}}` · `{{cmd.docsCheck}}` pass
{{#if reviewEvery}}
- `spec-reviewer` compared the work with the spec (every card){{#if reviewSecurity}} · `security-auditor` reviewed the milestone before its exit gate{{/if}}
{{else}}
- `spec-reviewer` compared M and L cards with the spec; legacy S cards are reviewed together at the milestone gate
{{/if}}
- Card size: M ≤ {{sizeM}} · L ≤ {{sizeL}} changed code lines (tests: M ≤ {{testM}} · L ≤ {{testL}}) — `task:verify` warns above a cap and fails above {{hardStop}} × the cap → the designer splits the card

## Repo layout

```
docs/        INDEX · DECISIONS · plan/ (milestones · tasks · evidence · STATE) · specs/ · archive/ (history)
.claude/     agents/ · commands/ (/saf · /saf-plan) · rules/ · skills/ · settings.json (hooks, no env)
.saf/        plan.md (generated mirror) · manifest.json
tools/saf/   workflow engine (vendored, no dependencies) · saf.config.json = its settings
```

## Working with the {{owner}}

- Reply in {{chatLanguageName}}, plainly, results first · no stack-trace dumps · translate jargon into plain words
- Follow the milestone plan — never invent task lists · the {{owner}} says "Go" per milestone · inside a milestone do not stop to ask about things that already have a recommended default
- New {{owner}} decisions → a new row in `docs/DECISIONS.md` (the AI never marks a row as decided by itself)
- A question that truly needs the {{owner}}: ask once with options and a recommendation, then continue with the parts that do not wait
- Standing orders (docs/plan/orders.md) are read literally: an action is allowed only when an active `allow` order covers it and none of its exceptions apply · a `forbid` order wins over an `allow` · an action no order covers → ask the {{owner}} once with options and a recommendation · never stretch an order to a case it does not name
{{#if tokenSaving.enabled}}
- Token saving: {{#if tokenSaving.silentInterim}}stay silent on interim agent notifications · {{/if}}{{#if tokenSaving.batchReviewerNotes}}non-blocking review findings go to the review backlog · {{/if}}{{#if tokenSaving.reviewerDiff}}give the reviewer a diff file · {{/if}}{{#if tokenSaving.fixFlakyFirst}}fix flaky tests before new work · {{/if}}agents report in {{reportLanguageName}}
{{/if}}
