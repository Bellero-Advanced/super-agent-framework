# `saf.config.json` reference

Validated by `tools/saf/schema/saf.config.schema.json` (unknown keys are errors). `node tools/saf/bin/saf.mjs config --check`
validates; every engine command validates on load. Missing keys get the defaults below; `null` means "derive".

## project

| Key | Default | Notes |
|---|---|---|
| `name` · `pitch` · `domain` · `users` | detected / "" | shown at the top of CLAUDE.md |
| `type` | `web-app` | web-app · mobile · game · api · erp · data-ai · library-cli · other — selects rule templates |
| `stage` | `prototype` | idea · prototype · mvp · production |
| `rigor` | `standard` | light · standard · strict — derives review and merge checks (the card size caps are one table for every rigor) |

## people

| Key | Default | Notes |
|---|---|---|
| `ownerTitle` | `owner` | how documents and agents refer to you |
| `docLanguage` · `chatLanguage` | `en` | one of the keys of `TEXT` in `lib/text.mjs` (the same values as the enums in `tools/saf/schema/saf.config.schema.json`); generated docs and STATE use `docLanguage`; to add a language see [Add a document language](../CONTRIBUTING.md#add-a-document-language) |
| `uiLanguages` · `i18nRequired` | `["en"]` · false | adds the i18n rule and the UI rule text |
| `timeZone` | `UTC` | timestamps in STATE.md and reports |

## stack

| Key | Default | Notes |
|---|---|---|
| `packageManager` | `npm` | pnpm · npm · yarn · bun · none — decides how every command is written |
| `commands`: `typecheck` · `lint` · `test` · `e2e` · `build` | "" | the project checks; only commands whose scripts exist are used |
| `commands`: `testFiles` | "" | runs only some test files; `{files}` becomes the quoted file paths (`node --test {files}` · `vitest run {files}` · `pytest {files}`); empty = cards fall back to the full suite |
| `database` · `monorepo` · `submodules` · `summary` | none · false · false · "" | `database` ≠ none adds the database rule |

## models

See [model-presets.md](model-presets.md).

| Key | Default | Notes |
|---|---|---|
| `preset` | `balanced` | max · balanced · economy · custom — picks the planner and builder models |
| `planner` · `builder` | from the preset | full model ids; a non-empty value replaces the preset's model for every preset, and `custom` has no models of its own |
| `sessionDefault` | the builder model | the model the generated CLAUDE.md tells a session opened without `--model` to start with; nothing enforces it |
| `overrides` | {} | per role, `{ "<role>": { "model": …, "effort": … } }` — e.g. `{"qa-runner": {"effort": "low"}}`; not asked by the interview |
| `effort` | `fixed` | `fixed` · `by-size`. `fixed`: one effort per role and the agent files as they are. `by-size`: only the roles and card sizes in the effort table (`EFFORT_BY_SIZE` in `lib/config.mjs`, SAF's decision [D-016](DECISIONS.md): per role, the effort of size M and size L cards) get a lower effort, and setup writes one extra agent file `.claude/agents/<role>-<effort>.md` per role and lowered effort ([roles.md](roles.md#variant-agent-files)); `models.overrides` still wins for a single role. M cards at a lower effort may bounce more in review; `task:report` shows review rounds by size and effort. A person can override the mode, see [`saf.config.local.json`](#safconfiglocaljson); asked by the interview in group 4 |
| `pairing` | `off` | `on` or `off`. `on` makes setup write a stronger copy of each enabled code-lane builder role and of `spec-reviewer` (`.claude/agents/<role>-strong.md`: the planner model, the efforts of `PAIRING` in `lib/config.mjs`, [roles.md](roles.md#strong-agent-files)); a card with `risk: high` gets the strong builder and `spec-reviewer-strong` from `task:start`; after `PAIRING.escalateAfter` failed review round(s) the fix goes to the strong builder and the reviewer is a new agent (`task:review`, `task:start --restart`). `off`, or a missing setting, writes none, so an old config keeps its agents. When the planner model equals the builder model the strong agent differs only in effort. `task:report` shows review rounds by risk when the milestone has a `risk: high` card, whatever `pairing` is. Asked by the interview in group 4; a new setup writes `on` when the person does not say |

## roles

See [roles.md](roles.md).

| Key | Default | Notes |
|---|---|---|
| `enabled` | the core roles | optional library roles to add; the core roles are always on |
| `custom` | [] | your own roles, each with `name` and `description` |
| `reportLanguage` | `en` | one of the keys of `TEXT` in `lib/text.mjs`, like `docLanguage`; the language agents report in |
| `lanes` | {} | role name → `code` or `main`: moves a library role to the other lane, e.g. `{"art-producer": "code"}` runs its cards in a worktree beside other cards. `designer`, `spec-reviewer` and `release-operator` are fixed, a custom role sets `lane` in `custom`, any other name is refused; no effect with `workflow.worktrees` off or `workflow.lanes.code` 0 — [roles.md](roles.md#moving-a-role-to-the-other-lane) |

## skills

| Key | Default | Notes |
|---|---|---|
| `packs` | from the answers (`null` = derive) | any of ui-frontend · db-migrations · performance · i18n · mobile · game — see [skills.md](skills.md) |
| `external` | [] | skill packs from a folder of your own: a list of `{ "path", "sha256" }` (path from the project root or absolute; the hash `saf pack show` prints). `saf pack add <name> --yes` adds the entry for a pack SAF ships. Installed by setup and upgrade only while the content hash matches — [skills.md](skills.md#install-a-pack-the-skillsexternal-entry) |

## workflow

| Key | Default | Notes |
|---|---|---|
| `sizes` · `testCaps` | the size table | `{ "M": <lines>, "L": <lines> }` changed code lines · changed test lines. The default is `SIZE_CAPS` in `lib/config.mjs`, the same for every rigor; `task:verify` warns above a cap and fails above twice it. The retired shape `{ "S", "M" }` is ignored with a warning |
| `review` | from rigor | m-cards (every new M and L card; legacy S cards together at the milestone gate, as the generated CLAUDE.md asks — the engine does not enforce it) · every-card · every-card+security |
| `selfFix` | `off` | `on` lets the main session add a card with `self_fix: F-<nnn>` to an **active** milestone without the owner's Go when the friction entry is open (or carded to that card), of kind `command-failed` or `doc-drift`, and the card is size M, lists a test file in `touch` that a "Done when" command names, and the milestone holds at most `SELF_FIX_LIMITS.perMilestone` (`lib/friction.mjs`) self-fix cards; the engine reports any other `self_fix` card as a plan problem (a card that already passed keeps its history: its entry may be fixed by it, also while it is reopened after a failed review, and its milestone may be closed). With `off` every `self_fix` card is a plan problem and the generated `/saf` command has no Self-fix section — [card-lifecycle.md](card-lifecycle.md#self-fix-cards) |
| `worktrees` | true | parallel lanes; with worktrees off all cards run in the main folder |
| `lanes`: `code` · `main` | 3 · 1 | how many cards may run at once in the code lane (a number from 0 to `LANE_CEILING` in `lib/config.mjs`, now 32) or `"auto"` and in the main lane; every card in progress counts, of any milestone. With `"auto"` the cap is counted again each time SAF decides, from this machine: CPU cores, free memory and the free disk of the file system that holds `worktreeDir` (the smallest room of the three, at most `LANE_CEILING`; the figures are the `CAPACITY` table in `lib/capacity.mjs`); a number turns the reading off, and a config without the key keeps the number in `DEFAULTS`. `npm run task:doctor` shows what it reads and the room it gives, and only reads — it never deletes anything. `main` is fixed at 1 because that lane works in one folder and `task:verify` counts every file changed in the folder since a card's start commit as that card's, so two cards in one folder could not be told apart (`task:start` also refuses a second main-folder card: "one folder works one card at a time"). Each code lane is a worktree plus the `laneInstall` step and uses CPU, memory and disk while it builds and tests; `code: 0` runs every card in the main folder. A machine may set its own `code` in [`saf.config.local.json`](#safconfiglocaljson) |
| `sideLanes`: `enabled` · `max` | true · 1 | side cards (`side_cards:` of a planned milestone) may run beside the active milestones; `max` (1 to `LANE_CEILING`) in progress at once; side cards only use lane slots the active milestones leave free, so `max` never adds slots (a `watch: true` card is not counted); a machine may set its own `max` in [`saf.config.local.json`](#safconfiglocaljson) — [card-lifecycle.md](card-lifecycle.md#side-lanes) |
| `worktreeDir` · `branchPrefix` | `.claude/worktrees` · `card/` | |
| `solo` | [] | globs whose cards run alone in the code lane (e.g. migrations) |
| `laneInstall` | from the package manager | run in a new lane (`npm ci`, `pnpm install --frozen-lockfile`, …) |
| `laneEnv` | unset | `{ "from": <tracked file>, "to": <file name> }` — `task:start --worktree` copies `from` to `to` in a new lane before the install step; never copied back. Refused at load (and by `saf config --check`): `from` untracked, a link, over 256 KiB, outside the project or holding a secret (`check-secrets` must pass on it — dummy values only); `to` with a folder part or one of `.saf-lane.json`, `saf.config.json`, `saf.config.local.json`, `.git`, `.gitignore`, `.gitattributes`, `package.json`. Refused at `task:start --worktree`: `to` not ignored by git, or a link or hard link in the lane (an existing `to` with other content is kept) |
| `lanePorts`: `base` · `step` · `env` | 3000 · 10 · `["PORT"]` | `task:env` exports each variable named in `env` as `base+step×lane` (`PORT=base+step×lane` by default); with worktrees on, `env` not empty and `lanes.code` ≥ 1, loading the config fails when `base+step×lanes.code` is above 65535 |
| `laneDb` | "" | test database pattern, `{n}` = lane, `{name}` = project name |
| `pause`: `clean` | [] | globs (inside the repository, written with `/`) of build outputs that `task:pause` deletes; a path git tracks is refused and never deleted; `[]` deletes nothing |
| `privacy`: `skip` | [] | globs (inside the repository, written with `/`) of tracked files that `task:privacy` does not scan (a trailing `/` means everything below); an absolute path, a backslash or `..` is refused; `[]` skips no path — a binary file that is not an image is still not read, and a link, a file above `PRIVACY_LIMITS.maxBytes` and a file that cannot be read are named in a note |
| `privacy`: `allow` | [] | values `task:privacy` never reports: an exact value, or `/regex/` tested against each value found (only a `/regex/` entry is checked, it must compile); `[]` allows only the documentation values built into `PRIVACY_PATTERNS` (`privacy.mjs`) |
| `mergeChecks` | from rigor + check-secrets + docs:check | commands `task:merge` runs before committing |
| `mergeInstall` | from the package manager | `{ cmd, files }` — reinstall when these files change in a merge |
| `measure`: `enabled` | true | the measure lock: one measured command at a time across every worktree |
| `measure`: `waitMs` | 1200000 (20 min) | how long a command waits for the lock or a quiet machine before it gives up with exit 75 |
| `measure`: `maxLoadPerCore` | 0.5 | a command whose name has `idle: true` starts only when the machine load per core is at or under this |
| `measure`: `names` | `{ test: {idle:false}, e2e: {idle:false}, perf: {idle:true}, adhoc: {idle:true} }` | the command names the lock knows; `idle: true` also waits for a quiet machine |
| `perfBudgets` | "" | path shown to qa-runner |
| `alwaysAllowed` | [] | extra globs never counted as card changes |
| `lintRequires` | [] | extra card-lint rules: a list of `{ "touch", "command"?, "file"?, "level", "why" }` — at least one of `command` and `file`; `level` is `error` or `warn`. A card whose `touch` overlaps the `touch` glob must have a "Done when" command that contains `command` and a `touch` that covers `file`; otherwise `task:lint` reports `path-requires` with `why` at that level (an error also refuses `task:start`). E.g. `{ "touch": "web/**", "command": "npm run lint", "level": "error", "why": "web code is linted" }`. An entry with neither `command` nor `file` is refused by the config check — [card-lifecycle.md](card-lifecycle.md#card-lint) |
| `editGuard` | `warn` | what the edit hook (`saf hook pre-edit`) does for a file in the **main folder** when it is outside the main-folder card's `touch` (or inside its `dont_touch`): `off` allows the edit, `warn` prints one line on stderr and exits 0, `strict` refuses it (exit 2). A file in a lane worktree is judged against that lane's card and always refused when outside `touch`, whatever this says — [extensions.md](extensions.md#an-edit-outside-the-cards-touch-is-refused-when-it-happens-saf-hook-pre-edit) |
| `riskPaths` | [] | globs: card lint warns (`risk-missing`) about a card that is `live: true`, or whose `touch` overlaps one of them, until the card says `risk: high` ([card-lifecycle.md](card-lifecycle.md#card-lint)); empty turns the path rule off |
| `loop` | `off` | `on` makes the Stop hook block once per round when a card can start and a lane is free, naming the cards ("free lanes — dispatch <ids> before you report"), so the main session starts them before it reports; it names only cards `task:start` would not refuse and says nothing while a plan issue, an owner wait, a held review, a live card without an order, or a budget or slice ask applies; a session that is in a lane worktree is never blocked for this, and a Stop in the same round (`stop_hook_active`) is let through. `off` leaves the Stop hook as it was. The `/saf loop` route (there whatever `workflow.worktrees` is) and `task:next --parallel` work with either value — [card-lifecycle.md](card-lifecycle.md#watch-cards-and-the-loop) |
| `images` | unset | `dirs` holds project-relative image globs, `ledger` is the project-relative path of an append-only JSON Lines file, and `budget` caps its entries per milestone. Verification requires the current SHA-256 for each changed image still present. The session summary and milestone report show usage. Add the ledger path to `sharedAppend` for concurrent image cards. A lane merge checks the combined ledger against the current project's budget. See [the creative pack](packs.md#creative). |
| `sharedAppend` | ["CHANGELOG.md"] | append-only files cards may share: they do not count as a `touch` overlap for parallel cards, and `task:merge` keeps the lines of both sides when only they conflict (rule in [card-lifecycle.md](card-lifecycle.md#parallel-lanes)) |
| `keepDefault` | `["^not ok ", "✖ ", "FAIL "]` | regular expressions whose matching output lines every `task:verify` command keeps in the evidence, added to a card's own `keep:` (same limits as `keep:`, `KEEP_LIMITS` in `lib/run.mjs`); `[]` turns it off — [card-lifecycle.md](card-lifecycle.md#fix-rounds) |
| `cleanup` | "" | one command `task:verify` runs after `SIGINT`, `SIGTERM` or `SIGHUP` (once it stopped the commands it started) and again before the first command of the next verify of any card when the last one was interrupted, at most `FIX_ROUNDS.cleanupTimeoutMs` (`lib/run.mjs`) per run; the marker goes after a cleanup that worked or the second try (`FIX_ROUNDS.cleanupTries`). It gets no card, lane or port and may run in another lane's folder while other lanes work, so keep it safe for any lane, e.g. `docker network prune -f`, never `down -v` — [card-lifecycle.md](card-lifecycle.md#fix-rounds) |
| `infraErrors` | [] | regular expressions: a command that fails with any line of its output matching one (the whole output is read, not only the tail the evidence keeps) is "not measured" — `task:verify` exits 75, the evidence has `infra: <first matching pattern>`, the attempt count does not change — [card-lifecycle.md](card-lifecycle.md#fix-rounds) |
| `commandTimeoutMs` | 1800000 (30 min) | time limit for each command of card verify, merge checks and culprit runs |
| `testMode` | `milestone` | how often the full test suite runs: `every-card` · `targeted` · `milestone` — [card-lifecycle.md](card-lifecycle.md#test-mode); a person can override it, see [`saf.config.local.json`](#safconfiglocaljson) |

## `saf.config.local.json`

An optional file in the project root, **not tracked by git** (the installer adds it to `.gitignore`), for choices that belong
to one machine. It may hold four keys: `workflow.testMode`, `workflow.lanes.code`, `workflow.sideLanes.max` and `models.effort`:

```json
{ "workflow": { "testMode": "every-card", "lanes": { "code": 8 }, "sideLanes": { "max": 2 } } }
```

Any other key is an error that names the key — including `$schema` and `workflow.lanes.main`, so leave them out. The file is
checked with the same schema as `saf.config.json`, so a cap above `LANE_CEILING` (32, in `lib/config.mjs`) is an error. Each key
takes the first source that sets it: the test mode from environment variable `SAF_TEST_MODE` → this file → `saf.config.json` →
the default; each lane cap and `models.effort` from this file → `saf.config.json` → the default. A `by-size` set here lowers effort only when `saf.config.json` also says `by-size` (setup wrote the extra agent files then); otherwise the role's own agent is used. `fixed` here always turns it off. There is no environment variable for lane caps:
`task:next --parallel`, `task:start` and `task:merge` run in different shells and sessions, and every one of them must count
the same caps. The right cap is the machine's CPU, memory and disk; the ceiling is only a guard against typing mistakes.
When a cap from this file stops a card, the reason names `this machine: saf.config.local.json`: `task:next --parallel` and the code-cap check of `task:start` end with `(this machine: saf.config.local.json)`, and `task:start`'s side-cap refusal has it inside the text. The error "no free lane number" does not name the file.

With `lanes.code` 0 in this file, every card on this machine runs in the main folder. After the file is applied the port check
runs on the result: with worktrees on, `lanePorts.env` not empty and `lanes.code` ≥ 1, `lanePorts.base + lanePorts.step ×
lanes.code` must be at most 65535, or loading fails with an error that names the keys and the file the cap came from. The file
is git-ignored, so a lane worktree does not have it: if the repo's own `lanes.code` breaks the port check and only this file
lowers it, engine commands inside a lane fail until the repo's value or `lanePorts` is fixed. Only engine runs (`task:*`) read
the file; generated files never do and show the project's caps from `saf.config.json`.

## policies

| Key | Default |
|---|---|
| `push` | `owner-order` (or `allowed`) |
| `deploy`: `mode` · `target` · `exceptions` | `owner-order` · "" · "" (`mode` may also be `allowed` or `none`) |
| `protectedBranches` · `autoDeployBranches` | `["main"]` · [] |
| `noForcePush` | true |
| `secrets`: `envFiles` · `extraPatterns` | `[".env", ".env.local", ".env.*.local"]` · [] — `extraPatterns` are extra regular expressions that `check-secrets` treats as secrets |
| `forbiddenPaths` · `ownerOnlyPaths` | [] — copied into each card's `dont_touch` and CLAUDE.md |
| `externalServices` | [] |
| `noTimeEstimates` · `evidenceRequired` | true · true |
| `release`: `auto` · `packages` · `versionFiles` · `ciWorkflow` · `checks` | `off` · `["."]` · [] · `ci.yml` · [] (`auto` may also be `on`; `checks` are commands `--prepare` runs before it commits, see [releasing](releasing.md)) |

`release.auto` is off by default and is never a per-machine setting (it is not in the `saf.config.local.json` keys): `task:release <M>` shows every release guard and the next version without changing anything, and exits 1 with its G-switch guard failed unless `auto` is `on` at HEAD and on the release branch of the remote.

## tokenSaving

`enabled` · `silentInterim` · `batchReviewerNotes` · `reviewerDiff` · `fixFlakyFirst` (all true).

## firstMilestone

`goal`: text; non-empty → M1 is drafted as `planned`.
