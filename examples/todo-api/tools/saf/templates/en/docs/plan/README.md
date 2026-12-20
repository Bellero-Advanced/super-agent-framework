# How the plan works — milestones · cards · evidence

Status is never typed by hand. It is computed from three kinds of files:

| File | What it holds | Who writes it |
|---|---|---|
| `docs/plan/milestones/M<n>.md` | goal · scope · exit gates · ordered card list · `status` (several may be `active` at once) | designer · {{owner}} approves |
| `docs/plan/tasks/M<n>/T-M<n>-<nn>.md` | one card: frontmatter + a "Done when" list whose items are commands | designer |
| `docs/plan/evidence/<id>.json` | start point · command results · files changed | the engine only (`task:start` · `task:verify`) |

`docs/plan/STATE.md` and `.saf/plan.md` are generated from those files (`{{cmd.taskState}}`). Never edit them.

## 1. The card loop

```
{{owner}} says Go on a milestone
  → designer writes cards (+ specs with acceptance scenarios)            /saf-plan
  → for each card, in order:
      {{cmd.taskStart}}                       records the starting commit and pre-existing changes
      implementer does the card (touch only the listed files)
      {{cmd.taskVerify}}                      runs every "Done when" command · checks files ⊆ touch · scenario tests exist
      spec-reviewer compares the work with the spec (read only)
      qa-runner runs real tests when the card touches UI / multiplayer / performance
      commit (or {{cmd.taskMerge}} for a lane card)
  → {{cmd.taskVerifyM}}                       exit gates → report → the {{owner}} closes the milestone
```

A card is **done** only when `task:verify` passes. A failed verify keeps the card open and records why (failed commands ·
files outside `touch` · files in `dont_touch` · scenarios without a test).

Before a card starts, `{{cmd.taskLint}}` checks it statically and `{{cmd.taskPrerun}}` runs its "Done when" commands to see that each proving command fails first. A review written as a file (verdict · axes · images · findings) becomes one page for the {{owner}} with `{{cmd.taskPage}}`.

A card is **ready** when `task:lint` finds none of these — a check in the lint, not a meeting. The first two are errors: `task:start` refuses the card and `task:next` leaves it out until the {{owner}} has answered.

- `ready-pick` (error) — the card depends on a taste card the {{owner}} has not picked an option for (`task:approve <taste card> --files … --pick …`)
- `ready-question` (error) — the card's `## Owner questions` section still has an unchecked item (`- [ ]`)
- `ready-scenarios` (warning) — the card's spec lists acceptance scenarios but the card has no `scenarios:`
- `dev-server` (warning) — the card changes UI files or is a taste card but sets no `dev_server:` (`required` · `allowed` · `none`)
- `path-requires` (warning or error) — a rule of `workflow.lintRequires` asks for a command in "Done when" or a file in `touch` that the card lacks

How often the **full** test suite runs is `workflow.testMode` (`every-card` · `targeted` · `milestone`; default
`milestone`). In the deferred modes a card proves itself with its own tests and its evidence says which commands were deferred (`verified.deferred`) and which targeted run replaced them (`verified.targeted`: the files it ran, or why it fell back to the full suite), and `task:verify` prints "full suite deferred to gate". In `milestone` mode the exit gate always runs the full suite, and in `targeted` mode it runs when a lane card
merges (when the gate fails, `{{cmd.taskCulprit}}` finds the card that broke it). Each person can override the mode with
`SAF_TEST_MODE` or an untracked `saf.config.local.json` (it may hold `workflow.testMode`, `workflow.lanes.code`,
`workflow.sideLanes.max` and `models.effort`; any other key, including `$schema`, is refused). Lane caps have no environment variable (every
session must count the same caps) and are at most `LANE_CEILING` in `tools/saf/lib/config.mjs`.

## 2. Card format

Copy [tasks/_template.md](tasks/_template.md). Frontmatter fields:

