# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

## 0.8.0 — 2026-12-20

### Added

- `docs-rules.json` accepts `mustNotContain`: `docs:check` fails naming the file and each listed text it contains, so a phrase that was removed cannot come back.
- `task:lint` warns `touch-docs` with the docs and test helpers that name a file a card changes (agent-loaded docs first), so the designer adds them to `touch` before the builder finds out at `task:verify`.
- `handoff.mjs` now names a release in flight first (version commit made, local tag not yet) and shows the next step, so a session that takes over does not start new work on top of it.
- A card now writes its release note in its own file `changelog.d/<card id>.md` instead of `CHANGELOG.md`. `task:release --prepare` folds every fragment (Breaking, Added, Changed, Fixed, then other names) with the lines already under `## Unreleased` into the new version section and deletes the files in the release commit. With no fragments, the release uses the existing `## Unreleased` content as before (D-045).
- The side-by-side bridge takes `--legacy-name <name>` for target projects whose legacy workflow uses another folder name; the name sets the required inputs, the protected paths and the labels, and `lwf` stays the default.
- The bridge refuses an unsafe `--legacy-name` (a path, a leading `-`, an empty or overlong value) before it reads the target.

### Changed

- `task:release --prepare` and its dry run now refuse unless every CI job of the commit the release starts from is finished and green, so a version number is no longer spent on a commit that CI has not cleared.

### Fixed

- Codex sessions now start with the SAF status block: the session text is handed to Codex as JSON context instead of plain text that Codex rejected.
- The LWF bridge integration tests now run on Windows from the real temporary directory instead of a short 8.3 name.
- The bridge still refuses a checkout reached through a link, a junction or a Windows short name.
- v0.7.0 was never tagged. Its changes ship in v0.7.1.

## 0.7.0 — 2026-12-19

### Added

- Set up Gemini alongside Claude Code and Codex with `--provider all`, or select `--provider gemini`. Resume existing cards with the shared handoff command.
- Use `$saf-plan` in Codex to plan a milestone. Generated roles and skill references now include trigger descriptions from their source files. Sync updates recognized older generated files and reports local overrides.
- Check a discovery decision before building. Record actual use and payment separately, and optionally compare acquisition costs including sales time against contribution per customer. Dependent builds wait for a verified build decision and approval of the current evidence.
- Inspect product decisions and outcomes in milestone reports. Run `node tools/saf/bin/factory.mjs M8` to identify recurring review findings and follow-up checks.
- The source repository includes a local migration tool for installing SAF beside active LWF work. See [the migration guide](docs/migrate.md) for supported projects and limitations.

### Fixed

- Codex now displays warnings from SAF guards on allowed commands and patch edits. A denied operation still stops immediately.
- UX review evidence must reference a UX review page. An art review page for the same card no longer qualifies.

## 0.6.1 — 2026-12-19

### Fixed

- Pause, resume and provider handoff recognize registered Windows worktrees when Git and Node use different path separators or short directory names (T-M7-31).
- The scheduled-run CI test now accepts either Git UTC timestamp spelling (`Z` or `+00:00`) for the exact release instant.
- v0.6.0 was never tagged. Its M7 changes ship in v0.6.1.

## 0.6.0 — 2026-12-19

### Added

- Seven optional [domain packs](docs/packs.md) add project checklists for mobile store releases, hardware quirks, owner-only switches, maintenance and disaster recovery, submodule deployments, database migrations, and scanner version and checksum policy.

