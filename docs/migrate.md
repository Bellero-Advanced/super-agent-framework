# Adding SAF to a project with another workflow

Use the side-by-side bridge when a trusted local project has active LWF work. The full adoption procedure below is for
projects ready to switch their workflow. For a project without an existing workflow tool, see [installation](install.md).

## Keep LWF active and add SAF

Run this from a trusted local SAF source checkout, with Node 20 or later and Git installed.

```bash
node scripts/lwf-bridge.mjs --dir ../example-project --dry-run
node scripts/lwf-bridge.mjs --dir ../example-project --apply
```

Preview is the default. Preview and apply both check the destinations before any write. The target must be the LWF main Git
checkout and have `tools/workflow/`, `docs/plan/STATE.md`, `docs/plan/evidence/`, `.lwf/plan.md` and
`.agents/skills/lwf/scripts/handoff.mjs`. Give the target by its real path: a path through a link, a junction or a
Windows short name is refused. Give the path with the exact letter case, because on Windows a different letter case (such
as a lower-case drive letter) is refused too. Review the preview and back up any working and staged policy changes before
applying. Coordinate with anyone editing those policy files in the main checkout while you apply.
You can apply with dirty application files and active LWF worktrees. The installer runs no project scripts and makes no Git
changes. Repeating the same install produces no changes. Conflicts, linked paths, and pending tracked deletions of
installer-managed files are refused before writing.

If the legacy workflow of the target project uses another folder name, give that name with `--legacy-name`:

```bash
node scripts/lwf-bridge.mjs --dir ../example-project --legacy-name acme --dry-run
node scripts/lwf-bridge.mjs --dir ../example-project --legacy-name acme --apply
```

The name replaces `lwf` in the inputs the bridge requires (`.acme/plan.md` and `.agents/skills/acme/scripts/handoff.mjs`),
in the paths SAF protects (`.acme/**` and `.agents/skills/acme/**`) and, in upper case, in the marker `SAF alongside ACME`
and in the guidance, handoff and diagnostic texts. Without the option the name is `lwf`. The name starts with a letter or
a digit and then holds only letters, digits, `-` and `_`, at most 64 characters; anything else is refused before the target
is read. The options may come in any order, and each may appear once. Match the name's case to both legacy directories.
The bridge reports the spelling on disk if either entry differs only in case. Give the same name on every rerun.
A different name with missing inputs produces a missing-input error. When both sets of inputs exist, the installed
handoff conflicts with the new paths. The bridge refuses either case before writing.

| Work | LWF | SAF |
|---|---|---|
| Engine and commands | `tools/workflow/` and existing package scripts | `node tools/saf/bin/saf.mjs` |
| Plan and evidence | `docs/plan/` and `.lwf/plan.md` | `docs/saf-plan/` and `.saf/plan.md` |
| Specs and other documents | Existing project paths | `docs/saf-specs/`, `docs/saf-design/`, `docs/saf-discovery/`, `docs/SAF-DECISIONS.md` and `docs/SAF-INDEX.md` |
| Lanes | Existing worktrees and branches | `.saf/worktrees/` and `saf-card/` branches |

The bridge copies the current local kit and redirects its built-in paths to the SAF destinations above. SAF keeps its lane
label in `.saf/lane.json` and review diffs under `.saf/memory/review/`. The installed merge command requires a passing spec
review of the current lane head and verification. Both workflows share the application Git checkout, so coordinate use of
main before merging. SAF starts with an empty plan, built-in config and secret checks for merge, and no automatic dependency
installation. Add the application's applicable checks to your native cards.

Existing project policies, hooks, LWF evidence and package scripts stay in place. The bridge adds a marked block to
`AGENTS.md`, `CLAUDE.md` and `GEMINI.md`, plus a Claude command and Codex skill. Review the additions and stage the
installation explicitly before creating a SAF lane. If the project ignores JSON globally, inspect `.saf/lwf-bridge.json`
and use `git add -f --` for individual ignored bridge files you intend to track. The SAF plan includes scoped exceptions for
evidence and brief JSON files. The native discovery directory also allows JSON output to be tracked.

### Switch providers or check status

From the trusted project, run the same entry point when opening Claude Code, Codex or Gemini.

```bash
node tools/saf/bin/handoff.mjs
node tools/saf/bin/lwf-status.mjs
node tools/saf/bin/saf.mjs config --check
node tools/saf/bin/saf.mjs task state --check
node tools/saf/bin/saf.mjs task lint
```

Handoff executes the project's LWF handoff script first with the permissions of your local account. Review that script
and its commands before running it in a checkout you did not prepare. Its output and exit status are retained and SAF
lanes appear separately. Resume using the owning engine, check `git status`, `git diff` and `git diff --cached` in the
reported worktree, and honor existing approvals and review holds. Check both plans and worktree occupancy before dispatch.

The LWF evidence summary reads JSON directly and labels the source, compatible fields, unsupported records and unavailable
inputs. It establishes facts about the record shape only. LWF remains authoritative for its evidence, and SAF counts
only native cards in its checks and reports. The three native check commands read the SAF config and plan without writing
them or running the cards' commands.

### Run a new native card

Use the instructions in the installed `docs/saf-plan/README.md`. Have the designer pick unused milestone and card
numbers across both plans, use the installed spec and card templates, and check scopes and lanes across both engines.
Get the owner's Go for the milestone, rebuild the native state with `task state`, and commit the plan. For a fictional
SAF card `T-M101-01`, use these commands from the project root and its native lane.

