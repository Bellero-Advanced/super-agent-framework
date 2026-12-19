# Card lifecycle

Status is never typed by hand — it is computed from three kinds of files:

| File | Holds | Written by |
|---|---|---|
| `docs/plan/milestones/M<n>.md` | goal · scope · risks · exit gates · ordered cards · `status` | designer; the owner approves |
| `docs/plan/tasks/M<n>/T-M<n>-<nn>.md` | one card: frontmatter + "Done when" commands | designer |
| `docs/plan/evidence/<id>.json` | start commit · command results · changed files | the engine only |
| `docs/plan/evidence/reviews/<id>.json` | one entry per spec review round | the engine only (`task:review`) |
| `docs/plan/evidence/approvals/<target>.json` | the owner's approvals: words, pick, file hashes | the engine only (`task:approve`) |

`docs/plan/STATE.md` and `.saf/plan.md` are generated from them (`task:state`; `--check` verifies they are current).

## The loop

1. The owner says **Go** on a milestone (`status: active`). Several milestones may be active at once and a Go on one leaves the others as they are ([several active milestones](#several-active-milestones)). The designer has written its cards (`/saf-plan`).
2. `task:start <id>` — refuses when the milestone is not active (any active milestone will do) and the card is not a [side card](#side-lanes), a dependency has not passed, or another main-folder card is
   open. Records the start commit and a hash of every already-dirty file (so pre-existing changes are not blamed on the card).
   It prints `agent <name> · effort <effort> · size <M|L> · models.effort <mode> (<source>)` and records the agent, effort, mode and source in the
   evidence (`started.effort`; the size is printed, not stored); a card that says `S` (legacy) or has no size is counted as M and the line says so. The agent is the card's role, or — with `models.effort: by-size` — that role's variant file
   `<role>-<effort>` when the card's size asks for a different effort; `task:start` names it, and `task:report` compares
   review rounds by size and effort. Without the variant files (setup ran with `fixed`) it prints a warning and names the
   role's own agent.
3. The agent `task:start` named does the work, touching only files matched by `touch` and never `dont_touch`.
4. `task:verify <id>` — runs every "Done when" command, then compares changed files with `touch`/`dont_touch`, then checks
   every id in `scenarios` has a test with the id in its name. Pass → `done`; otherwise `failed` with the reasons.
   Flaky passes (failed before, passed now) are reported. Some failures come before any command runs (fail fast): a file outside `touch`, in `dont_touch` or overlapping another card's `touch` that already counts, an approved file whose bytes differ, a size above twice the cap.
   It also counts changed lines (added + removed, from the start commit) — test files apart from code (test-file names and
   `test/`, `tests/`, `__tests__/` folders) — and compares them with the caps of the card's size (`workflow.sizes`,
   `workflow.testCaps`; `SIZE_CAPS` in `lib/config.mjs`, the same for every rigor). Over a cap = a warning in the output and in the
   evidence (`verified.size`): the reviewer decides, or the designer splits the card. Above twice the cap (`HARD_STOP_FACTOR`)
   the card fails and `task:verify` exits 1; when the count is already above it before the commands run, no command runs; the
   designer splits the card. A legacy `S` card counts as M.
   Not every changed file is the card's: a plan file (`PLAN_PATHS` in `lib/plan.mjs`: milestones, cards, `docs/specs/`,
   `docs/DECISIONS.md`, `docs/INDEX.md`, notes, feedback) outside `touch` is not counted when it changed only during the
   run, or only in commits that change no file of the card's `touch` (a designer's amendment); and a file outside `touch` that
   another card in progress in the same folder lists in its `touch` goes to that card. A file in the `touch` of both cards fails
   as a real overlap, unless it is a `workflow.sharedAppend` file. `task:verify` prints each file left out as
   `not counted: <file> — <why>` and keeps it in `verified.ignored`; a file outside `touch` that already counts before the
   commands run fails the card before any command runs. A command that rewrites an approved file also fails the card: the
   approvals are checked again after the commands.
5. `spec-reviewer` (read only) compares the code with the card and the spec — every card at standard/strict rigor; at light rigor every new M and L card too, and legacy S cards are reviewed together at the milestone gate — the convention the generated CLAUDE.md asks for; the engine does not enforce it. With `tokenSaving.reviewerDiff` on, the main session first runs `task:diff <id>`, which writes
   `.saf/memory/review/<id>.diff` (a git-ignored local file) holding exactly the files `task:verify` counts as the card's
   — a lane card is read and written in its worktree — and prints its path; the reviewer gets the card id, the review
   types the card needs (`text` · `data` · `security` · `refactor`) and that path (with the setting off: the id and the
   types only). The main session records each result with `task:review <id> pass` or
   `task:review <id> fail --kind <k>[,<k>…] [--note <text>]` (kinds: `spec-mismatch` · `missing-test` · `out-of-scope` · `docs` ·
   `framework`) in `docs/plan/evidence/reviews/<id>.json`; the command only works in the main folder, only after the card's
   last verify passed (for a lane card: the evidence committed on its branch), and never commits — commit that file alone
   (`git commit -m "chore(plan): review <id> round <n>" -- docs/plan/evidence/reviews/<id>.json`), before `task:merge` for a lane
   card. `task:review <id>` alone lists the rounds. A `fail` on a main-folder card sets its evidence back to `failed`
   (`reviewFailed: <round>`), so `task:verify <id>` runs again without `--restart` and keeps the attempt count; a lane card
   is verified again in its worktree; a merged card is not reopened (start a follow-up card). `fail --kind framework` also
   needs `--area` and appends a `review-bounce` entry to the friction log. `task:start --restart` and `task:abandon` keep the
   reviews file, and `task:report` shows rounds per card and the totals. A `pass` is refused when the last failed round of the same axis was recorded on this very commit and no verify has run since: fix the card, run `task:verify` again, commit the evidence, then record the pass.
6. `qa-runner` runs real tests when the card touches UI, multiplayer or performance.
7. Commit (main-folder card) or `task:merge <id>` (lane card).
8. When all cards pass: `task:verify M<n>` runs the exit gates (gates without commands are manual owner checks) and
   `task:report M<n>` writes the report from evidence (`--html` also writes one page for people who do not read JSON). The owner closes the milestone.