- The [creative pack](docs/packs.md#creative) adds image briefs, a budgeted ledger and an art review workflow for Codex and Claude Code. The workflow uses native GPT image generation or a brief and file handoff to a GPT session with image generation, without an API key. The new `art-reviewer` role writes a five-axis review, and `task:page` renders it in English or Thai. Set `workflow.images` to verify image hashes and track the milestone budget, including when parallel lanes merge.

- Packs SAF ships (D-040, skill-packs rules 18-22): they live in `kit/tools-saf/packs/<name>/` (`PACKS_SHIPPED`, `PACKS_DIR` in `lib/packs.mjs`), so the engine copy carries them to `tools/saf/packs/`. `saf pack list` prints each with its description and whether this project has an entry for it; `saf pack add <name>` prints the `pack show` output and writes nothing, `--yes` copies the folder to `packs/<name>/` and adds the `skills.external` entry with its hash, and `--update` shows the difference (with `--yes`, replaces the folder and the hash). It refuses a folder that exists and differs, a link, an unknown name (the refusal lists the shipped names) and a config it cannot read, before anything is written; a second `--yes` changes nothing. The setup skill offers shipped packs in group 5 and installs one only after a yes.
- Gates that need time after a release (D-036, time-gates rules 1-7, field feedback E12 and E31): a gate of a milestone may set `after: release` (with `days`, `expect: { workflow, everyHours }` or `outcome: true`); `task:verify <M>` records it as `pending: after release` and never fails on it, and `task:release` does not wait for it. `task:watch <M>` (`npm run task:watch`, main folder only) runs the time gates' commands once a day, counts clean calendar days in `people.timeZone` after the release tag, asks `gh run list` whether a scheduled run happened (`TIME_GATE.graceHours`; it prints `gh workflow run <file>` and never starts one) and writes `docs/plan/evidence/<M>.watch.json` (it refuses, naming the files, while the main folder has uncommitted changes other than the evidence folder, `STATE.md` and `.saf/plan.md`, and it refuses a watch file or folder that is a link). A "Done when" item ending `— after release: <who>` is not run by `task:verify <id>` (recorded as `verified.afterRelease`) and runs in `task:watch` under the gate `post-ship`, which the plan check expects. `task:approve <M> --outcome moved|not-moved|unclear --said "…"` records the owner's answer for a gate with `outcome: true`. The session summary and `STATE.md` show `after release: <k> of <n> time gates passed`, and `task:report` has an "After release" section.
- The privacy lint (D-036, privacy-lint rules 1-7, GPS GD-82, GD-86, GD-87, GD-91, GD-93): `task:privacy [--json]` (`npm run task:privacy`) reads the tracked files (`git ls-files`) and prints `file:line kind <masked value>` — never the whole value (a finding in an image has no line) — for each personal value `PRIVACY_PATTERNS` finds: e-mail addresses (an image suffix such as `name@2x.png` and the SSH user `git` are not counted), phone numbers (international and Thai, Bangkok numbers too), Thai national ids with a valid check digit, payment card numbers that pass the Luhn check (also inside a longer run of digit groups) and public IPv4 addresses. Whole lines are read, whatever their length. Images (`.png`, `.jpg`, `.jpeg`, `.webp`) are read for metadata only (EXIF GPS tags, PNG text chunks); a broken image keeps the findings read before the break and adds one `could not read metadata` note. Skipped files are named, never silent: a file above `PRIVACY_LIMITS.maxBytes`, a link or folder, a file that cannot be read, a metadata block above `PRIVACY_LIMITS.maxChunk` and an image cut at `PRIVACY_LIMITS.maxChunks` each print a note with the file name; a binary file that is not an image is not read. Documentation values (`DOC_RANGES`) never count, `workflow.privacy.allow` entries (an exact value or `/regex/`; only a `/regex/` entry is checked, it must compile) are never reported, and `workflow.privacy.skip` globs (a trailing `/` means everything below) are not scanned; both are validated (no absolute path, backslash or `..`) and a bad one exits 2. Exit 0 no finding · 1 findings, a file that could not be read, or git could not list the files (count per kind on the last line) · 2 usage. The setup skill, `docs/releasing.md`, the `qa-runner` template and the plan README say when to run it.
- The live-action log and the AI decision log (D-036, audit-logs rules 1-9, field feedback E19, review backlog B-002): `task:log live <card> --order <O-id>[,…] --dry-run … --result … --rollback …` appends one `L-<nnn>` row to `docs/plan/live-log.md` (refused for a card that is not `live: true` and for an order the card does not name or that is not an active allow order), `task:log decision <card> --what … --why … [--undo …]` one `A-<nnn>` row to `docs/plan/decision-log.md`, `task:log` lists the last rows, and `task:log --check [<M>]` exits 1 naming each passed live card without a live row; both files are always allowed, `task:state --check` names a broken line, `task:report` lists the milestone's rows, and the release-operator and implementer agents say when to log. `task:verify` and `task:merge` now also refuse a card that changed or removed an earlier line of an append-only file (the friction log, the review backlog, the orders, the ideas and both logs), naming the file.
- Builder and reviewer pairing by risk (D-041, field feedback E9, G17 and G21, model-pairing rules 1-8): a card can say `risk: high` (`RISK_LEVELS`; another value is a plan issue); with `models.pairing: on` setup writes `<role>-strong` agents (the planner model, the efforts of `PAIRING`) for each code-lane builder role and `spec-reviewer-strong`, `task:start` of a high-risk card names them and records `started.agent` and `started.reviewer`, and after `PAIRING.escalateAfter` failed review rounds `task:review` and `task:start --restart` name the strong builder for the fix and ask for a new reviewer (the review stop rule is unchanged); `workflow.riskPaths` and `live: true` add the `risk-missing` lint warning; the implementer and qa-runner agents stop before a behaviour change the card does not ask for; `/saf` says the reviewer is always a new agent; `task:report` shows review rounds by risk when a card is high. Also: a pass round is refused on the commit of the last failed round of the same axis when no verify ran since (B-009), and an unreadable `package.json` no longer gives false `script-missing` errors (B-182). A new setup writes `models.pairing: on` and the interview asks it in group 4 (`on` recommended); a config without the key stays `off`.
- `saf pause` and `saf resume` (`npm run task:pause`, `npm run task:resume`, D-036, pause-resume rules 1-8): a project that stops for a while closes its work from one command — `task:pause [--dry-run]` writes `docs/plan/notes/resume.md` (active milestones with done and total, each card in progress with lane, branch, last verify and next step, open owner asks, the doctor's facts), removes the lane worktrees with `git worktree remove` (never `--force`; a worktree with uncommitted files, git-ignored files that resume does not put back, or off its card branch is kept and named, exit 1; one deleted by hand is pruned from git's list), keeps branches and evidence (which gets `paused`) and deletes only the build outputs named in `workflow.pause.clean` (a tracked path is refused); `task:resume` prints the note and reopens each paused lane from its branch; the session summary shows `Paused <date>` while a card is paused, and no milestone status is ever changed.
- The idea bank (D-036, idea-bank rules 1-8): `task:idea add --title … --problem … --who … --signal … [--source …]` appends one line `I-<nnn> · <date> · open · …` to `docs/plan/ideas.md` (append-only, always allowed, ids from an exclusive create under a lock, a missing criterion of `IDEA_FIELDS` refused by name, a title already in the file refused so a re-run adds nothing twice); `task:idea reject <I-id> --why …` closes it with a reason; `task:idea promote <I-id> <M> --said "<owner words>"` closes it with the owner's words and adds one line with the same words to the promoted-ideas section of that milestone's brief (the heading is `PROMOTED_HEADINGS`; refused without words, for a `done` milestone, for a brief that is not a file under `docs/plan/briefs/` or missing, and for a re-run of a half-finished promote with other words); `task:idea` alone lists open ideas, rejected ones with reasons and the counts. `add`, `reject` and `promote` are refused in a lane worktree; `task:state --check` names a broken line and a promoted idea its brief does not show; the session summary shows `Ideas: <n> open`. The `/saf` commands (en, th) route an idea to `task:idea add`, never to a card, and the designer never writes a card from an idea that is not promoted. `docs/card-lifecycle.md` has a section "Ideas"
- The self-driving loop (D-036, field feedback G4, G3 and G23, self-driving rules 1-6): `task:next --parallel` prints `free lanes: code <n> · main <n>` after the picks and lists the cards held only by a lane cap under `held by a cap:`, apart from the cards that wait for a dependency, the owner or an overlap; `--json` adds `free`, `capHeld` and `watch`. A card with `watch: true` (its `touch` only under `WATCH_PATHS`, a plan check) holds no lane: it counts toward no cap, `task:start` never opens a worktree for it, and it is listed under `watch:`. `workflow.loop` (`off` by default) lets the Stop hook block once per round, naming the cards, when cards can start and a lane is free — only cards `task:start` would not refuse, and never while a hard stop applies. The `/saf` templates (en, th) have a `loop` route, whatever `workflow.worktrees` is, that dispatches every free lane before any report unless a hard stop applies (a hard stop is reported at once; `LOOP_LIMITS.failStreak` in `lib/parallel.mjs`). A watch card is not counted toward `workflow.sideLanes.max` and shows `[watch · no lane]` in `task:next --parallel`
- Several milestones can be `status: active` at once (D-037, field feedback E24): the plan check no longer refuses a second one, `activeMilestones` reads them in milestone order (`M2` before `M10`), `task:next` walks all of them (one section per milestone when several are active), the picker is a round robin over them (every milestone gets a lane before any gets a second: a card ranks by the lanes its milestone already holds plus the startable cards before it, ties in milestone order; side cards last), and with several active `task:next --json` has a `milestones` list in place of the `milestone` key (`task:next --parallel --json` too; with one active milestone the keys are unchanged), `task:start` checks the touch overlap and the lane caps against every card in progress of any milestone, the refusal for a card of a planned milestone names the active milestones when none or several are active (with exactly one the words are unchanged), a self-fix draft goes to the milestone of the card its friction entry names, and the proposal after `task:merge` covers every active milestone. Two cards also never run together when the `touch` of one overlaps the `dont_touch` of the other, in both directions (`touch overlaps dont_touch of <id> at …`, field feedback G22). `task:next --parallel` labels a card in progress by the lane it really holds (backlog B-146, B-151)
- `workflow.lanes.code` accepts `"auto"` (D-037, D-038): the code-lane cap is then the smaller of `LANE_CEILING` and the lanes this machine has room for, counted each time from its CPU cores, free memory and free disk (`lib/capacity.mjs`, the `CAPACITY` table; the lanes already in progress are added back to memory and disk). `task:next`, `task:start` and the proposal after `task:merge` read the machine once; a card the machine room stops says `machine room: <resource> <value>`; an integer cap never reads the machine and behaves as before. Generated files show `auto — from this machine`, never the numbers of the machine that wrote them, and the setup explanations (en, th) cover the `auto` answer (backlog B-170 folded: the Thai `ux-reviewer` explanation says no more than the English one)
- With several active milestones (D-037) every view shows all of them: `STATE.md` has one block per active milestone under an `Active milestone <id> <title>` heading (en, th), `.saf/plan.md` one section each, and the session summary one group each in milestone order — after `MULTI_LIMITS.summaryFull` milestones each further one is a single line (id · done/total · in progress); `task:probe` asks for every active milestone with its done count and every card in progress, and its judge passes only an answer that names each milestone with its `<done>/<total>` and every card. With one active milestone all of these are byte-equal to before. Backlog folded: the mirror no longer marks a slice gate passed by approval as a manual check (B-083), the session summary says why a held line is missing when a reviews file cannot be read (B-090), and `docs/plan/retros/**` joins the always-allowed paths, so a retro file in the main folder, committed or not, does not count against a card in progress (B-188)
- `saf doctor` (`npm run task:doctor`, D-037, D-038): one read-only look before a heavy run — CPU cores and load per core, free and total memory, free disk of the repository and of the temp folder, the measure lock, the lane room with the figure of each resource (an integer `lanes.code` is named as the cap in use), stale worktrees (no card in progress names the folder) and leaked temp folders (`DOCTOR.tempPrefixes`, older than `DOCTOR.tempAgeMs`) each with the command that removes them, and `docker system df` with the advice to prune images and stopped containers and keep the build cache. It prints commands and never runs one (no delete, no prune, nothing written); a reading that cannot be taken is one `could not read <what>` line; exit 1 when free disk is below `DOCTOR.diskFloor` or `lanes.code` is `"auto"` and has no lane room; `--json` prints the same facts as one object. (backlog B-183 folded: the Commands block of CLAUDE.md and of both templates already says what no id lints, and the new `task:doctor` line sits in the same block)
- A project on a look-alike tool (same `task:*` script names) has one documented, checked path onto SAF (field feedback E14, E30, adopt-rules rules 7-13): `saf upgrade` in a folder without `tools/saf/` exits 1 with the three steps (`init`, `setup --answers … --dry-run --diff`, setup) and points at the new `docs/migrate.md` instead of only "run init first"; the setup dry run lists every `package.json` script named like a SAF script that does not run SAF's engine as `kept — runs another tool: <command>`; `setup --repoint-scripts` (also accepted by `--dry-run`) replaces exactly those scripts with SAF's commands and leaves every other script byte for byte (without the flag they stay and the last lines of setup name them and the flag); and with adopt on and a milestone file in `docs/plan/` (otherwise all of `docs/plan/` already moves), evidence in `docs/plan/evidence/` that is not in SAF's shape moves to `docs/archive/pre-saf/evidence/` and is listed, never converted (a linked evidence folder or file is never followed). `docs/migrate.md` also covers `task:state -- --check`, `task:lint` on the old plan and `done_before_cards`; the README, `docs/install.md` and the setup skill link it
- Project guards that `saf upgrade` never touches (D-036, field feedback E28 and E16, extension-points rules 1-9): `tools/saf-local/` (`EXTENSION_DIR`) belongs to the project — setup (re-runs and adopt), `saf upgrade` and `saf:refresh` never write, move, archive or delete anything in it, the manifest never lists it (an entry found there is dropped, the file stays), and `saf upgrade` says it left the folder as it is. `tools/saf-local/bash-rules.json` (schema `bash-rules.schema.json`) adds project rules to `saf hook pre-bash`: a list of `{ id, pattern, reason, where }` whose pattern is matched against each simple command, a match exits 2 with `<id>: <reason>`, a rule can only refuse and the merge-lock check still comes first; a file that is invalid, too large, a link out of the project or a pattern that is not a regular expression or runs longer than its time limit is skipped with one stderr line and the hook exits 0, and with no lock and no rules file it still exits before reading its input. The Bash split (`lib/bashguard.mjs`) understands `( … )` (a `cd` inside does not last), `cd -`, `cd ~`, `cd $VAR`, bare `cd`, `pushd`/`popd`, `bash -c`/`sh -c`, `eval`, `$( … )`, backticks, `then`/`do`/`!`/`exec`/`timeout`/`nohup`, a backslash at the end of a line, and skips comments and, for project rules, the bodies of heredocs with a plain delimiter (while a merge or release holds the lock every comment and heredoc line is read as a command, and only single-quoted text is not); the merge lock now also refuses `git add`, `rm`, `mv`, `restore` and `apply` in the main folder. `docs/extensions.md` lists the file format and the example rules of E16 (none active). Backlog folded: B-185, B-187
- An edit outside a card's `touch` is refused when it happens, and agent files keep their mandatory text (D-036, field feedback E17, E22 and E40, extension-points rules 10-15): setup and `saf upgrade` add a second `PreToolUse` hook (matcher `Edit|Write|MultiEdit|NotebookEdit`, once, other hooks unchanged) that runs `saf hook pre-edit` (`lib/editguard.mjs`). The lane is found from the edited file's real path (the settings hook runs from the main folder) and stays guarded until `task:merge` whatever the card's status says: an edit there outside the card's `touch` or inside its `dont_touch` exits 2 naming the card and the list, and so does an edit of the card's own file or anything under `docs/plan/evidence/` (the engine and the main session write those); for a file in the main folder `workflow.editGuard` is `warn` (default, one stderr line), `strict` (exit 2) or `off`. The path is resolved before it is judged (`..`, relative paths, links with a limit of 40, case on Windows and macOS), a lane session may not edit a file of the main folder or another lane (also when `worktreeDir` is outside the main folder) by its full path, and the hook exits 0 with one line whenever it cannot read its input, the plan, the label or the config. A `docs-rules.json`, or a file it names, that is a link out of the project is skipped with one `docs:check` issue. `docs:check` reads `tools/saf-local/docs-rules.json` (schema `docs-rules.schema.json`, a list of `{ file, mustContain }`) and fails naming the file and each missing text, and every agent file of `implementer`, `qa-runner` and `release-operator` (variants too) must keep the completion-contract sentence (`AGENT_REQUIRED_TEXT`). `HOOKS` in `generate.mjs` now holds a list of entries per event. `docs/extensions.md` and `docs/install.md` describe both
- Quick fix rounds, failing test names and runs the machine broke (D-036, field feedback G20 and G19, fix-rounds rules 1-7): `task:verify <id> --quick` runs the card's commands with each full-suite command replaced by the targeted run (`stack.commands.testFiles`) over the card's changed tests, its scenario tests and the tests that read a file in its `touch` (the `touch-tests` list of card lint, now the exported `touchTests`); it writes `quick: true` and a `round` record, never sets the card to done, never counts an attempt, refuses without `testFiles` and ends with the line that says `task:verify <id>` is the pass. `workflow.keepDefault` (`^not ok ` · `✖ ` · `FAIL `, `[]` = off) is added to every command's `keep:` patterns, so evidence names the failing tests. `workflow.cleanup` is one command that `task:verify` runs after `SIGINT`, `SIGTERM` or `SIGHUP` (it first stops only the commands it started, then runs the cleanup within `FIX_ROUNDS.cleanupTimeoutMs`, then exits 130 · 143 · 129) and before the first command of the next verify when a marker in the git common folder says the last one was interrupted; the marker goes after a cleanup that worked or after the second try (`FIX_ROUNDS.cleanupTries`), and the cleanup gets no card or lane, so it must be safe for any lane. `workflow.infraErrors` makes a failed command with any output line matching a pattern (the runner reads the whole output) "not measured": exit 75, `infra: <pattern>` in the evidence, the attempt count unchanged. The settings are explained in `choices --not-asked` (en, th) and `docs/config-reference.md`, the section "Fix rounds" is in `docs/card-lifecycle.md`, and the testing rule says to name compose projects by lane
- A lane reads the main folder's amended card and spec, and lane tests get a committed test env (D-036, field feedback G12 and E6, lane-sync rules 1-7): `task:sync-plan <id>` (main folder) copies the card file, the specs it names and its milestone file into the lane as one plan-only commit that `task:verify` does not count (refused when the lane or the main folder has uncommitted changes in them, while `task:merge` runs, or when the copied plan would be invalid in the lane; "already equal" and no commit when nothing differs; never through a symlink or outside the main folder); `task:review <id> fail` names it when those files differ; `workflow.laneEnv` `{ from, to }` makes `task:start --worktree` copy a tracked, secret-free file to an ignored one before the install step (refused when `from` is untracked or holds a secret, or `to` is not ignored)

### Fixed

- Review page parsing now checks axis order and requires the Images and Findings sections. It reports verdict mismatches alongside other problems and localizes the fallback filename (B-163).

- An unreadable pack record in `.saf/manifest.json` no longer lets another entry that only lists the same skill folder retire it (review backlog B-192): an entry or record owns a skill folder in a run only by writing it, keeping it under its valid record, or being another valid record that lists it; the unreadable records are carried after every entry was handled, and the rebuilt-record warning prints folder names as safe text
- `saf:refresh` re-renders this repository's own agents, rules, commands, skills and generated files from `kit/` even when the manifest counts them as edited (it names them under `re-rendered:` and `--check` fails naming a stale one); a slice gate no longer counts cards with `added: self-fix`; `docs/install.md` lists the hooks SAF adds, and the plan README says what the evidence of a deferred or targeted run holds
- `task:merge` judges a lane card that changes the engine (`tools/saf/`) with the engine it brings in: the paths the branch's engine always allows are skipped by the "changed after verification" check (only when every engine file the branch changed is one the lane verified, and never for `saf.config.json`, the engine or an owner-approved file), and the merged engine rebuilds the status files and checks the plan as child processes, so a card that adds an always-allowed path or relaxes a plan rule merges in one step (field feedback E15); a refusal for a broken plan now lists the first five problems
### Changed

- Exit gates, `task:culprit` and `task:release` work for one milestone while others stay active (D-037, multi-milestone rules 18-21): `task:verify <M>` is refused before any gate command while a main-folder card of any milestone is in progress or the merge lock is held (it names the card or the lock holder; a lane card does not stop it); `task:culprit` maps a failing commit to a card of any milestone and says `belongs to <M>` when it is not the one asked for; the release guard G-branch counts main-folder cards only and fails while the merge lock is held; `--prepare` and `--tag` hold the merge lock as `release <M>` for their whole run (`task:merge` then refuses with exit 3 naming it); and the dry run and the release log list `also released` cards of other milestones found in the commit subjects since the last release tag. With one active milestone the outputs are unchanged. The lock's retry count is a named constant (backlog B-184, with a test for the conflict exit)
- Adopting SAF into a project that already has a `CLAUDE.md` or a `docs/DECISIONS.md` no longer archives them (field feedback E29): `docs/DECISIONS.md` stays where it is and SAF's setup rows are appended under a "SAF setup decisions" heading with ids continuing after the highest one, and `CLAUDE.md` moves to `docs/project-rules.md` (`docs/project-rules.<n>.md` when that name exists), which the new `CLAUDE.md` imports with `@docs/project-rules.md`, so the project's own rules stay binding in every session; `docs/INDEX.md` and the decisions table point to the file, the dry run lists both as `keep` and `move`, and a re-run treats `docs/project-rules.md` as a living file. Adopt off changed too: it now keeps the project's own `CLAUDE.md` and `docs/DECISIONS.md` untouched (on every run, until SAF has a manifest entry for them) and does not write SAF's `CLAUDE.md`; before, a first run with adopt off archived and replaced the project's `CLAUDE.md` and an edited `docs/DECISIONS.md`. `docs:check` accepts a line that is only `@<path>.md` of a file in the project, so the import does not fail it
- The docs, templates and the designer agent explain several active milestones and the machine lane room (D-037, D-038): the plan README (en, th), `docs/card-lifecycle.md` (a new "Several active milestones" section, Parallel lanes, Side lanes), the `/saf` commands and the designer say that several milestones may be active, that the owner says Go per milestone, that two cards never run together when one's `touch` overlaps the other's `touch` or `dont_touch` (so the designer checks a milestone meant to run beside another), the round robin pick order, that a gate waits for the main folder, and when to use a second active milestone and when a side card; the config reference, card lifecycle, plan README and setup skill say what `lanes.code: "auto"` reads and that `npm run task:doctor` shows it, and setup recommends `auto`. This repository's own `saf.config.json` now uses `"auto"`. Backlog folded: the stray separator in the Thai README lanes line (B-043), a test that renders the plan README in all four lanes and measure combinations in en and th and checks the section numbers have no gap (B-148), the fail-fast file check in `card-lifecycle.md` (B-154), and a short `task:review … fail` in the `/saf` lane review paragraph (B-158)

## 0.5.1 — 2026-12-15

### Fixed

- The merge lock and its pre-bash hook now know a folder by any spelling of its path (macOS `/private` links, Windows short names), so a git write in the main folder is refused during a merge on every OS

## 0.5.0 — 2026-12-14

### Added

- `task:new <M> --title "<text>"` writes the next card file of a milestone from the card template: the id is one more than the highest card file and `cards:` id, taken with an exclusive create so two designer sessions never get the same id (field feedback G10); the card is written whole under a temporary name and linked into place, so no session reads a half-written one, and a card file that no milestone lists yet is not a plan error (`task:start` and `task:lint` refuse it with the `cards:` line to add). It prints the line to add to `cards:` and refuses an unknown or finished milestone, an active one without `--added`, a role that is not enabled, a size other than M or L and a bad title. The designer agent creates every new card with it
- `ux-reviewer`, an optional role that scores mocks and built screens on usability heuristics, WCAG 2.2 AA, design tokens, the five states and the option the owner picked, and `task:review <id> pass|fail --axis ux --page <file>`: a review round now has an axis (`spec` or `ux`) and may name its review page, whose verdict must equal the result; the UX loop is in `docs/card-lifecycle.md`
- `uxui-producer`, an optional role that makes two or three HTML mock options of a screen before it is built (one `index.html` per option and a `brief.md`, in `docs/design/mocks/<card>/`), and `task:mocks <card>`, which checks the set, warns about addresses that will not load, prints the owner's pick command and, with `--shots` and the project's own Playwright, writes one full-page PNG per option and width with the network blocked (without Playwright it says "HTML only")
- `task:page <file>` turns a review file (`docs/design/reviews/<card>.md`: verdict, scored axes, images, findings) into one page with no script and no network, the verdict first and the images side by side; a review kind is one entry of `REVIEW_PAGES`
- A card can name the output lines its evidence must keep: `keep:` in the card frontmatter lists regular expressions, and `task:verify` stores every matching line of each "Done when" command (not only the last lines) as `commands[i].kept`
- A milestone can start from a one-page problem brief (`docs/plan/briefs/<M>.md`: who it is for, the job story, one outcome signal, the four risks, out of scope; `brief:` in the milestone file, a template in every document language, a plan check for the file and its headings, a `brief-missing` lint warning, and the outcome-signal line in `task:report`); a card may be `kind: discovery` (touches only `docs/**`, names its `output:` files, `task:verify` fails while one is missing or empty, and `task:report` lists every discovery card with the first line of its `## Outcome`, for example "do not build"); and a `risk-trigger` lint warning for a milestone risk with no "Trigger:" — the designer template and the milestone templates ask for one
- `task:lint` says when a card is not ready, as lint rules and not a meeting: `ready-pick` (a card behind a taste card the owner has not picked for) and `ready-question` (an unchecked item under `## Owner questions`) are errors, and `task:next` and `task:next --parallel` leave such a card out with `waits for the owner: <rule>`; `ready-scenarios` (a spec with scenarios, a card without `scenarios:`), `dev-server` (a UI or taste card without `dev_server: required|allowed|none`; the implementer and qa-runner templates say a server that will not start is a blocker, not a reason to skip screenshots) and `path-requires` (new setting `workflow.lintRequires`: a list of `{ touch, command?, file?, level, why }` a project can demand of cards) are warnings or the entry's own level; the ready list is in the plan README. Lint fixes: the script check stops at a `cd`, `pnpm start` and `yarn build` count as scripts, an unreadable `package.json` is reported (`package-unreadable`), `touch-tests` no longer lists shared test helpers or tests that only mention `package.json` or `CLAUDE.md`, and `backlog-open` matches a row id as a whole word
- `task:report <M>` has a "Flow" section with numbers measured from the evidence only — cycle time per done card, throughput, first-pass share, review fail share, rework and the age of cards still in progress; a card whose evidence has no usable time is listed as "no times" and left out. `task:retro <M>` writes `docs/plan/retros/<M>.md`: the milestone's friction, held cards and the owner's answers, failed review kinds, backlog rows, added cards against the budget and the flow table between two marker lines, and the owner's Start · Stop · Continue lines below them, which a re-run keeps byte for byte. `docs/ai-sdlc.md` maps each phase of the life cycle to its SAF artifact and gate, with sources and what SAF leaves out on purpose

### Changed

- Agent rules from field feedback: implementer, qa-runner and release-operator stop the shells they started, never poll `pgrep -f`, and report only after their command has finished; implementer and qa-runner never use `git stash` (use a copy or a temporary worktree); the tests rule has "Lanes run at the same time"; `/saf` waits for the agent's report before saying passed
- Cards that share only an append-only file such as `CHANGELOG.md` can now run in parallel, and `task:merge` keeps the lines of both sides when only those files conflict: new setting `workflow.sharedAppend` (default `["CHANGELOG.md"]`)

### Fixed

- The effort table of `task:report` ranks L cards after M cards (it ranked them first) and marks a card whose review file cannot be read with a question mark instead of counting it as not reviewed
- A commit in the main folder while `task:merge` ran its checks no longer swallows the merge (field feedback E3): `task:merge` holds a `MERGE_LOCK` in the git folder until every way out, a second `task:merge`, `task:start`, `task:abandon` and `task:release --prepare|--tag` refuse while it is held, a lock whose process is gone is taken over, and a `PreToolUse` hook on Bash (added to `.claude/settings.json` by setup and upgrade) stops `git commit`, `merge`, `rebase`, `stash`, `reset`, `checkout`, `switch`, `cherry-pick`, `revert`, `pull` and `am` in the main folder while the lock is held
- The release workflow's wait for a just-published package now asks with a growing delay for a bounded total time, long enough for the registry (it was 12 fixed tries, which failed the 0.3.1 release while npm was still catching up); `release-check workflow` refuses a wait that does not fit the job's time limit (friction F-026)
- A release check that prints `saf-check-timeout` itself, or exits 0 just as its time limit ends, is no longer reported as a timeout; Ctrl-C now also stops the check's whole process group (on Linux and macOS), and a stop signal sent to the check supervisor is reported by `task:release --prepare` as `stopped` (review findings B-113, B-114)
- A long `task:verify` no longer fails on plan files another session edits while it runs, or that a designer amended in commits that are not the card's: they are printed as `not counted:` and recorded in `verified.ignored` (field feedback G1, friction F-020)
- A file that another card in progress in the same folder lists in its `touch` is no longer counted against the card that verifies first, whichever card started first; a file in both cards' `touch` fails as a real overlap (field feedback G1b)
- A file outside `touch` that already counts before the commands run now fails the card before any command runs (field feedback G16)
- The M4 review findings are closed: odd evidence files (`verified` without commands or files, `started` that is not an object or has no date, a bare number or text instead of an object, a time that is not a date, a null gate entry) never stop STATE.md, the session summary or the report, and a card a failed review reopened says "review round n failed — verify again"; a skill pack never replaces a skill you wrote by hand, is refused when its folder is the project's `.claude` or inside it, never writes through a symbolic link at a destination, and a pack named like an earlier pack's skill gets its own warning; an installed pack's files stay when its entry is respelled, its record is not a list or the manifest's `packs` is broken, and an entry refused as a twin keeps nothing the installed one dropped; a first run with a plan and `--no-adopt` leaves the plan's milestone and card files alone, says so once, and a plan file that cannot be read stops setup with its name and the reason before anything is written; the setup skill puts the pack path in single quotes, lists the group 6 questions in full and keeps existing pack entries on a re-run, and the setup docs say what setup does with an existing plan and a hand-written skill

## 0.4.0 — 2026-12-09

### Added

- Skill packs from your own folder: `skills.external` entries (`path` + `sha256`) are installed by setup and `upgrade` into `.claude/skills/<skill>/` only while the pack is valid and its content hash matches; changed, missing or invalid packs leave installed files untouched and warn
- `/saf-setup` asks "Skill packs from a folder?", shows each pack with `pack show` and adds its entry only after an explicit yes, with no recommended answer
- Reinstall into a project that already has a plan: when `docs/plan/` holds at least one milestone and there is no manifest, adopt leaves `docs/plan/` and its evidence where they are (edited milestone and card files under `docs/plan/` are kept), says so in the dry run, and still archives the agent folders

### Fixed

- A card evidence file without `started` or `verified` no longer crashes `saf init --adopt` or STATE.md; a `verified` that is not an object, or whose `at` is not text, is reported as a plan problem naming the file

## 0.3.1 — 2026-12-08

### Fixed

- `task:release` release checks: a check that runs out of time now stops its whole process tree (a new supervisor, `checkrun.mjs`), not only its shell, so no release check keeps running or holds a folder busy on Windows; the stderr of a timed-out check is printed, and the check runs with the same environment the secret masking uses

## 0.3.0 — 2026-12-08

### Added

- `task:order`: the owner's standing orders go to the append-only `docs/plan/orders.md` (`add --allow|--forbid --action --except --said`, `revoke`), read literally with a `forbid` winning; a card that acts on a live system sets `live: true` and names active `allow` orders in `orders:`, and the plan check, `task:start` and `task:verify` refuse it when it names no order or an order is missing, revoked or a `forbid`; `task:lint` warns (`live-order`) about a `release-operator` card that is not live; the session summary shows the active orders
- `task:lint [<id>…]` checks cards before they start (`LINT_RULES`: a `touch` that `dont_touch` covers, a missing script or file, `node --test` with a file not written yet, a `|` outside quotes, a missing spec or scenario; warnings for tests that read a changed file, open review-backlog rows and approved files); `task:start` runs it first and refuses a card with an error, and a "Done when" item may silence one finding with `— lint ok: <rule>: <reason>`
- `task:backlog`: low-severity review findings go to the append-only `docs/plan/review-backlog.md` (`add --card --file [--lintable]`, `close`), `task:start` shows the open rows whose file the card may touch, the session summary shows how many rows are open and the command that lists them, and `task:report` lists what is left (one cleanup card at milestone end)
- a card that reaches the review-stop limit of failed rounds (`REVIEW_STOP`) is held: `task:review` records no further round, `task:verify` and `task:merge` refuse it, the session summary names it, and the owner's answer (`task:approve <id> --stop more|accept|defer|cut`) lifts or settles the hold; a card judged by taste sets `taste: true` and lists options (the range is `TASTE_LIMITS`) under `## Options`, and `task:start` prints a reminder to show them side by side
- `task:report` has a section "Where the effort went": per card the starts, verify runs, review rounds and merge runs (counters that survive `task:start --restart`; every `task:merge` run that reaches the merge checks is counted, passed or rolled back), a totals row and the costliest cards (at most three); token use is not shown
- a gate may set `slice: <k>`: at `k` done cards `task:start` refuses the milestone's cards until the owner's look is recorded with `task:approve <M> --slice <gate id>`, and `task:report` opens with "What the owner can see" (the milestone's `## Owner can see` section, the slice gate and the owner's approvals)
- a milestone may set `budget` (the cards the owner agreed to), a card added after Go sets `added: <reason>`, and once the added cards reach the step in `BUDGET_LIMITS` `task:start` refuses another added card until the owner's answer is recorded with `task:approve <M> --budget`; STATE.md, the session summary and `task:report` show the numbers
- `task:approve` records the owner's words and pick with the sha256 of each approved file (`docs/plan/evidence/approvals/`), and `task:verify` fails a card that changed a file the owner approved until the owner approves again
- `saf companions` shows whether impeccable and graphify are installed and how to add them (SAF never installs or runs them), and the companion guide `docs/companions.md`; the designer and implementer agents use them when present
- `policies.release.checks`: commands `task:release --prepare` runs on the bumped files before it commits

### Fixed

- A release commit is no longer made when the release checks fail: `--prepare` puts every file back and pushes nothing (F-019)

## 0.2.0 — 2026-11-25

### Breaking

- **Card sizes are now M and L; size S is retired.** M is one self-contained subsystem (warning above 800 changed code
  lines and 600 changed test lines), L is one whole feature (1600 and 1200). `task:verify` warns above a cap and **fails above
  twice the cap** — split the card. The caps are one table for every `project.rigor`; light and strict no longer have their own.
  What to do in an existing project: a card of a **planned** milestone with size `S` (or no size) is now a plan problem —
  change it to `M` or `L`; a card that already started, or sits in an active, paused or done milestone, still works and is
  counted as M. An old `workflow.sizes` / `workflow.testCaps` of the shape `{ "S", "M" }` is **ignored with a warning** — write
  `{ "M": …, "L": … }` or remove it. An L card needs a `## Steps` section with numbered steps
- **The full test suite runs at the milestone exit gate by default** (`workflow.testMode: milestone`). Before, `task:verify`
  ran every command at every card and `task:merge` ran the merge checks again. Now a card with a `commands.testFiles` command
  runs its own tests and the evidence says "full suite deferred to gate", `task:merge` skips the full-suite merge checks, and
  the exit gate runs the full suite. To keep the old behaviour set `workflow.testMode` to `every-card` (the
  environment variable `SAF_TEST_MODE` does the same for one shell or run, and an untracked `saf.config.local.json` for one
  machine)

### Added

- **Test mode** — `workflow.testMode` (`every-card` · `targeted` · `milestone`), set per project in `saf.config.json` or per
  machine with `SAF_TEST_MODE` or the untracked `saf.config.local.json`; the exit gate runs every full-suite command no declared
  gate runs (gate id `full-suite`), and `STATE.md`, the plan mirror and the milestone report show it
- **`task:culprit <M>`** — when the full suite fails at the exit gate, finds the card and commit that broke it by testing the
  milestone's history in a temporary worktree (the main folder is never touched; an interrupted run cleans up, runs are
  streamed, and a bad plan or card id is refused)
