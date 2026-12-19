# Project guards that `saf upgrade` never touches

A project adds its own guards: a Bash rule that blocks a live database, a force-push or a `pkill`. This page says where
they live so that `saf upgrade` never overwrites them, how to write the Bash rules, how an edit outside a card's `touch` is
refused when it happens, and how `docs:check` keeps the text your project must never lose.

## The folder `tools/saf-local/`

`tools/saf-local/` belongs to your project. `setup` (including a re-run and adopt), `saf upgrade` and `npm run saf:refresh`
never create, write, move, archive or delete anything in it, and `.saf/manifest.json` never lists it. When the folder exists,
`saf upgrade` prints one line saying it was left as it is. Commit it like any project file: a lane worktree uses the
branch's copy.

SAF only reads the JSON files named on this page. It never runs anything from the folder.

## Project rules for the Bash hook: `bash-rules.json`

SAF's Bash hook (`saf hook pre-bash`, added to `.claude/settings.json` by setup) always refuses a git write in the main
folder while `task:merge` runs. With `tools/saf-local/bash-rules.json` it also refuses the commands your rules name.
A rule can only refuse: nothing in this file allows a command, and the merge-lock check runs first and is not changed.

The file is a JSON list of rules, checked against `tools/saf/schema/bash-rules.schema.json`:

| Field | Meaning |
|---|---|
| `id` | a short name, printed in the refusal: letters, digits, `.`, `_`, `-`, starting with a letter or digit, unique in the file |
| `pattern` | a JavaScript regular expression (no flags, case sensitive) |
| `reason` | the sentence the refusal shows |
| `where` | `any` (default) or `main-folder`: the rule applies only to a command that runs in the project's main folder (a command whose folder cannot be known counts as being there) |

The limits (rules per file, the length of a pattern and of a reason, the size of the file, the time one pattern may take
and the time all of them may take per call) are the table `RULE_LIMITS` in `tools/saf/lib/bashguard.mjs`. A matching rule makes the hook exit 2 and print `<id>: <reason>`; the first matching
rule in the file wins.

### What the pattern is matched against

The hook splits a Bash call into simple commands and matches the pattern against each one. The text is the command's words
joined by single spaces with the quotes removed: `psql -c "DELETE FROM t"` is `psql -c DELETE FROM t`. The text is tried
twice: without the leading words that only start a command or run the next one (`then`, `FOO=1`, `function name`, and the
wrappers `env`, `command`, `sudo`, `time`, `nice`, `ionice`, `nohup`, `exec`, `timeout`, `setsid`, `stdbuf`, `builtin`) and
with the wrappers kept, so `^pkill` matches `timeout 5 pkill -f x`. A `command -v …` or `command -V …` line only looks a
command up and is not a command here.

The split understands `;` `&&` `||` `|` `&` and line ends, `( … )` groups, `$( … )`, backticks, `bash -c "…"` and `sh -c "…"`
(also `zsh`, `dash`, `ksh`, `ash`), `eval`, the keywords `if` `then` `else` `elif` `do` `while` `until` `!`, and a backslash
at the end of a line. For your rules a comment is not a command (a `#` inside `${ … }`, `$[ … ]` or `(( … ))` is not a comment), and a heredoc body is not a command either, but only when its delimiter is a plain word of letters, digits, `_`, `.` and `-` (quoted or not); with any other delimiter the lines after it are read as commands, so nothing can hide behind one. While a merge or release holds the merge lock, comments and heredoc bodies are read as commands too, and only single-quoted text is not: `cat <<EOF` with a `git commit` line in it, or `echo hi # x; git commit`, is refused then, because text that hid a git write would swallow the merge. Inside `(( … ))` (after `if`, `while`, `for`, `!` and the like too), `$(( … ))` and `$[ … ]` a `<<` is a shift, not a heredoc, so the lines after it are commands. It follows `cd`, `pushd` and `popd`: a `cd` inside a
group, a `$( … )`, a pipeline or a background command does not last after it, and `cd -`, `cd ~`, `cd $VAR`, a bare `cd`
and `popd` make the folder unknown.

It is a guard against slips, not a sandbox: a command built from a variable, a script that runs another command, an alias,
`xargs`, `find -exec` or `ssh` is not looked into.

### When the file is wrong

The hook never blocks because of a problem in the file:

- a file that is not valid JSON, or does not match the schema, or is over a limit, is skipped as a whole: one line on stderr
  naming `tools/saf-local/bash-rules.json` and the field (`$[0]: missing required "reason"`), then `project rules were not applied`; the merge lock still applies
- a rule whose pattern is not a regular expression is skipped with one line naming its `id`; the other rules still apply
- a pattern that takes longer than its time limit on one command is stopped, skipped for the rest of the call and named in one
  line (a rule that fails to run for another reason is named with that reason); all the rules together have a time limit per call
- a file that is a link to somewhere outside the project, or lives in a folder that is, is not read

With no merge lock and no `bash-rules.json` the hook exits at once without reading its input.

### Examples to start from

SAF ships none of these active. Copy the ones you want into `tools/saf-local/bash-rules.json` and change the words. They
use the usual names of the tools: add yours.