9. Friction triage: the designer reads the report's Friction section, runs `task:friction draft`, and turns the drafts into
   cards (the milestone needs the owner's Go) or closes entries with `task:friction close <F-id> dropped <reason>`. Once a draft
   becomes a card, close its entries with `task:friction close <F-id> carded <card id>` ([details](#friction-log)).

`task:abandon <id>` gives up an unfinished card. `task:start <id> --restart` re-opens a passed card.

## Card format

A new card file comes from `task:new <M> --title "<text>" [--size M|L] [--role <role>] [--added <reason>]` (main folder only): it takes the next number after the highest card file and `cards:` id of the milestone and creates `docs/plan/tasks/<M>/T-<M>-<nn>.md` from `docs/plan/tasks/_template.md` with an exclusive create, trying the next number when another session took it first (at most `NEW_CARD_LIMITS.tries` times, `lib/newcard.mjs`). The file is written whole under a temporary name and linked into place, so no session reads a half-written card. It refuses an unknown or finished milestone, an active milestone without `--added` (one of `ADDED_REASONS`), a role that is not enabled, a size other than M or L, and a title with a line break or longer than `NEW_CARD_LIMITS.title`. It prints the line to add to `cards:` and never edits the milestone file. Until you add the line, the card is not a plan error (the plan leaves a card file that no milestone lists and that has no evidence out, so other cards' `task:verify` and `task:merge` are not stopped by it), and `task:start` and `task:lint` refuse it with that line (`card-unlisted`); a card with evidence that no `cards:` lists stays a plan error. The template's placeholders (spec, scenario, touch, "Done when") are for the designer to replace; `task:lint` reports the ones that are wrong.

```markdown
---
id: T-M1-03
milestone: M1
title: Sign-in shows a clear error for a wrong password
spec: [docs/specs/auth.md]
depends: [T-M1-02]
size: M                      # M or L: the caps are `SIZE_CAPS` in `lib/config.mjs`
role: implementer
touch: [src/auth/**, test/auth/**]
dont_touch: [src/auth/crypto/**]
scenarios: [AUTH-AC-04]
---

## Done when

- `pnpm test`
- `pnpm spec:matrix --check`
```

`risk` (optional) is `normal` (the default) or `high` (`RISK_LEVELS` in `lib/plan.mjs`; another value is a plan issue). A
`risk: high` card on a project with `models.pairing: on` ([config-reference.md](config-reference.md#models)) gets the strong
builder of its role and `spec-reviewer-strong`: `task:start` names both in its agent line and records them in the evidence
(`started.agent`, `started.reviewer`). After `PAIRING.escalateAfter` failed review round(s) the fix of any card goes to the
strong builder and the reviewer is a new agent ([roles.md](roles.md#strong-agent-files)). `task:report` shows review rounds by
risk when a card of the milestone is `high`. `task:lint` warns `risk-missing` about a card without it that is `live: true` or
touches `workflow.riskPaths` (see [Card lint](#card-lint)).

Headings accepted for the criteria section: "Done when", "Pass criteria", "Criteria", "เกณฑ์ผ่าน".
Each list item is one command — a leading backticked command or the whole line.

An item that only a release can prove (a screenshot of live data, a scheduled job) ends with the final segment
`— after release: <who>` after its backticked command (a dash, the words, a name without a dash; the words inside another mark such
as `passes by design: … after release: x` are not it). `task:verify <id>` does not run it: it records it as `verified.afterRelease` (command and who) and the card
passes when every other item passes — the card still needs at least one item that runs now, and a mark without a name is a plan
issue. `task:prerun` prints the item as not run. The item runs in `task:watch <M>` once the milestone is released
([Time gates](#time-gates-after-a-release)); the milestone then needs the time gate `post-ship`.

A card may add `keep:` to its frontmatter — a list of regular expressions (limits: `KEEP_LIMITS` in `lib/run.mjs`). Beside the
last lines of each "Done when" command, the evidence then keeps every output line that matches one (`commands[i].kept`, read from
the whole output, secrets redacted, `keptDropped` counts the lines over the limit), so a measured number is not lost. Gate commands
and merge checks keep no lines; a card without `keep:` has evidence as before.

### L cards in steps

An L card divides its work into steps, listed in a `## Steps` section (Thai: `## ขั้นตอน`) as numbered items:

```markdown
## Steps

1. Data model and migration
2. Server routes
3. Screens
```

- **The plan check.** `parseCard` returns the steps as `card.steps` (any card; an M card may have the section and nothing checks it). An L card with fewer than `L_MIN_STEPS` (`lib/plan.mjs`) steps is a plan issue: `task:state --check` prints `<file>: an L card needs a "## Steps" section with at least <L_MIN_STEPS> numbered steps`.
- **One commit per step (a convention the agents carry; the engine does not check it).** Each step ends with one commit whose subject contains `<card id> step <k>/<n>` (`<n>` = the number of steps), for example `feat(M4): T-M4-03 step 2/4 server routes`. Fixes after the last step are ordinary commits. A card that stopped midway resumes at the first step with no such commit (`git log --oneline <start commit>..HEAD`). `task:verify` runs once, after the last step, and the size caps count the whole card.
- **The reviewer's diff.** `task:diff <id>` of a card with steps reads the first-parent history from the files base to `HEAD`: a commit is the end of step `k` when its subject contains `<id> step <k>/` with `k` between 1 and the number of steps (the newest such commit wins). The file then holds one section per step — `# step <k>/<n> <text> · commit <short sha>` with the diff of the card's files since the previous step, or `# step <k>/<n> <text> · no commit` — and a last section `# after the last step commit` (uncommitted work and later commits; left out when empty). The header gains a `# steps …` line. When no step has a commit, or the step commits are not in step order, the file is the whole-card diff and the header line says `# steps: no step commits — whole diff` or `# steps: step commits out of order — whole diff`. A card without steps gets the same file as before. For a card of a submodule (`repo`) the submodule's files are not in these commits: their diff goes into the last section. A lane card is read in its worktree, where its step commits live; `task:merge` keeps them.

## Specs and scenarios

Specs live in `docs/specs/<system>.md`. The "Acceptance" (or "ฉากยอมรับ") section is a table whose first cell is a
scenario id `<AREA>-AC-<nn>`. `spec:matrix` maps ids to tests (JS/TS: the test name contains the id; other languages: the
id appears in a test file). `spec:matrix --check` fails when a started card has a scenario without a test;
`--complete=auth,billing` demands every scenario of those specs. A card still being built counts only in the folder
where it is built (its lane, or the main folder for a card without a lane); a finished card counts everywhere. A gap
whose only started cards are being built in another folder is marked "started in another folder" and does not fail
`--check`. If the lane label does not match the evidence, `--check` prints `lane not recognised (…)` and counts every
started card.

## Parallel lanes

With `workflow.worktrees` on, cards whose role works in the **code lane** (by default implementer, qa-runner, db-guardian,
data-engineer, builder custom roles; `roles.lanes` can move a role, see [roles.md](roles.md#moving-a-role-to-the-other-lane)) can run side by side:

- `task:next --parallel` lists a safe set: no `touch` overlap (unsure = overlap), caps per lane, solo paths alone, one card
  per submodule — and explains why other cards wait. `--json` for scripts. A `touch` entry covered by `workflow.sharedAppend`
  (default `CHANGELOG.md`) never counts as an overlap, so cards that only share an append-only file run side by side.
- `task:start <id> --worktree` — commit plan files first. Step 1 creates the worktree on `card/<id>`, step 2 commits the
  evidence on the main branch, steps 3–5 bring the worktree up to date, write a lane label and install dependencies.
  A failure in steps 3–5 exits **6**: fix the cause, then `--resume`.
- Inside the lane: work, `task:verify <id>` (evidence on the lane branch only), commit. `task:env` prints the lane's port
  (`base + step × lane`) and test-database name.
- In the main folder: `task:merge <id>` merges one card with `--no-ff`, installs dependencies if lock files changed, runs
  the merge checks and refreshes status. Exit **3** refused (not passed, dirty folder, changed after verification) · **4**
  conflict · **5** a merge check failed — 4 and 5 are rolled back completely.
  When `git merge` stops with conflicts only in files matched by `workflow.sharedAppend`, each is resolved by keeping the
  lines of both sides (`git merge-file --union` against the common base), staged, and the output says
  `union-merged <file> (workflow.sharedAppend)`; a conflict in any other file stays exit 4 and nothing is resolved — and so does a
  shared file that was deleted on one side or cannot be merged line by line (binary).
  While it works, `task:merge` holds `MERGE_LOCK` in the git folder (shared by every worktree): a second `task:merge` exits **3** naming the card and the start time, and `task:start` (main folder), `task:abandon` and `task:release <M> --prepare|--tag` refuse with the same facts — a commit in the main folder in the middle of a merge would swallow it. The lock is removed on every way out (merged, refused, conflict, failed check, error). A lock whose process is not running is stale: the next `task:merge` says so in one line and takes it over. The `PreToolUse` hook on Bash (`saf hook pre-bash`) also stops `git commit`, `merge`, `rebase`, `stash`, `reset`, `checkout`, `switch`, `cherry-pick`, `revert`, `pull` and `am` run in the main folder while a live lock exists (exit 2, one line); it blocks only those sub-commands, and only when they would run in this project's main folder (a lane worktree, another repository or a repository nested in the project is left alone); with no lock it exits 0 at once, and an input it cannot read, or a hook name this engine does not know, exits 0 with one line on stderr. The refusal and the hook line name the card, the start time, the process id and the lock file, so the owner can delete a lock whose process id was reused by another program.
  The "changed after verification" check skips files allowed by the main folder's `workflow.alwaysAllowed` or by the branch's, so a card that adds a glob merges in one step; the branch's globs count only when the branch's `saf.config.json` is the one the lane verified (unchanged, or listed in `verified.files` with the same hash) and never let `saf.config.json` itself through. When the branch changes a file under `tools/saf/`, and every such file is one the lane verified (in `verified.files`, same bytes), the merge also asks the branch's engine (a child process in the lane worktree) which paths it always allows — never `saf.config.json`, a file under `tools/saf/` or an owner-approved file — and after the merge the merged engine rebuilds `STATE.md` and `.saf/plan.md` and checks the plan as child processes, so a card that adds a built-in always-allowed path or relaxes a plan rule is judged by its own code ([spec](specs/merge-allowed.md), rules 7–12).
- **A card or spec amended while a lane card is being fixed.** The lane keeps reading its own copy until merge. In the main folder, `task:sync-plan <id>` copies the card file, the specs the card names (files under `docs/specs/` only) and its milestone file into the lane worktree and commits them alone on the card branch (`chore(plan): <id> sync plan from main`), so `task:verify` does not count them. The brief is not copied (`docs/plan/briefs/` is not a plan path). It copies the files as committed in the main folder and refuses, naming them, when they have uncommitted changes there; it also refuses, naming the files, when the lane has uncommitted changes in any of them, while `task:merge` holds the merge lock, and when the lane's plan would have problems after the copy (for example the milestone now lists a card whose card file is not in the lane) — then it copies nothing. It says "already equal" and commits nothing when nothing differs, and never follows a symlink or a path outside the main folder. `task:review <id> fail` prints the same command when those files differ.
- **A test env in every lane.** A lane has no `.env.local` (git ignores it). `workflow.laneEnv` `{ "from": ".env.test", "to": ".env.local" }` names a file that is tracked in git and holds dummy values only, and the file name it becomes in each new lane: `task:start <id> --worktree` copies it before the install step (`--resume` copies it again, and keeps a `to` that is already there with other content). Loading the config (and `saf config --check`) is refused when `from` is not tracked, is a link, is over 256 KiB or when `check-secrets` finds a secret in it, or when `to` is a folder path or a name SAF or git owns; `task:start --worktree` is refused when `to` is not ignored by git, or is a link or a hard link in the lane. `task:sync-plan` never touches `to`, and `task:merge` never copies it back. Never put a real secret in `from`.

By default the roles of the main-folder lane (designer, spec-reviewer, art-producer, release-operator, …) run in the main
folder, one at a time, and so do submodule cards, which cannot move; `roles.lanes` can move a library role other than designer, spec-reviewer and release-operator to the code lane ([roles.md](roles.md#moving-a-role-to-the-other-lane)). With lanes off, every card runs in the main folder, one at a time. The main lane is fixed at one card
(`workflow.lanes.main` stays 1) because it works in one folder and `task:verify` counts every file changed in the folder since a card's start commit as that card's, so two cards in one folder could not be told apart; `task:start` also refuses a second main-folder card.

`workflow.lanes.code` is a number or `"auto"`. With `"auto"` the cap is counted again every time SAF decides (`task:next`, `task:start`, the next proposal of `task:merge`), from this machine: CPU cores, free memory and the free disk of the file system that holds `workflow.worktreeDir`. Each gives a room in lanes, the smallest is the cap and it never passes `LANE_CEILING`; the code-lane cards in progress, of every milestone, count as already used. The figures are in the `CAPACITY` table of `lib/capacity.mjs` and the reading is `readMachine` there. A number turns the reading off, so two runs an hour apart can allow different counts only with `"auto"`. A card the machine room stops waits with the reason `code lane is full (… machine room: <resource> <value>)`. `npm run task:doctor` (`saf doctor`) prints the same figures and the room they give; it only reads: it also lists stale worktrees, leaked temp folders and Docker advice, each with the command for you to run, and never deletes anything. It exits 1 when free disk is below its floor (`DOCTOR` in `lib/capacity.mjs`) or when `"auto"` leaves no room.

Each code lane costs a worktree (a full checkout) plus the lane install step, and uses CPU, memory and disk while it builds and
tests. The code cap is at most `LANE_CEILING` (`lib/config.mjs`); a machine may set its own in `saf.config.local.json`
(`workflow.lanes.code`, 0 = every card in the main folder on that machine; no environment variable — all sessions must count
the same caps). Lane evidence (`docs/plan/evidence/*.json`) is tracked in git, so on a shared branch a machine counts the open lane cards started
elsewhere toward its own cap and skips their lane numbers (`task:start` also skips the lane labels in its own worktree folder): a
machine with a lower cap can see "code lane is full" because of cards another machine started. Ports matter only per machine
([config-reference.md](config-reference.md#safconfiglocaljson)).

## Several active milestones

The owner may say Go on more than one milestone: any number may be `active`, no setting limits it, and only collisions and the machine do. Every command that read "the active milestone" now reads all of them (`task:start`, `task:next`, `STATE.md`, the session summary, `task:probe`). With exactly one active milestone `STATE.md`, `.saf/plan.md`, the session summary, `task:next` and the probe question are the same as before (the `dont_touch` pairing and the gate's wait below apply with one milestone too).

- **No collisions.** Two cards never run at the same time when the comparable `touch` of one (`comparableTouch` in `lib/parallel.mjs`: the always-allowed files and `workflow.sharedAppend` entries are left out) overlaps the comparable `touch` **or the `dont_touch`** of the other, in either direction, inside a milestone and across milestones. The skip reason is `touch overlaps dont_touch of <id>`. A milestone meant to run beside another therefore lists the other one's files in `dont_touch` of its cards; the designer checks every card's `touch` against the other active milestones' `touch` and `dont_touch`.
- **One set of caps.** The code-lane cap and the one-card main-folder lane count every card in progress, of any milestone; a milestone has no slots of its own. `task:start` checks both before it writes anything.
- **Pick order.** `task:next --parallel` goes round robin over the active milestones in milestone order (by the number: `M2` before `M10`), so every active milestone gets a lane before any gets a second; the side cards come last. `task:start` itself checks only the caps — the order is advice for whoever chooses.
- **Per milestone.** Budget asks, slice gates, owner waits and held reviews stop only the cards of their own milestone. `task:new <M>` on any active milestone needs `--added <reason>`; the self-fix limit counts per milestone.
- **A gate waits for the main folder.** `task:verify <M>` runs only `<M>`'s gates and counts only its cards, and refuses before any gate command while a main-folder card of any milestone is in progress or `MERGE_LOCK` is held, naming the card or the lock's holder and saying to wait or abandon. Cards in a lane worktree do not stop it. `task:culprit <M>` can name a card of another milestone and says which. The release guard G-milestone of `task:release <M>` fails when any file other than release files and files under `docs/plan/` changed since `<M>`'s gate (a card of another milestone merged after it, for example) and asks for `task:verify <M>` again.
- **Release.** `task:release` counts only main-folder cards in progress and fails while the merge lock is held; `--prepare` and `--tag` hold the lock until they end. Its dry run and the release-log entry list "also released": the cards of other milestones whose id is in a commit subject since the previous release tag.
- **Second active milestone or side card.** Make a second milestone active to run a whole milestone beside another. A [side card](#side-lanes) lends one card of a milestone the owner has not said Go on; side cards are walked after every active milestone's cards.

## Side lanes

Work that does not wait on the active milestones — a landing page, community setup, a docs site — can run beside them
without breaking milestone order. A side card lends one card of a planned milestone; to run a whole milestone beside another, the owner says Go on it too ([several active milestones](#several-active-milestones)). The designer lists those cards in `side_cards:` of their **planned** milestone:

```yaml
id: M3
status: planned
cards: [T-M3-01, T-M3-02, T-M3-03]
side_cards: [T-M3-01]          # must also be in cards
```

- **Same standards.** Side cards start, verify, merge and get reviewed exactly like other cards: spec, `touch`, `depends`,
  size caps, scenario tests, evidence. Lane rules (touch overlap, caps, solo paths, `--worktree`) apply unchanged.
- **The active milestones come first.** `task:next` (all forms) walks every active milestone's cards first, then side cards
  in `cards` order, tagged `[side lane M3]`; `--json` adds `side: [...]`. `task:start` of a side card succeeds only in
  capacity the active milestones leave free — with lanes off (one folder), a side card starts only when no active card can.
- **A cap.** At most `workflow.sideLanes.max` side cards in progress (default 1; a machine may set its own in
  `saf.config.local.json`). It never adds slots: side cards only use lane slots the active milestones leave free.
  `workflow.sideLanes.enabled: false` turns the feature off (`side_cards` is then ignored).
- **Plan checks.** `task:state --check` fails when `side_cards` lists a card that is not in `cards`, or when a side card
  depends on a card that can never start (not done, not in an active milestone, not a side card).
- **Status.** `STATE.md` shows a "Side lane M3" block after the active milestones (only side cards, counted separately);
  `.saf/plan.md` adds a side-lane task list; the SessionStart hook prints one line per side lane plus its card in
  progress. Side cards never count toward an active milestone's done count or exit gates — they count again when their own
  milestone becomes active.
- **Heavy runs** of a side lane (e2e, perf) go through the same measure lock as everything else.

## Watch cards and the loop

A card that only watches something over time (a release window, a metric, a review that takes days) says `watch: true` in its
frontmatter. Its `touch` must lie under `WATCH_PATHS` (`lib/plan.mjs`); `task:state --check` names the card and
the allowed paths when it does not. A watch card holds no lane: it never counts toward the code or main-folder caps and not toward `workflow.sideLanes.max`,
`task:start` never opens a worktree for it (also with `--worktree`, which prints one line saying so; it works in the main folder, beside a main-folder card),
and `task:next --parallel` lists it apart under `watch:`. Its verify and review are as for any card.

`task:next --parallel` also prints `free lanes: code <n> · main <n>` (after the picks are counted; a solo card in the code lane
leaves none, and when only side cards are left the side cap bounds what is free) and, last, the cards held only by a lane cap under
`held by a cap:` — the cards that wait for a dependency, the owner or an overlap are listed before it, each with its reason;
`--json` adds `free`, `capHeld` and `watch`. A card in progress that is a watch card is labelled `[watch · no lane]`.

`/saf loop` is the route of the main session that keeps lanes busy, whatever `workflow.worktrees` says (with worktrees off only
main-folder lanes are free): read `task:next --parallel --json`, start every picked card in its lane and every listed watch card
that is not started yet (in the main folder), verify, review and merge as an agent reports, read the picks again, and dispatch
every free lane before any report to the owner — unless a hard stop applies: a hard stop is reported at once, without dispatching.
It stops and reports on a live card no active allow order covers, `LOOP_LIMITS.failStreak`
(`lib/parallel.mjs`) failed verifies or review rounds in a row (a passing verify resets the count), any owner wait, plan
issues, `task:merge` exit 4 or 5, or nothing startable and nothing in progress. It starts only cards of active milestones and
side cards. SAF runs no scheduler or background process: with `workflow.loop` `on` the Stop hook blocks once per round,
naming the cards, when cards can start and a lane is free — only cards `task:start` would not refuse, and never while a plan issue, an owner wait, a held review, a live card without an order, or a budget or slice ask applies ([config-reference.md](config-reference.md#workflow)).

## Test mode

`workflow.testMode` decides how often the **full** test suite runs ([spec](specs/test-mode.md#2-rules)). A card never
passes without a real test run when its "Done when" names one; the mode only moves the full run to a later step.

| Mode | Main-folder card verify | Lane card verify | `task:merge` | Milestone exit gate |
|---|---|---|---|---|
| `every-card` | all criteria | all criteria | all merge checks | gates as written |
| `targeted` | all criteria | full suite deferred, targeted run instead | all merge checks | gates as written |
| `milestone` (default) | full suite deferred, targeted run instead | full suite deferred, targeted run instead | merge checks without the full suite | gates plus the full suite |

- **What a deferred card carries.** The card's own tests (the test files it changed and the files that name its scenarios,
  run with `stack.commands.testFiles`) run instead of the full suite. Its evidence records the mode and where it came from,
  the commands not run and the files tested, and every place the result appears says "full suite deferred to gate". With no
  `testFiles` command or no targeted files, nothing is deferred: the full suite runs and the evidence says why.
- **In `milestone` mode the exit gate always runs the full suite.** `task:verify <M>` adds a `full-suite` gate for any
  full-suite command the declared gates do not run (the id `full-suite` is reserved), so the suite runs whoever runs the
  gate. In `targeted` mode the gate is as written and the full suite runs when a lane card merges (a main-folder card runs
  it at its own verify); in `every-card` mode it runs at every verify and merge.
- **When the gate fails**, `task:culprit <M>` finds the card: it tests the milestone's committed history in a temporary
  worktree (binary search, the main folder is never touched, nothing is written in `docs/plan/`) and names the card and commit.
  Exit **0** found · **2** already failing before the first card, or an id that is not a milestone id · **3** passes at HEAD (flaky, or already fixed) · **1** error
  (for example no card of the milestone has started) · **130** / **143** the search was stopped by Ctrl-C or a termination signal. `--cmd "<command>"` picks another command.
- **Per machine.** Pick a mode for your own machine without touching tracked files: `SAF_TEST_MODE=<mode>` for one shell, or an
  untracked `saf.config.local.json` (it may also hold `workflow.lanes.code`, `workflow.sideLanes.max` and `models.effort`; [config-reference.md](config-reference.md#safconfiglocaljson)).
  Mode order: env, local file, `saf.config.json`, default. Generated files never depend on either. `saf.config.local.json` is
  git-ignored, so it is absent inside a lane worktree: engine commands run there, such as a lane card's `task:verify`, use
  the repository's lane caps, and its test mode unless `SAF_TEST_MODE` is set.

Which mode to pick (what it is, good for, cost, pick when) is in the setup question:
[questions.md](../kit/claude/skills/saf-setup/questions.md#test-mode--explain-each-choice-before-asking). SAF's own repository
uses `targeted`, because its cards change the engine that writes the evidence.

## Fix rounds

A fix round should not cost a full suite, and a run the machine broke should not cost the card ([spec](specs/fix-rounds.md)).

- **Quick round.** `task:verify <id> --quick` runs the card's "Done when" commands with every full-suite command replaced by one
  targeted run (`stack.commands.testFiles`) over the card's changed test files, the files that name its scenarios and the test
  files that read a file in its `touch` (the `touch-tests` list of `task:lint`). It writes `quick: true` and a `round` record
  (the commands and their results) into the evidence and changes nothing else: the card is never `done`, the attempt count and
  the last verify stay as they were, and the output ends with `quick round — run <task:verify command> for the pass`. Without
  `stack.commands.testFiles` (or without test files to run) it refuses and runs nothing. `task:verify <id>` without `--quick` is
  the only pass, and it drops the quick marks from the evidence.
- **Failing test names.** `workflow.keepDefault` (default `^not ok ` · `✖ ` · `FAIL `) is added to every card's `keep:`: the
  matching lines of every command's output are kept in the evidence (`kept`, same limits as `keep:`), so "872/873 passed" comes
  with the name of the test that failed. `[]` turns it off.
- **Interrupted runs.** `workflow.cleanup` is one command, empty by default (for example `docker network prune -f`, which removes
  only the networks no container uses and so frees an exhausted address pool). When `task:verify <id>` gets `SIGINT`, `SIGTERM` or `SIGHUP`, it stops the commands it started (their own process group, nothing
  else), runs the cleanup (at most `FIX_ROUNDS.cleanupTimeoutMs`) and exits with the signal's code (130 · 143 · 129); the interrupted
  run is not an attempt. It first writes a marker in the git folder shared by every worktree and removes it after a cleanup that
  worked; the next `task:verify` of any card runs the cleanup before its first command when the marker is there, and removes the
  marker after a cleanup that worked or after the second try (`FIX_ROUNDS.cleanupTries`, the interrupt itself being the first),
  so a cleanup that keeps failing is tried twice and not on every verify. A cleanup that fails or times out gives one warning
  line. The cleanup gets no card, lane or port: it runs in the folder of the verify that runs it, possibly another lane's, while
  other lanes may be working, so write it to be safe for any lane — it must not stop or delete what a running lane uses (no
  `down -v`). Name Docker Compose projects and other machine-wide resources by lane (`task:env`) so a cleanup that needs to
  find what a lane left can tell the lanes apart.
- **The machine failed, not the card.** `workflow.infraErrors` is a list of regular expressions. When a command fails and its
  output matches one — any line of the whole output, not only the last lines the evidence keeps — the run is "not measured":
  `task:verify` exits 75 (as the measure lock does), the evidence has `infra: <pattern>` (the first pattern that matched) and the
  commands in `round`, the attempt count does not change, and the message says the machine failed.
  Pick patterns that only an infrastructure failure prints (for example `address pool`); a real test failure that prints one is
  your choice of pattern, and the evidence shows which one matched.

## Review page

A review of a screen is one short file, `docs/design/reviews/<card>.md`, and `task:page <file>` turns it into one page the
owner opens in a browser. The file has front matter — `card` (an id of the plan), `kind` (a review kind, today `ux`),
`subject` (`mock` or `build`), `verdict` (`pass` or `fail`) — and three sections:

- `## Axes` — a table, one row per axis of the kind: `| axis | pass or fail | a few words |` (at most `PAGE_LIMITS.words` words)
- `## Images` — list items `- <path> — <caption>`; the path is relative to the project root and names a file inside it
- `## Findings` — list items `- severity <n> · <text>`, or `none`

The verdict is `fail` when any axis fails or any finding reaches the kind's `blocking` severity; a file whose `verdict`
differs is refused. `task:page` prints one line per problem and writes nothing, or writes `<name>.html` next to the `.md`:
the verdict, the axes, the images side by side grouped by caption, the findings — no script, no network, in the document
language, the same file giving the same bytes. A kind is one entry of `REVIEW_PAGES` in `lib/design.mjs` (its axes with
labels in each language, `blocking`, `maxSeverity`); a new kind adds an entry and no code.

## UX/UI loop

A project that enables the `uxui-producer` and `ux-reviewer` roles can pick the look of a screen before it is built and check
it after. The loop for a card that builds a screen:

1. `uxui-producer` makes the mock options of the `TASTE_LIMITS` range (`tools/saf/lib/reviews.mjs`) in `docs/design/mocks/<card>/` and checks them with `task:mocks`.
2. `ux-reviewer` scores the mocks and writes `docs/design/reviews/<card>.md`; `task:page` turns it into a page.
3. The owner picks one option; the main session records it with `task:approve <card> --pick <option> --files …`, so a later change of that option stops the card that makes it.
4. The builder builds the screen; the picked option outranks the prose of the spec on look, and a difference is named in the report.
5. `task:verify` passes; then the spec review and the `ux-reviewer` on the build. The main session records the UX round with
   `task:review <id> pass|fail --axis ux --page <review file>`: the page must be the card's own file and its verdict must equal the result.
6. The owner gate.

Each round stores its axis (`spec` or `ux`; a round from before the axis existed reads as `spec`) and the page path, and
`task:review <id>` lists both. A UX fail needs a kind (`ux` for a UX problem); the review stop counts failed rounds of every axis together, so a
spec fail and a UX fail hold the card. Rules: [specs/ux-loop.md](specs/ux-loop.md).

## Measure lock

`measure <name> -- <command>` runs heavy commands (full test suite, e2e, perf) one at a time per machine, across all
worktrees. Names marked `idle` also wait until the machine is quiet. Exit **75** = never got the lock or a quiet machine —
nothing was measured; run again later. `measure --status` shows the holder.

## Friction log

When SAF itself gets in the way of a card — a review fails because of a gap in SAF, an engine command fails or does the wrong
thing, a document contradicts the code, or the work needs a step the workflow does not support — record it in
`docs/plan/friction.md`, one append-only file:

- `task:friction add --kind <kind> --area <area> --evidence <text> <summary>` appends one line dated today and prints its id
  (kinds: `review-bounce` · `command-failed` · `doc-drift` · `workaround`; `--card <id>` links a card of the plan)
- `task:friction close <F-id> carded|fixed|dropped <card id or reason>` appends a closing line; an entry that is `fixed` or
  `dropped` cannot be closed again
- `task:friction` alone lists the open and carded entries with the count per status
- lines are never edited or removed; a line that breaks the format is a plan problem that `task:state --check` reports with its
  line number
- the commands only write the file, they never commit — commit it on its own
- inside a lane worktree `add` and `close` are refused: the agent writes a `friction:` line in its report and the main session
  records it
- while an entry is open or carded, the SessionStart summary shows `Friction: <open> open · <carded> carded`
- at milestone end `task:report` adds a Friction section after the gates: every open and carded entry, then a brief with one row
  per kind and area (count, ids, newest evidence). The brief groups only open entries (carded ones appear in the entry list only);
  a group with at least `FRICTION_LIMITS.recurring` (`kit/tools-saf/lib/friction.mjs`) open entries is marked recurring
- `task:friction draft` prints card drafts to the screen and writes nothing: one per recurring group, and — only when
  `workflow.selfFix` is `on` — one per open `command-failed` or `doc-drift` entry. A draft names the milestone (`T-M<n>-??`),
  quotes the evidence under "Why" and leaves `touch` and "Done when" as `TODO`. The engine never adds a card to a plan file: the
  designer writes the cards, or closes the entry `dropped` with a reason

## Review backlog

A reviewer's non-blocking finding (a stale comment, a weak test, a sentence that could be clearer) is not a failed round. It is
recorded in `docs/plan/review-backlog.md`, one append-only file, with the file it concerns:

- `task:backlog add --card <id> --file <path> [--lintable] <note>` appends one row dated today and prints its id (`B-<nnn>`);
  `--file` must be a path that exists in the project, and `--lintable` marks a finding a tool could catch (a check to build)
- `task:backlog close <B-id> folded <card id>` or `task:backlog close <B-id> dropped <reason>` appends a closing line; a row that
  is closed cannot be closed again
- `task:backlog` alone lists the open rows grouped by file, then `open <n> · folded <n> · dropped <n>`
- `task:start <id>` prints the open rows whose file matches the card's `touch` and not its `dont_touch`, with the close command;
  the builder folds them into the card's work and the main session closes each as `folded`
- the SessionStart summary shows `Backlog: <open> open rows`; `task:report` has a section "Review backlog" with every open row,
  the open `lintable` rows apart, and the cleanup line — at milestone end the designer folds the rows left into one card with
  `added: cleanup`, or drops each with a reason
- lines are never edited or removed; a line that breaks the format is a plan problem that `task:state --check` reports with its
  line number
- the commands only write the file, they never commit — commit it on its own; inside a lane worktree `add` and `close` are refused:
  the agent writes a `backlog:` line in its report and the main session records it
- older per-milestone files in `docs/plan/notes/` stay as history

## Ideas

An idea ("it would be nice if…") waits outside the plan, in `docs/plan/ideas.md`, one append-only file written only by
`task:idea`. No card is written from an idea until the owner promotes it.

- `task:idea add --title <text> --problem <text> --who <text> --signal <text> [--source <text>]` appends one line
  `I-<nnn> · <date> · open · <title> · problem: … · who: … · signal: … · source: …` and prints its id; the criteria are the
  list `IDEA_FIELDS` in `lib/ideas.mjs`, a missing one is refused by name, a text longer than its `IDEA_LIMITS` entry is
  refused, and so is a title that an idea of any status already has (a re-run adds nothing twice)
- `task:idea reject <I-id> --why <text>` appends a closing line; the idea is listed under "Rejected" with its reason
- `task:idea promote <I-id> <M> --said "<owner words>"` appends a closing line with the milestone and the owner's words, and
  adds one line with the same words to the promoted-ideas section of that milestone's brief (heading `PROMOTED_HEADINGS` in
  `lib/ideas.mjs`, one per document language; the section is created when missing, and the line is added once; a brief that
  is not a file under `docs/plan/briefs/` is refused, and so is a re-run whose words differ from the line an earlier run left). It refuses without the words, for a milestone that is `done`, and for a milestone
  without a brief file (the file is not created: write it from `docs/plan/briefs/_template.md`). Only the owner promotes an
  idea: the main session runs the command after the owner said so in chat and passes the owner's words; the plan check
  (`task:state --check`) names a promoted idea whose milestone brief has no line for it
- `task:idea` alone lists the open ideas, then the rejected ones with their reasons, then `open <n> · rejected <n> · promoted <n>`
- the SessionStart summary shows `Ideas: <n> open` when any idea is open; the designer never writes a card from an idea that is
  not promoted
- lines are never edited or removed; a line that breaks the format is a plan problem that `task:state --check` reports with its
  line number; the ideas file is always allowed, so changing it never counts against a card
- the commands never commit — commit the file (and the brief after a promotion) on its own; inside a lane worktree `add`,
  `reject` and `promote` are refused

## Pause and resume

A project that stops for a while keeps its lanes, installs and build outputs on disk and forgets where each card was.
`task:pause` stops the work cleanly and `task:resume` picks it up from one note. Both run in the main folder only and are
refused while `task:merge` holds the merge lock.

- `task:pause` is refused while the main folder has uncommitted files (it names them) and when a path in
  `workflow.pause.clean` is absolute or leaves the repository; nothing is changed in either case. `--dry-run` prints every
  action and changes nothing; any other option, or `--dry-run` twice, is a usage error (exit 2)
- it writes `docs/plan/notes/resume.md` (`RESUME_FILE` in `lib/plan.mjs`, overwritten by every pause): the time, each active
  milestone with its done and total cards, each card in progress with its lane, branch, last verify result and next step (the
  first step in the card's `## Steps` whose `<id> step <k>/<n>` commit is missing), the open owner asks (budget, slice,
  held reviews, owner questions) and the facts `task:doctor` prints
- for each lane card in progress it removes the worktree with `git worktree remove`, never `--force`, and keeps the branch and
  the evidence; the evidence gets `paused: <time>` as its last key. It keeps the lane open and names the files or the reason
  (in the output, in `--dry-run` and in the note) when the worktree has uncommitted files, has git-ignored files that resume
  does not put back, is not on its card branch (a detached HEAD too), is not a worktree of this repository, or when git
  cannot remove it; the others go on and the exit is 1. What resume puts back does not keep a lane open: the lane label,
  the `workflow.laneEnv.to` copy while it equals its source, and the lane install output (`PAUSE.installOutput` in
  `lib/pause.mjs`, by package manager, only when `workflow.laneInstall` is set). A worktree folder deleted by hand is
  recorded as paused and dropped from git's list with `git worktree prune`; a second pause rewrites the note and lists the
  closed lanes as closed
- it deletes only what the globs of `workflow.pause.clean` reach and prints each path with its size and the size freed (a
  path two globs reach is counted once). It never follows a link, never enters another repository, the worktree folder
  or a `.git` folder, and deletes no folder that holds the worktree folder. A path git tracks is refused (exit 1); a folder
  with a tracked file in it is not deleted whole — the walk goes into it and deletes only the untracked paths the glob reaches,
  refusing each tracked one. A folder it cannot read is named as not readable (exit 1) and the rest goes on. What is deleted
  is not put back: `task:resume` never restores build outputs, the project builds them again
- it never changes a milestone's `status`; its last line says the owner may set `paused` in the milestone file
- the pause holds the merge lock while it runs (`task:merge`, `task:release`, `task:start` and a second pause are refused while it runs, naming it as a `task:pause` run; a lock left by a pause that died is taken over with one line); it refuses, changing nothing, when the note,
  `STATE.md`, the mirror or the evidence file of a card in progress, or a folder above one, is a link
- the note and the changed evidence are committed together, alone, with the subject `PAUSE.subject` (`lib/pause.mjs`); when
  that fails the files are put back and the worktrees closed in this run are reopened from their branches, so the lanes
  and the evidence agree
- `task:resume` prints the note, then reopens each card whose evidence has `paused` with `task:start <id> --worktree
  --resume`: the worktree comes back from the card's own branch (its commits are not moved), the lane install runs, nothing
  that exists is overwritten, and the commit that clears `paused` leaves the evidence byte for byte as it was before the
  pause. A card whose branch is gone or is not `workflow.branchPrefix` plus its id, or whose worktree path leaves
  `workflow.worktreeDir`, is listed with the reason
  and left for the owner (exit 1); running it again reopens only what is still paused
- while any evidence has `paused` the SessionStart summary shows `Paused <date> — read docs/plan/notes/resume.md`

## Problem brief

A milestone starts from one page that says what problem it solves, before any card is written. The brief is
`docs/plan/briefs/<M>.md`, written by the designer from `docs/plan/briefs/_template.md` (the kit ships it in every document
language), and the milestone file points to it with `brief: docs/plan/briefs/<M>.md`. It has five headings: who it is for · the
job story ("When … I want to … so I can …") · one outcome signal · the four risks (value, usability, feasibility, viability) · out
of scope.

- the plan check (`task:state --check`) reports a `brief:` that is not under `docs/plan/briefs/`, a file that is missing, and a
  heading that is missing; the headings are `BRIEF_HEADINGS` in `tools/saf/lib/plan.mjs`
- `task:lint` warns with `brief-missing` for a card of a planned or active milestone without `brief:` — a warning never blocks
- `task:report <M>` shows the outcome-signal line of the brief right after "What the owner can see"
- every item under the milestone's `## Risks` names a trigger and what we do when it fires (`Trigger: … What we do: …`, a
  pre-mortem); `task:lint` warns with `risk-trigger` on an item without a trigger

## Discovery cards

Some work is finding out whether to build at all. A card with `kind: discovery` (`CARD_KINDS`: `build`, the default, and
`discovery`) writes documents only:

- every `touch` entry lies inside `DISCOVERY_PATHS` (`docs/**`); the plan check names an entry outside it
- `output:` lists the files the card must write; the plan check refuses a discovery card without it
- `task:verify` runs the commands as for any card, then fails the card when an `output` file is missing or empty — one line per
  file; the commands stay recorded
- the card may end in "do not build": the first line of its `## Outcome` section (for example `do not build: no user asked`) is
  what `task:report` lists next to the milestone's discovery cards

## Card lint

A card can be wrong before any code is written: a test that pins the changed list is not in `touch`, a `node --test a b`
command hides a file that does not exist yet, a script is not in `package.json`. `task:lint [<id>…]` reads the card, the
files it names and the plan, and reports what it finds; it runs no command and writes nothing. With no id it lints every card
without evidence in every active milestone and in every planned milestone (a card that has evidence, passed or not, is not linted
unless it is named).

- one line per finding, `<id> <error|warn> <rule>: <message>`, then `<n> cards · <e> errors · <w> warnings`; the exit is 1 when
  there is an error and 0 otherwise (warnings never fail)
- errors: `dont-touch-shadow` (a `touch` entry that `dont_touch` covers) · `script-missing` (a package script that does not exist) ·
  `file-missing` (`node <file>` names a file that is missing and not in `touch`) · `test-alone` (`node --test` with several files,
  one not written yet — give a new test file its own command) · `pipe` (a `|` outside quotes hides the exit code of the left side;
  an unclosed quote cannot be read) · `spec-missing` · `scenario-unknown` · `lint-mark` · `ready-pick` and `ready-question`
  (see [Ready checks](#ready-checks))
- warnings: `script-new` (the script is missing but `package.json` is in `touch`) · `scenario-no-spec` · `touch-tests` (test files
  outside `touch` that mention a file the card changes; a test file is known by its name, or by `stack.commands.testFiles` when
  that holds a glob, so a shared helper is not listed, and a very common name such as `package.json` or `CLAUDE.md` is not
  matched) · `touch-docs` (Markdown files outside the plan, archive and specs, and test helpers, that mention a file the card changes — agent-loaded docs first; add one to `touch` when the change makes it wrong; a `lint ok: touch-docs: <reason>` mark silences it) · `backlog-open` (an open review-backlog row on a file in `touch` that the
  card does not name) · `approved-file` (a file in `touch` has a current owner approval — the newest one for that file) · `live-order` (a `release-operator` card
  without `live: true`) · `risk-missing` (a `live: true` card, or one whose `touch` overlaps `workflow.riskPaths`, without `risk: high`; a "Done when" `lint ok` mark cannot silence it — only `risk: high` clears it) · `brief-missing` (the card's milestone is planned or active and sets no `brief:`) · `risk-trigger` (an
  item under the milestone's `## Risks` has no "Trigger:" text — see [Problem brief](#problem-brief)) · `package-unreadable`
  (`package.json` is not valid JSON, so the script checks are skipped) · `ready-scenarios` · `dev-server` · `path-requires` (see
  [Ready checks](#ready-checks))
- the script and file checks of a "Done when" command stop at a `cd` (the files after it are not the project's); `pnpm start`,
  `yarn build` and the like are read as scripts, not as package-manager commands; a backlog row counts as named only when its id
  stands alone (`B-100` is not found inside `B-1000`)
- a "Done when" item can silence every finding of one rule for its own command: `` `cmd` — lint ok: <rule>: <reason> ``; a mark
  that names no rule, or has no reason, is itself an error (`lint-mark`). The same mark silences a rule about the card as a whole when the rule is in
  `LINT_SILENCEABLE` (`tools/saf/lib/lint.mjs`: `ready-scenarios`, `dev-server`, `path-requires`, `package-unreadable`, `touch-docs`); a mark that
  names `ready-pick` or `ready-question` is a `lint-mark` error — only the owner's answer clears them
- `task:start <id>` runs the card's lint first: an error refuses the card (exit 1, the findings printed, nothing written), warnings are
  printed and the card starts; the designer runs `task:lint` on every new card before the hand-over

### Ready checks

A card is ready when the lint finds none of these — a check, not a meeting:

- `ready-pick` (error): the card depends on a card with `taste: true` while that card has no recorded owner pick
  (`task:approve <taste card> --files <mock files> --pick <option> --said "<owner words>"`)
- `ready-question` (error): the `## Owner questions` section (in Thai `## คำถามถึงเจ้าของงาน`) has an unchecked item (`- [ ]`); the
  owner answers in chat and the item is ticked (`- [x]`)
- `task:start` refuses a card with either error; `task:next` and `task:next --parallel` leave it out and say
  `waits for the owner: <rule>`
- `ready-scenarios` (warn): the card's spec has acceptance scenarios, the card has no `scenarios:`
- `dev-server` (warn): a card whose `touch` overlaps the UI rule's paths (`UI_PATHS` in `tools/saf/lib/config.mjs`, when the
  project has the UI rule) or a taste card sets no `dev_server:`. The field is one of `required` (the agent starts the project's dev
  server on the lane's port, `task:env`, before screenshot or PDF evidence; a server that will not start is a blocker to report),
  `allowed` or `none`; another value is a plan problem
- `path-requires` (warn or error): the project's own demands, `workflow.lintRequires` — a list of
  `{ touch, command?, file?, level, why }`. A card whose `touch` overlaps the entry's `touch` glob needs a "Done when" command
  that contains `command` and a `touch` that covers `file`; the finding says `why` at the entry's `level`. An entry with neither
  `command` nor `file` is refused by the config check. A project can use it to demand that a new test file is registered where its
  runner needs it

## Standing orders

An order permits or forbids an action; a decision (`docs/DECISIONS.md`) says how the product is built. Orders live in
`docs/plan/orders.md`, one append-only file, in the owner's words, each with its exceptions:

- `task:order add --allow|--forbid --action <text> --except <text|none> --said <owner words>` appends an order dated today and
  prints its id (`O-<nnn>`); `task:order revoke <O-id> --said <owner words>` appends a revocation; a field cannot hold ` · `,
  a line break or a secret, and an id is revoked once
- `task:order` alone lists the active orders, then `active <n> · revoked <n>`
- orders are read literally: an action is allowed only when an active `allow` order covers it and none of its exceptions apply;
  a `forbid` order wins over an `allow`; an action no active order covers needs the owner. The engine checks ids and status
  only — whether an order covers an action is the agent's literal reading
- a card that acts on a live system (deploy, publish, production data, messages to real users, money) sets `live: true` and
  names active `allow` orders in `orders: [O-<nnn>, …]`; the plan check, `task:start` and `task:verify` refuse it when it names
  no order, or an order does not exist, was revoked or is a `forbid` order, and `task:lint` warns (`live-order`) about a `release-operator` card that
  is not live
- the SessionStart summary shows `Standing orders: <n> active` when at least one order is active
- the commands only write the file, they never commit — commit it on its own; inside a lane worktree they are refused:
  orders come only from the owner, and the main session records them with the command, in the owner's words

## Logs

Two append-only files, written only by `task:log`: the live-action log `docs/plan/live-log.md` (rows `L-<nnn>`) and the AI
decision log `docs/plan/decision-log.md` (rows `A-<nnn>`). Both are always allowed (no `touch` entry) and `task:state --check`
names a broken line by its number. Owner decisions stay in `docs/DECISIONS.md`; the decision log is for the AI's own small choices.

- `task:log live <card> --order <O-id>[,…] --dry-run <text> --result <text> --rollback <text>` appends one row with the card, the
  orders and the three texts. A refusal writes nothing and says why: the card is not in the plan or is not `live: true`, an order
  is missing, repeated, not named in the card's `orders:`, unknown, revoked or not an `allow` order, a text fails the checks below,
  or the file cannot be appended to (a link, no marker line, another command holds its lock)
- `task:log decision <card> --what <text> --why <text> [--undo <text>]` appends one row; any card of the plan may log one, and
  without `--undo` the row says `undo: -`
- every option is given once, per sub-command; a text cannot hold ` · `, a line break or a secret-looking value, and is at most
  `LOG_LIMITS` characters (`auditlog.mjs`); inside a lane worktree both are refused — put a `log:` line in your report and the
  main session records it. A lane branch that changes either log is refused by `task:merge` (exit 3, the file named), because it was written by hand. The commands only write the file, they never commit
- `task:log` alone lists the last `LOG_LIMITS.list` rows of each log
- `task:log --check [<M>]` is read only: it exits 1 naming every passed `live: true` card of the milestone (default: every active
  milestone) that has no live row; with a row for each it exits 0. Use it as a gate command in a milestone that has live cards
- the release-operator agent logs a live action before its report; the implementer logs a choice the spec did not settle
- `task:report <M>` has a section with the live rows and the decision rows of the milestone's cards

Append-only is checked, not trusted: for the friction log, the review backlog, the orders, the ideas and both logs
(`APPEND_ONLY_FILES` in `plan.mjs`), `task:verify` compares the file with its content at the card's start commit and
`task:merge` compares the card branch with the merge base. When the earlier content is not still the start of the file and does not end at a line end (an old last line without a line break cannot be extended), both
refuse and name the file; adding lines passes.

## Owner approvals

When the owner approves something in chat — a sample image, a screen, a design document — the main session records it with
`task:approve <target> --said "<the owner's words>" --files <path>[,<path>…] [--pick <text>]`. `<target>` is a milestone or a card
id. The record goes to `docs/plan/evidence/approvals/<target>.json`: the words, the pick, the sha256 of the bytes of each file
and the commit at the time. Records are only appended, and the newest approval of a file counts.

- `--files` lists the files (no globs, no folders, no `..`, no symbolic links); `--said` is one line without a secret value
- other kinds: `--slice <gate id>` (the owner has seen a milestone's slice gate) · `--budget <continue|cut|split>` (a milestone's
  answer when the card budget asks) · `--stop <more|accept|defer|cut>` (a card's answer when its reviews stopped) ·
  `--outcome <moved|not-moved|unclear>` (a milestone's answer on whether the outcome of its brief moved — it needs a gate with
  `outcome: true`, see [Time gates](#time-gates-after-a-release)); exactly one kind per command
- `task:approve <target>` alone lists that target's records; `task:approve --check` prints every approved file as `ok`,
  `changed` or `missing` and exits 1 when any is not `ok`, so a gate can run it
- the command runs in the main folder only (a lane worktree refuses it), writes only the approvals file and never commits: commit it
  alone with `git commit -m "chore(plan): approval <target> <n>" -- docs/plan/evidence/approvals/<target>.json`
- `task:verify <id>` fails a card, before any command runs (fail fast, like the file and size checks of the verify step), when a file the card changed has an approval and its bytes now differ
  (a deleted file counts as changed); it checks again after the commands, so a command that rewrites an approved file fails the card too. The owner sees the change and approves again, or the change is undone. `task:merge` checks
  the lane's files again against the approvals in the main folder
- line endings count: a checkout that converts them changes the hash, so approve files on the machine that keeps them

Honest limit: the engine cannot prove the words came from the owner — a record is as true as the main session that ran the command.

## When reviews stop

A third review round on the same work mostly burns tokens: either the spec is wrong or the work needs the owner's taste. So after
`REVIEW_STOP.fails` failed review rounds (`kit/tools-saf/lib/reviews.mjs`) a card is **held**, unless it already passed.

- the `task:review <id> fail` that holds the card records its round and prints the four options; after that `task:review <id>` with
  a result, `task:verify <id>` and `task:merge <id>` refuse the card (a lane card is stopped by `task:review` and `task:merge`,
  because its worktree cannot see the rounds); `task:review <id>` alone still lists the rounds
- the session summary shows `⚠ <id> held after <k> failed reviews` until the owner answers
- the owner answers with `task:approve <id> --stop <pick> --said "…"`: `more` (the designer checks the spec and the card, then one
  more round — the next failed round holds it again) · `accept` (verify and merge work without another round; the report's review
  cell ends with `owner accepted`) · `defer` or `cut` (verify and merge stay refused: the designer moves or removes the card; a lane's own verify cannot see the answer and is not refused, `task:merge` is)
- work judged by taste (art, scenes, game feel, UI look) sets `taste: true` on the card and lists the options of the `TASTE_LIMITS` range
  under `## Options` (Thai `## ตัวเลือก`); the plan check reports a taste card without them, and `task:start` reminds you to show the
  options side by side and record the owner's pick with `task:approve --files … --pick …`

## Card budget

A milestone file may set `budget: <n>`: the number of cards the owner agreed to when saying Go. A card added after Go sets
`added: <reason>`; the reasons are `ADDED_REASONS` in `tools/saf/lib/budget.mjs` (a review bounce, a fix, new scope, a self-fix,
a split, the review-backlog cleanup). In a milestone with a budget the plan check refuses more cards without `added` than the
budget, and a `self_fix` card must say `added: self-fix`.

- The owner is asked when the added cards reach the count they had at the owner's last answer plus `askStep(budget)`: the larger of
  `BUDGET_LIMITS.minStep` and `BUDGET_LIMITS.share` of the budget, rounded up (`budget.mjs`; the first ask counts from 0)
- While the ask is due, the session summary shows a `⚠ Budget` line and `task:start` refuses a card with `added`; planned cards
  still start. The answer is `task:approve <M> --budget <continue|cut|split> --said "…"`: any recorded answer
  (`continue`, `cut` or `split`) moves the count the next ask starts from; `cut` and `split` are also answers for the designer,
  who changes the plan
- `STATE.md`, `.saf/plan.md`, the session summary and `task:report` show `budget · planned · added (reason count)`; the report
  also lists the added cards and the owner's answers. A milestone without `budget` shows `no budget` and is not limited

## Slice gate

A gate of a milestone may set `slice: <k>` (a positive whole number, not above the cards of the milestone; no `run:`; one slice
gate per milestone). Its text says what the owner must have seen, used or played; `k` is how many cards may be done before that.

- When `k` cards of the milestone are done and no `slice` approval names the gate, `task:start` refuses every card of the
  milestone (exit 1, nothing written) and the session summary shows the same line with `⚠`. Side cards of other milestones are not
  counted; a milestone that is `done` is never refused
- The owner's look is recorded with `task:approve <M> --slice <gate id> --said "…"`; `task:verify <M>` then records the gate as
  passed (`by: "approval <n>"`), and as a manual check not yet done before that
- `task:report <M>` opens, right after its title, with "What the owner can see": the milestone's `## Owner can see` section
  (Thai `## เจ้าของเห็นอะไร`), the slice gate (`seen <date>` or `not seen yet`) and every owner approval of the milestone and its cards

## Time gates after a release

Some proof exists only after the release: clean days in a row, a scheduled job that really ran, a screenshot of live data, whether
the outcome moved. A gate of a milestone file may set these fields (all need `after: release`; the plan check names a wrong one):

- `after: release` — `task:verify <M>` does not run the gate: it records `pending: after release` and the gate never fails the run;
  `task:release` does not wait for it
- `days: <n>` (1 to `TIME_GATE.maxDays`) with `run:` — passes when the `run:` commands passed on `n` calendar days in a row after
  the release tag's date (`people.timeZone`; the tag's own day is not counted). Without `days`, a gate with `run:` or `expect:`
  needs one day
- `expect: { workflow: <file>, everyHours: <n> }` — `task:watch` asks `gh run list --workflow <file>` for the newest run; with none
  inside `n` hours plus `TIME_GATE.graceHours` the day fails with `no scheduled run since <time>` and the line
  `gh workflow run <file>` — SAF never starts a run. Without `gh`, or with an answer it cannot read, the day is not counted and the
  command exits 1 saying so
- `outcome: true` — passes when the owner's answer is recorded (`task:approve <M> --outcome moved|not-moved|unclear --said "…"`);
  `task:watch` prints the outcome signal line of the brief and that command. Any answer passes; `task:report` shows it
- `post-ship` — the id of the gate that holds the after-release items of the cards; it needs `after: release` and nothing else, and
  passes when every item has a passing result. A milestone whose cards have such an item needs this gate, and this gate needs at
  least one such item (either way the plan check names the milestone)

`npm run task:watch -- <M>` (main folder only; run it every day from CI or by hand) refuses a milestone that has no release-log
entry with an existing tag (`docs/plan/releases.md`), and refuses — naming the files, before any command — while the main folder has
uncommitted changes (the evidence folder, `STATE.md` and `.saf/plan.md`, which it writes itself, do not count), so unfinished work
cannot fail a day. It refuses a watch file, or a folder above it, that is a link, and writes the file through a temporary file of
its own that it removes when anything fails. Then it runs each days gate's commands once, runs the after-release items that
have not passed yet, and writes `docs/plan/evidence/<M>.watch.json`: one result per gate and day (a second run on the same day
replaces it; a failed or missing day restarts the count; days are recounted from the stored times when the time zone changes). With
several releases of a milestone, the first whose tag exists is the one counted. Exit 0 = ran and nothing failed · 1 = refused, a
day failed or a check could not be made · 2 = usage. The summary line and `STATE.md` show `after release: <k> of <n> time gates
passed` for a released milestone until all pass; `task:report <M>` has the section "After release".

## Effort view

`task:report <M>` has a section "Where the effort went": one row per card with evidence — how often it started (a restart keeps the
earlier starts, verify runs and merge runs), verify runs, review rounds (failed ones in brackets) and merge runs (every `task:merge` run that
reached the merge checks, passed or rolled back), a totals row and the three cards with the most runs and rounds.
The counts come from evidence only; token use is not shown because the engine cannot read it.

## Self-fix cards

With `workflow.selfFix: "on"` ([config-reference.md](config-reference.md#workflow)) a small, proven framework bug becomes a card
in an active milestone (the one its friction entry names when that one is active, otherwise the first active one) without waiting for the owner's Go. The card carries `self_fix: F-<nnn>` in its frontmatter, and the
engine reports the card as a plan problem (`task:state --check` fails, and `task:start` or `task:verify` refuse) unless all of
these hold:

- the entry `F-<nnn>` exists and is open, or carded to this card; its kind is `command-failed` or `doc-drift`
- the card is size M, its milestone is an active one, its `touch` lists a test file and a "Done when" command names that file
- the milestone holds at most `SELF_FIX_LIMITS.perMilestone` (`tools/saf/lib/friction.mjs`) self-fix cards

A card that has already passed keeps its history: its entry may be fixed by it (also while the card is reopened after a
failed review) and its milestone may be closed, without the card becoming a plan problem.

The steps: `task:friction draft` → write the card file → append its id to `cards:` of the milestone the card belongs to (an active one; only that line) →
`task:friction close <F-id> carded <card id>` → the normal loop, with the test written first and failing before the fix; the
spec review checks that the test exercises the friction's evidence. When the card passes `task:verify` in the main folder,
or `task:merge` merges a lane card, the engine appends `F-<nnn> → fixed · <date> · <card id>` to the main folder's log (not
committed — commit it alone right away: the next `task:merge` refuses a main folder with uncommitted changes). A failed verify, a verify inside a lane or a refused merge appends
nothing. Everything that does not qualify (another kind, size L, the cap reached, `selfFix` off) waits for the designer and
the owner's Go.

## Milestone close: report and retro

When the cards of a milestone are done, two commands look back. Each reads the plan files, writes one file and never commits (run
them in the main folder — inside a lane worktree they are refused):

- `npm run task:report -- <M>` writes `docs/plan/reports/<M>.md`; its "Flow" section holds the flow numbers measured from the
  evidence: cycle time, throughput, first-pass share, review fail share, rework and the age of cards still in progress. A card whose
  evidence has no usable `started.at` or `verified.at` is listed as "no times" and left out of the numbers. Targets and forecasts
  are not written ([the page that explains each number](ai-sdlc.md#flow-metrics)).
- `npm run task:retro -- <M>` writes `docs/plan/retros/<M>.md`: between two marker lines the friction entries of the milestone's
  cards, held cards with the owner's answers, failed review kinds counted, review-backlog rows added by and folded into its cards,
  the added cards against the budget and the flow table; below them the owner's three lines, Start · Stop · Continue. A re-run
  rewrites only what lies between the markers and keeps every other byte; a file with a marker missing, doubled or out of order
  is refused with the reason and left as it is.

The life cycle these commands close is mapped in [ai-sdlc.md](ai-sdlc.md).

## Hooks

- **SessionStart** prints the milestone, cards done, the card in progress with its criteria and `touch`, the next cards and
  the latest evidence — inside a lane, only that lane's card.
- **Stop** reminds the session when a started card has not passed yet (once per round; `SAF_STOP_HOOK=off` disables it).
- **PreToolUse** (matcher `Bash`) runs `saf hook pre-bash` before every Bash call: with no `MERGE_LOCK` it returns at once; while `task:merge` holds the lock it blocks the git sub-commands that write the main folder (see [Parallel lanes](#parallel-lanes)).
- `task:probe` proves the hook works: two fresh `claude -p` sessions without tools — with hooks it must know the card,
  with hooks disabled it must not.