- **Setup choices** — `saf choices --group <1-8|flow>` explains each option of the setup interview (what it is · good for ·
  cost · pick it when), and `saf choices --not-asked` lists every setting the interview does not ask and where to change it,
  in English and Thai; `/saf-setup` shows these four lines for every option and lists the settings it did not ask before it
  generates anything
- **Guided setup re-run** — `saf setup --dry-run` lists what a run would do and writes nothing, `--dry-run --diff` shows each
  change as a diff, `--keep <path>` keeps an edited file; `/saf-setup` on a project that already has SAF shows the dry run and
  asks per edited file: take the new version, keep mine, or show the diff
- **HTML evidence report** — `task:report <M> --html` writes one self-contained page of the milestone's evidence; every
  printed field is escaped and the page carries a strict content security policy
- **Document languages** — adding a language is one text-table entry and a template folder; a language with a missing
  template falls back to English with a warning
- **Card size check** — `task:verify` reports the card's changed code and test lines against the cap of its size
- **Friction log** — `task:friction add|close` records where the workflow got in the way in `docs/plan/friction.md`, a
  session starts with a line giving the open count while an entry is open or carded, `task:report` lists open friction with a brief for the designer, and
  `task:friction draft` prints card drafts for recurring friction
- **`task:review <id> pass|fail`** — the main session records each spec review round; a failed review reopens the card for
  `task:verify`, and the milestone report shows the rounds