```bash
node tools/saf/bin/saf.mjs task start T-M101-01 --worktree
cd .saf/worktrees/T-M101-01
# Implement and commit the card's change in this lane.
node tools/saf/bin/saf.mjs task verify T-M101-01
# Commit the lane evidence and return to the main checkout.
cd ../../..
node tools/saf/bin/saf.mjs task diff T-M101-01
```

Give the diff, card and specs to a fresh read-only reviewer. Record and commit the review actually received. Once all gates
pass and the main checkout is ready, run the merge and write the native report.

```bash
node tools/saf/bin/saf.mjs task review T-M101-01 pass
node tools/saf/bin/saf.mjs task merge T-M101-01
node tools/saf/bin/saf.mjs task report M101
```

Reports go under `docs/saf-plan/reports/`. The two workflows have separate schedulers, so compare affected paths and
shared resources, such as dev server ports, yourself. Legacy card conversion, ordinary setup or provider sync over the bridge,
and release or deployment are outside the side-by-side procedure.

### Undo the bridge

Compare the preview and the recorded paths in `.saf/lwf-bridge.json` with `git status` and `git diff`, including staged
changes. Preserve any native SAF work and close any lanes through their owning engine before uninstalling. Remove only the
bridge additions you can identify, and remove the marked `SAF alongside LWF` block and its added blank lines from each
existing provider file. If a provider file was created by the bridge and has no later edits, remove that file. Use your backup
to check the original policy bytes. Keep later local changes and LWF files in place, and avoid a reset of the project.

## Full adoption

## 1. Put SAF in, look before anything is written

```bash
npx github:Bellero-Advanced/super-agent-framework init            # copies tools/saf/ and the /saf-setup skill, adds a saf.config.json stub and .gitignore lines
node tools/saf/bin/saf.mjs setup --answers answers.json --dry-run --diff
```

`init` without `--answers` writes four things: the engine (`tools/saf/`), the setup skill, a `saf.config.json` stub
(only when the file is missing; setup fills it) and the SAF lines it adds to `.gitignore`. It touches nothing else.
`saf upgrade` does not work yet: it needs `tools/saf/` first. The dry run writes nothing and lists, one line per path, what setup would do and why:

| Line | What it means |
|---|---|
| `create` · `update` · `same` | a file SAF writes, rewrites (SAF wrote it, nobody edited it) or already has |
| `adopt` | a file SAF did not write moves to `docs/archive/pre-saf/`: in `.claude/agents`, `.claude/commands` and `.claude/rules`, all of `docs/plan/` when it holds no milestone file, and, when it does, the evidence files not in SAF's shape (step 3) |
| `replace-edited` | a file SAF would write, edited or not written by SAF: it moves to the archive and SAF's file replaces it |
| `move CLAUDE.md → docs/project-rules.md` | your own `CLAUDE.md` stays binding: the new `CLAUDE.md` imports it |
| `keep docs/DECISIONS.md` | your own decisions stay; SAF's rows are appended under their own heading |
| `kept — runs another tool: <command>` | a `package.json` script named like a SAF script that runs something else (step 2) |

`--diff` adds the change of each file that would be rewritten (not `package.json`: its script lines are listed above).
Run it with `--adopt` (the default for a project SAF detects as existing). With `--no-adopt` nothing of the lists
above under `adopt` moves and your `CLAUDE.md` and `docs/DECISIONS.md` are left alone, but other files SAF rewrites
(`replace-edited`) are still archived first.

## 2. Point the scripts at SAF

Setup never changes a script you already have (D-010): `task:verify` keeps running the old tool, and the last lines of
setup name every such script and the flag below. To switch them:

```bash
node tools/saf/bin/saf.mjs setup --answers answers.json --repoint-scripts
```

`--repoint-scripts` replaces exactly the scripts whose name SAF uses and whose command does not run
`tools/saf/bin/saf.mjs`; each becomes SAF's command for that name (`node tools/saf/bin/saf.mjs <sub-command>`; the table is `ENGINE_SCRIPTS` in
`tools/saf/lib/config.mjs`, and not every name maps to `task …`). Every other script (`build`, `test`,
…) stays byte for byte. The flag also works with `--dry-run`: the lines then read `repointed to SAF's command — was: …`.

## 3. What happens to the old plan

- **Cards and milestones.** A `docs/plan/` that holds at least one milestone file stays where it is. Setup does not
  convert it. (Without a milestone file, adopt moves all of `docs/plan/`, evidence included, to the archive.) Run `npm run task:state -- --check` and `npm run task:lint`: a card or milestone file SAF cannot read is
  reported with the file name and the missing field. Fix those files by hand (or have the designer rewrite them).
- **Evidence.** Evidence another tool wrote is never converted: SAF evidence records a real SAF run. With adopt on and
  a milestone file in `docs/plan/`, every `docs/plan/evidence/*.json` that is not in SAF's shape (a JSON object whose `id`
  is the file name and that is a milestone's, `"kind": "milestone"`, or has a text `status`) moves to `docs/archive/pre-saf/evidence/` and is listed. Evidence in SAF's shape stays.
- **Work done before SAF.** Record it in the milestone file as `done_before_cards`, one entry per card with its commits
  and title (the legacy form). Those cards then count as done without evidence. See the plan README (`docs/plan/README.md`
  of the project).

## 4. Finish

1. `npm run task:state -- --check` passes (no plan issue).
2. `npm run task:lint` shows no error for the cards you will start next.
3. Delete the old tool's folder once step 1 passes and no script of yours still runs it (`--repoint-scripts` moved the
   ones that used SAF's names). Nothing in SAF reads it.

## Undo

Nothing is deleted by setup: moved files are under `docs/archive/pre-saf/`, and git has the rest.
