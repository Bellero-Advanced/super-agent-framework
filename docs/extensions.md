# Project guards that `saf upgrade` never touches

A project adds its own guards: a Bash rule that blocks a live database, a force-push or a `pkill`. This page says where
they live so that `saf upgrade` never overwrites them, and how to write the Bash rules.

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
| `id` | a short name, printed in the refusal: letters, digits, `.`, `_`, `-`, up to 64 characters, unique in the file |
| `pattern` | a JavaScript regular expression (no flags, case sensitive), up to 500 characters |
| `reason` | the sentence the refusal shows, up to 300 characters |
| `where` | `any` (default) or `main-folder`: the rule applies only to a command that runs in the project's main folder (a command whose folder cannot be known counts as being there) |

At most 200 rules and 64 KiB per file. A matching rule makes the hook exit 2 and print `<id>: <reason>`; the first matching
rule in the file wins.

### What the pattern is matched against

The hook splits a Bash call into simple commands and matches the pattern against each one. The text is the command's words
joined by single spaces with the quotes removed: `psql -c "DELETE FROM t"` is `psql -c DELETE FROM t`. The text is tried
twice: without the leading words that only start a command (`then`, `FOO=1`, `timeout 5`, `exec`, `nohup`, `env`, `sudo`,
`command`, `time`, `nice`) and with the wrappers kept, so `^pkill` matches `timeout 5 pkill -f x`.

The split understands `;` `&&` `||` `|` `&` and line ends, `( … )` groups, `$( … )`, backticks, `bash -c "…"` and `sh -c "…"`
(also `zsh`, `dash`, `ksh`, `ash`), `eval`, the keywords `if` `then` `else` `elif` `do` `while` `until` `!`, and a backslash
at the end of a line. Heredoc bodies and comments are not commands. It follows `cd`, `pushd` and `popd`: a `cd` inside a
group, a `$( … )`, a pipeline or a background command does not last after it, and `cd -`, `cd ~`, `cd $VAR`, a bare `cd`
and `popd` make the folder unknown.

It is a guard against slips, not a sandbox: a command built from a variable, a script that runs another command, an alias,
`xargs`, `find -exec` or `ssh` is not looked into.

### When the file is wrong

The hook never blocks because of a problem in the file:

- a file that is not valid JSON, or does not match the schema, or is over a limit, is skipped as a whole: one line on stderr
  naming `tools/saf-local/bash-rules.json` and the field (`$[0].reason: missing required "reason"`), then `project rules were not applied`; the merge lock still applies
- a rule whose pattern is not a regular expression is skipped with one line naming its `id`; the other rules still apply
- a pattern that takes longer than 100 ms on one command is stopped, skipped for the rest of the call and named in one line;
  all the rules together get 3 seconds per call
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