- **`task:diff <id>`** writes the reviewer's diff with exactly the files `task:verify` counts (an L card's diff is split by
  step), and **`task:prerun <id>`** shows which of a card's "Done when" commands already pass before work starts
- **Effort by size** — `models.effort: by-size` (default `fixed`, asked in the setup interview) gives a role a second agent
  file at a lower effort for M cards, checked by `docs:check`; `task:start` names the agent and effort of each card, the
  evidence keeps them, and the report compares review rounds by size and effort
- **Self-fix cards** — with `workflow.selfFix: on` (default `off`) the main session may add an M card for a proven
  framework problem from the friction log to the active milestone without waiting for the owner's Go, inside a cap the engine
  enforces
- **`task:release <M>`** — shows every release guard and the next version without changing anything and stops unless
  `policies.release.auto` is `on` (default `off`); `--prepare` commits and pushes the version bump with the CHANGELOG and a release
  log line, and `--tag` pushes the version tag only after every CI job is green on that commit
- **L cards in steps** — an L card lists numbered steps and the plan check demands them; the agents build it one commit per step and
  resume at the first step with no commit
- **`roles.lanes`** moves a role to the other lane, so image or copy cards can run in a worktree beside other cards
- **Lane caps up to 32** (was 9), and each machine can set its own `workflow.lanes.code` and `workflow.sideLanes.max` in
  `saf.config.local.json`; the setup explanations say what a lane costs