```json
[
  { "id": "no-live-db", "pattern": "\\b(psql|mysql|mongosh|redis-cli)\\b.*\\b(prod|production|live)\\b", "reason": "a live database is never opened from an agent session" },
  { "id": "no-yes-on-db-tool", "pattern": "\\b(prisma|drizzle-kit|knex|alembic|flyway|liquibase)\\b.* (--yes|-y|--force|--accept-data-loss)( |$)", "reason": "a database tool never gets --yes: run it by hand" },
  { "id": "no-sql-without-where", "pattern": "\\b(psql|mysql|sqlite3|sqlcmd)\\b(?!.*\\b[Ww][Hh][Ee][Rr][Ee]\\b).*\\b([Uu][Pp][Dd][Aa][Tt][Ee]|[Dd][Ee][Ll][Ee][Tt][Ee] +[Ff][Rr][Oo][Mm])\\b", "reason": "an UPDATE or DELETE needs a WHERE" },
  { "id": "no-force-push", "pattern": "\\bgit +push\\b.*( --force\\b| -f\\b)", "reason": "force-push is not allowed" },
  { "id": "no-worktree-prune", "pattern": "\\bgit +worktree +prune\\b", "reason": "git worktree prune can remove another lane's worktree" },
  { "id": "no-pkill", "pattern": "\\bpkill\\b|\\bpgrep\\b.* -f\\b", "reason": "pkill and pgrep -f can stop another lane's server" },
  { "id": "no-rm-r", "pattern": "^rm +(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\\b(?!.*(/tmp/|\\$TMPDIR))", "reason": "rm -r only inside the temp folder" }
]
```

Backslashes are doubled because the file is JSON.

## An edit outside the card's `touch` is refused when it happens: `saf hook pre-edit`

Setup and `saf upgrade` add a second `PreToolUse` hook to `.claude/settings.json`, with the matcher
`Edit|Write|MultiEdit|NotebookEdit`, that runs `saf hook pre-edit` before every edit (the Bash hook is a separate entry; each
is added once and nothing else in the file changes). The hook runs from the main folder, so it finds the lane from the file being edited: a file under a lane worktree of this repository (one with a `.saf-lane.json`) is judged against that lane's card. It reads `saf.config.json`, the plan, the evidence, the lane label, the `.git` and `commondir` files that tie a worktree to the repository, and the links on the path of the edited file, and nothing else.

| Where the edit happens | What the hook does |
|---|---|
| a file in a lane worktree | the file is outside the card's `touch`, or inside its `dont_touch`: exit 2 and one line naming the card and the list; the lane stays guarded until `task:merge`, whatever the card's evidence status says |
| a file in the main folder | `workflow.editGuard` decides: `warn` (default) prints the same line and exits 0, because the main session also edits plan files that belong to no card; `strict` exits 2 for the main-folder card in progress; `off` allows every edit there. It never changes what a lane file gets |

- Always-allowed paths (`docs/plan/STATE.md`, the friction, backlog and orders files, …) pass, except in a lane the card's
  own file and everything under `docs/plan/evidence/` (the card's evidence, the owner and review records): the engine and the
  main session write those (`task:verify`, `task:approve`, `task:review`), a change to the card reaches the lane by
  cherry-pick, so an edit of them in a lane is refused.
- A path is judged as the file it names: `..`, a relative path (from the folder Claude Code reports), a link and, on
  Windows and macOS, upper case letters are resolved first. A path that goes through more links than `LINK_LIMIT` (`tools/saf/lib/editguard.mjs`) allows is refused, because where
  the edit lands is not known. A lane session may not edit a file in the main folder or in another lane (also when
  `workflow.worktreeDir` is outside the main folder) by its full path; a file outside the project (a temp file, your home folder) is not this hook's business.
- The hook never blocks because of its own problem: input it cannot read, a plan, label or config it cannot read, or a
  project that is not SAF's are one line on stderr and exit 0 (a lane that is found but whose card is not in the plan is one of those).

## Text that must stay: `docs-rules.json`

`tools/saf-local/docs-rules.json` is a JSON list of `{ "file": …, "mustContain": [ … ], "mustNotContain": [ … ] }` (at least one of the two lists), checked against
`tools/saf/schema/docs-rules.schema.json`. `npm run docs:check` fails naming the file and each text it does not contain, so a
sentence your project depends on (a blocking rule in an agent file) cannot disappear unnoticed. `mustNotContain` is the opposite: it
fails naming the file and each listed text the file contains, so a phrase you removed (a number copied from code that has a single home) cannot come back:

```json
[
  { "file": ".claude/agents/implementer.md", "mustContain": ["never run the production migration"] },
  { "file": "docs/limits.md", "mustNotContain": ["at most 30 links"] }
]
```

The file is read as text with line ends compared as `\n`; `file` is a path inside the project. A `docs-rules.json` that is invalid, a link to somewhere outside the project, or too
large (`DOCS_RULE_LIMITS` in `tools/saf/lib/docs.mjs`) is one `docs:check` issue naming `tools/saf-local/docs-rules.json` and the field. A named
file the project does not have, or that leads out of the project, is one issue naming that file; its text is not checked. The rest of `docs:check` still runs. SAF's own rule needs no file:
every agent file of the roles `implementer`, `qa-runner` and `release-operator` (and their effort variants) must keep the
sentence "A report that says a command is still running is not a report." (`AGENT_REQUIRED_TEXT`).