| Field | Meaning |
|---|---|
| `id` · `milestone` · `title` | `T-M1-01` · `M1` · one line; the file name equals the id, the folder equals the milestone |
| `spec` | spec files this card implements (`docs/specs/…`) |
| `depends` | cards that must pass first |
| `size` | `M` (≤ {{sizeM}} code lines, tests ≤ {{testM}}) or `L` (≤ {{sizeL}}, tests ≤ {{testL}}) — `task:verify` fails above {{hardStop}} × the cap → split the card |
| `role` | who does it: {{roleNames}} |
| `repo` | `.` (default) or a git submodule path — one submodule per card |
| `touch` | globs of files the card may change (required) |
| `dont_touch` | globs that must stay unchanged even if `touch` matches |
| `scenarios` | acceptance scenario ids (`AUTH-AC-01`) — each needs a test with the id in its name |

The "Done when" section: every list item is one command (a leading backticked command, or the whole line). All must exit 0.

An L card also has a "Steps" section (`## Steps`, in Thai `## ขั้นตอน`) of numbered items; each step is one piece of work a single commit can finish, and `{{cmd.taskStateCheck}}` refuses an L card with too few steps (an M card may have the section; nothing checks it). Each step ends with one commit whose subject contains `<card id> step <k>/<n>` (`<n>` = the number of steps), for example `feat(M4): T-M4-03 step 2/4 server routes`. A card that stopped midway resumes at the first step with no such commit (`git log --oneline <start commit>..HEAD`); `task:verify` runs once, after the last step. `{{cmd.taskDiff}}` splits the diff file it writes at those commits — one section per step, then a last section for the work after the last step commit{{#if tokenSaving.reviewerDiff}} — and the reviewer reads it section by section and names the step of each finding{{/if}}.

A card that changes what users see writes its release note in its own file `changelog.d/<card id>.md` (list `changelog.d/<card id>.md` in `touch`), not in `CHANGELOG.md`: one or more `### <Section>` headings (such as `Breaking`, `Added`, `Changed`, `Fixed` or a custom name), each followed by `- ` lines. For example `changelog.d/T-M1-01.md`:

```
### Added

- `task:export` writes the plan as one file.
```

Each card has its own release file. `{{cmd.taskRelease}}` with `--prepare` reads every Markdown file directly inside `changelog.d/`. Within each section it puts the `## Unreleased` lines first, then the fragment lines in file-name order. It orders the sections as Breaking, Added, Changed, Fixed and then other names alphabetically. Blank lines and comments in `## Unreleased` may be discarded. The release commit deletes the folded fragment files. With no fragments, the release uses the existing `## Unreleased` content as before.

## 3. Milestones and exit gates

A milestone file has `status: planned | active | paused | done`, a `cards:` list (order = work order) and `gates:`.
Each gate has `id`, `text` and optional `run:` commands — a gate without commands is a manual check by the {{owner}}.
`{{cmd.taskVerifyM}}` runs every gate and writes `docs/plan/evidence/<M>.json`; `{{cmd.taskReport}}` writes the report (`--html` also writes a page for people who do not read JSON).
A milestone that has `live: true` cards lists `{{cmd.taskLogCheck}}` as the command of an exit gate: it exits 1 naming each passed live card that has no row in the live-action log.
A milestone may list `{{cmd.taskPrivacy}}` as the command of an exit gate: it exits 1 while a tracked file holds personal data, so the milestone cannot pass with a finding open.

Only the {{owner}} moves a milestone to `active` ("Go") or `done`.

**Several milestones may be `active` at once** — no setting limits the count. The {{owner}} says Go per milestone, and a Go on one leaves the others as they are. Use a second active milestone to run a whole milestone beside another{{#if sideOn}}; to borrow one card of a milestone the {{owner}} has not said Go on, use a side card instead{{/if}}. What keeps their cards apart is what keeps cards apart inside one milestone:

- two cards never run together when the `touch` of one overlaps the `touch` **or the `dont_touch`** of the other — inside a milestone and across milestones (the always-allowed files and `workflow.sharedAppend` are left out of that comparison). A milestone planned to run beside another therefore lists the other one's files in `dont_touch` of its cards, and the other way round
- the lane caps are shared: the code-lane cap and the one card of the main-folder lane count every card in progress, of any milestone — a milestone has no lanes of its own{{#if lanesOn}}; `{{cmd.taskNext}}` picks round robin over the active milestones in milestone order (`M2` before `M10`), so every active milestone gets a lane before any gets a second{{#if sideOn}}, then the side cards{{/if}}{{/if}}
- a budget ask, a slice gate, an owner wait and a held review stop only the cards of their own milestone; the other active milestones go on
- `{{cmd.taskVerifyM}}` runs only that milestone's gates and counts only its cards, and it waits for the main folder: it refuses before any gate command while a main-folder card of any milestone is in progress or a merge or release holds the merge lock; for a card it names the card and says to finish or abandon it, for the lock it names what is running and says to wait (cards in a lane worktree do not stop it)
- `task:release` counts only main-folder cards in progress and its dry run and release log list as "also released" the cards of other milestones whose id is in a commit subject since the previous release tag

A milestone may set `budget: <n>` — the number of cards the {{owner}} agreed to at Go — and every card added after Go sets `added: <reason>` (see `ADDED_REASONS` in `tools/saf/lib/budget.mjs`). The plan check refuses more cards without `added` than the budget. Once the added cards reach the step in `BUDGET_LIMITS` (same file), `{{cmd.taskStart}}` refuses a further added card until the {{owner}} answers and the answer is recorded with `task:approve <M> --budget <continue|cut|split>`; `STATE.md`, the session summary and the report show the numbers.

A gate may set `slice: <k>` (no `run:`; one per milestone): the {{owner}} has seen what the gate's text describes before more than `k` cards are done. At `k` done cards `{{cmd.taskStart}}` refuses every card of the milestone until the {{owner}}'s look is recorded with `task:approve <M> --slice <gate id>`; `task:report` opens with what the {{owner}} can see (the milestone's `## Owner can see` section).
{{#if sideOn}}

### Side lanes

Work that does not depend on the active milestones (a landing page, community setup, docs site) can run beside them.
A side card lends one card of a milestone the {{owner}} has not said Go on; to run a whole milestone beside another, the {{owner}} says Go on it too.
The designer lists those cards in `side_cards:` of their **planned** milestone (each must also be in `cards:`):

```yaml
status: planned
cards: [T-M3-01, T-M3-02, T-M3-03]
side_cards: [T-M3-01]
```

- side cards start, verify, merge and get reviewed exactly like other cards — same spec, `touch`, `depends`, size caps and evidence
- the active milestones always come first: `{{cmd.taskNext}}` lists their cards before side cards (tagged `[side lane M<n>]`),
  and a side card starts only in capacity the active milestones leave free
- at most {{workflow.sideLanes.max}} side card(s) in progress at a time (`workflow.sideLanes` in `saf.config.json` — the project's cap; a machine may set its own `workflow.sideLanes.max` in `saf.config.local.json`, and it never adds slots the lane caps do not leave; at most `LANE_CEILING`, no environment variable)
- a side card may depend only on cards that are done or can start themselves
- `docs/plan/STATE.md` and the session summary show each side lane in its own block; side cards never count toward the
  active milestones' done counts or exit gates — they count when their own milestone becomes active
- heavy test runs of a side lane go through the same measure lock as everything else
{{/if}}

## 4. Specs and acceptance scenarios

Specs live in `docs/specs/` (copy [../specs/_template.md](../specs/_template.md)). The "Acceptance" section lists
scenarios with ids like `AUTH-AC-01`. `{{cmd.specMatrix}}` maps scenarios to tests; `{{cmd.specMatrixCheck}}` fails when a
started card lacks a test for one of its scenarios.
{{#if lanesOn}}

## 5. Parallel lanes

Cards whose role works in a **code lane** ({{#each roles}}{{#eq .lane "code"}}`{{.name}}` {{/eq}}{{/each}}) can run in
parallel, each in its own git worktree under `{{workflow.worktreeDir}}/` on branch `{{workflow.branchPrefix}}<id>`.
Other cards run in the main folder, one at a time.

- `{{cmd.taskNext}}` lists cards that can start together (no `touch` overlap · caps: code {{workflow.lanes.code}} · main {{workflow.lanes.main}}{{#if workflow.solo}} · solo paths {{workflow.solo}}{{/if}}) and why others wait — these are the project's caps; a machine may set its own `workflow.lanes.code` in `saf.config.local.json` (at most `LANE_CEILING` in `tools/saf/lib/config.mjs`; there is no environment variable for caps). The main-folder lane stays one card because `{{cmd.taskVerify}}` counts every file changed in the folder since a card's start commit as that card's, so two cards there cannot be told apart
- `workflow.lanes.code` is a number or `"auto"`. With `"auto"` the engine counts the cap each time it decides, from this machine: the CPU cores, the free memory and the free disk of the file system that holds `{{workflow.worktreeDir}}/` (the smallest of the three gives the room, never more than `LANE_CEILING`, and cards in progress of every milestone count as used); a number you set instead turns the reading off. The figures are in `CAPACITY` in `tools/saf/lib/capacity.mjs`, and `{{cmd.taskDoctor}}` shows them and the room they give — it only reads and never deletes a folder (it also lists stale worktrees, leaked temp folders and Docker advice, each with the command to run yourself)
- `{{cmd.taskStartLane}}` opens the lane: the card files must be committed first; evidence is committed on the main branch.
  If steps 3–5 fail it exits 6 — fix the cause, then re-run with `--resume`
- inside the lane: work, then `{{cmd.taskVerify}}` (writes evidence on the lane branch only) · `{{cmd.taskEnv}}` prints the lane's ports
- back in the main folder: `{{cmd.taskMerge}}` merges one card, runs the merge checks ({{mergeChecksText}}) and refreshes status.
  Exit 3 = refused (not passed / dirty main) · 4 = conflict (merge rolled back) · 5 = merge checks failed (merge rolled back)
- an append-only file listed in `workflow.sharedAppend` (default `CHANGELOG.md`) does not make cards overlap, and `{{cmd.taskMerge}}` keeps the lines of both sides when only such files conflict
- with `workflow.testMode` = `milestone` the merge checks skip the full test suite (the gate runs it); when the gate fails,
  `{{cmd.taskCulprit}}` finds the card that broke it
{{/if}}
{{#if measureOn}}

## {{#if lanesOn}}6{{else}}5{{/if}}. Measure lock

Heavy commands (full test run · e2e · perf) run one at a time on this machine: `{{cmd.measure}}`.
Exit 75 = the lock was busy and nothing was measured — run it again later. `{{cmd.measureStatus}}` shows who holds it.
{{/if}}

## {{#if lanesOn}}{{#if measureOn}}7{{else}}6{{/if}}{{else}}{{#if measureOn}}6{{else}}5{{/if}}{{/if}}. Evidence rules

- "Done" means a real run: attach the command output, never a guess or a ticked box
- `docs/plan/evidence/` is written by the engine; never edit or delete it by hand
- If a check is flaky, fix the flakiness first — never retry until green and call it done

## {{#if lanesOn}}{{#if measureOn}}8{{else}}7{{/if}}{{else}}{{#if measureOn}}7{{else}}6{{/if}}{{/if}}. Friction log

When the workflow itself gets in the way of a card, record it in `docs/plan/friction.md` — one append-only file. Kinds:
`review-bounce` (a spec review failed because of a gap in SAF, not in the card's work) · `command-failed` (an engine command
failed, crashed or did the wrong thing) · `doc-drift` (a document, card or template contradicted the code) · `workaround`
(the work needed a step the workflow does not support).

- add: `{{cmd.taskFrictionAdd}}` appends one line dated today (in `people.timeZone`) and prints its id. `--card <id>` links a card of the plan; `area` says where the friction lives (for example `task:merge` or a file path); no field may contain ` · ` or a line break
- close: `{{cmd.taskFrictionClose}}` appends a closing line: `carded` and `fixed` need a card id of the plan, `dropped` needs a reason. An entry that is `fixed` or `dropped` cannot be closed again
- `{{cmd.taskFriction}}` without an argument lists the open and carded entries and the count per status
- lines are never edited or removed: a mistake is closed with `dropped` (and, if needed, a new entry). A line that breaks the format is a plan problem — `{{cmd.taskStateCheck}}` names its line number
- the commands only write the file and never commit: commit it on its own, `git commit -m "chore(plan): friction F-<nnn>" -- docs/plan/friction.md`
{{#if lanesOn}}
- `add` and `close` are refused inside a lane worktree: an agent in a lane puts a `friction:` line in its report and the main session records it
- `{{cmd.taskLog}}` with `live` or `decision` is refused inside a lane worktree too: an agent in a lane puts a `log:` line in its report and the main session records it
{{/if}}
- while an entry is open or carded the session summary shows `Friction: <open> open · <carded> carded`
{{#if pmNpm}}

npm passes arguments after `--`: `npm run task:start -- T-M1-01`.
{{/if}}