- **`saf pack show <path>`** — a documented skill-pack format (a folder with `saf-pack.json` and `skills/<name>/SKILL.md`) and a
  read-only command that lists everything a pack would install, the tools its skills ask for, the files it refuses and the
  content hash before anyone trusts it; nothing from a pack is run, fetched or written (`docs/skills.md`)

### Changed

- **`saf upgrade` adds the engine's missing scripts to `package.json`** (for example `task:culprit`); scripts you already
  have are never changed, the file is never created, and nothing is added when `stack.packageManager` is `none`
- **A setup re-run keeps your edited decision log, index, milestone and card files** and leaves `package.json` alone unless a
  script is missing; setup keeps identical files byte for byte, stops on a broken manifest, keeps a `scripts` value it cannot
  read, refuses a `--keep` it cannot read, and a minified `package.json` stays minified
- **Setup and upgrade messages say what happened** — the archive path in every settings warning and dry-run line,
  "not a JSON object" for a valid file that is not an object, and `upgrade` stops cleanly on a broken `saf.config.json` before
  it writes anything; `saf choices` and `config --check` refuse arguments they do not know
- **The `implementer` and `spec-reviewer` agents carry the standing checks** (failing-first tests, evidence size,
  sentence-to-code lists, Windows-safe tests, a checklist per review type), and the designer runs a card's new "Done when"
  commands against the current code before handing it over
- **Every view gives the same word for an exit gate** (`STATE.md`, the plan mirror, the report and the HTML page), and
  broken evidence no longer crashes them
- **Setup explanations and the user docs were corrected** to describe what the code does, for example for the UI rule with
  i18n, model ids with a preset, the security review at strict rigor and paths with spaces
- **`task:merge` accepts a lane card that adds a path to `workflow.alwaysAllowed`**, and `spec:matrix --check` counts a
  started card only in the folder where it is built, so two parallel lane cards with scenarios no longer block each other
- **The `release-operator` agent and `CLAUDE.md` follow the push and deploy policies** — no owner order is asked for when
  deploy or push is allowed

### Fixed

- A lane worktree is recognised on Windows too (short 8.3 names and backslash paths)
- Setup archives an unreadable `.claude/settings.local.json` (and `settings.json`) instead of overwriting it, and never
  replaces a local `env` value or spreads a string `env` into index keys: an `env` block it cannot merge is archived and a
  colliding key keeps the local value
- Setup reads the plan without copying it to a temporary folder, and an edited task template gets format updates

## 0.1.0 — 2026-11-23

First public release. MIT license.

### Workflow

- **Cards and milestones** in `docs/plan/` — every card lists the files it may touch, the commands that prove it works and
  the acceptance scenarios it covers; one milestone is active at a time and closes through exit gates
- **`task:verify`** is the only way a card becomes done: it runs the card's commands, checks every changed file is inside
  `touch`, checks scenario tests exist, and writes evidence to `docs/plan/evidence/`
- **Generated status** — `STATE.md`, a plan mirror, a SessionStart hook that tells every new session the current card, a
  Stop hook that reminds a session with an unfinished card, and `task:probe` to prove the hook works
- **Parallel lanes** in git worktrees (`task:start --worktree`, `task:next --parallel`, `task:merge` with merge checks and
  full rollback) and **side lanes**: cards of a planned milestone listed in `side_cards` run beside the active milestone,
  same standards, only in free capacity, `workflow.sideLanes.max` at a time
- **Guards** — `docs:check`, `check-secrets` (values never printed), `spec:matrix`, a measure lock for heavy runs

### Setup and commands

- `npx create-saf` / `npm create saf` / `saf init` copy the zero-dependency engine to `tools/saf/`; `/saf-setup` interviews
  you (grouped questions with recommended defaults, English or Thai) and generates CLAUDE.md, docs, the plan, roles, rules,
  skills, commands and hooks; `--answers` sets up without the interview; existing projects are adopted (old files archived,
  never deleted)
- Commands: `/saf` (one entry point — routes a plain request to the card loop, planning, debugging, tests, security or a
  question, and answers "help") · `/saf-plan` · `/saf-setup`
- Roles with fixed models and effort (presets Max · Balanced · Economy · Custom): designer · spec-reviewer (read only) ·
  implementer · qa-runner, plus art-producer · db-guardian · release-operator · security-auditor · data-engineer ·
  content-writer and custom roles
- Skills: core `debug-protocol` · `tdd` · `code-review` · `security-review` · `writing-for-agents` · `handoff` ·
  `evidence-before-done` · `test-runner`; optional packs `ui-frontend` · `db-migrations` · `performance` · `i18n` ·
  `mobile` · `game`
- `saf upgrade` replaces the engine, refreshes commands and skills SAF ships (edited files are kept) and removes ones it no
  longer ships

### Platforms

- Linux, macOS and Windows on Node 20 and 22 (cmd.exe on Windows, CRLF-tolerant state files)
- Example project `examples/todo-api` taken through two milestones with real evidence
