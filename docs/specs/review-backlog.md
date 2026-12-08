# Spec — review backlog (low-severity findings wait for the next card that touches the file)

Decision: [D-026](../DECISIONS.md) (proposed — brief idea 6 with the GPS Thailand additions GD-36 and GD-51; its
recommended defaults are what the card builds unless the owner says otherwise). Card: T-M5-08.

## 1. Purpose

A reviewer finds small things that do not justify another review round: a stale comment, a weak test, a sentence that
could be clearer. Today they go into a per-milestone notes file (`docs/plan/notes/<M>-review-notes.md`) and wait for a
designer batch at milestone end — M3's file reached 218 lines. AEGIZOR and GPS Thailand kept a rolling backlog
instead: one row per finding with the file it concerns; the next card that touches the file folds the row in. SAF
gets the same: an append-only backlog file, a command to add and close rows, `task:start` showing the rows of the
files a card may touch, the report listing what is left, and one cleanup card at milestone end for the rest.

## 2. Rules

### The file

1. The backlog is `docs/plan/review-backlog.md` (`BACKLOG_FILE` in `kit/tools-saf/lib/backlog.mjs`). It does not exist
   until the first row; `task:backlog add` creates it with a short header (what belongs here, that lines are never
   edited or removed) and the marker line `<!-- rows: append only -->`.
2. Below the marker every non-blank line is a **row** or a **closing line**:
   - row: `- B-<nnn> · <YYYY-MM-DD> · <from card id> · <file> · <lintable|-> · <note>`
   - closing: `- B-<nnn> → <folded|dropped> · <YYYY-MM-DD> · <card id, or the reason for dropped>`
   Ids are `B-` plus at least three digits, unique and increasing; text fields contain no ` · ` and no line break.
   A row's status is its last closing line (`open` when none).
3. `lintable` marks a finding a tool could catch (GPS GD-51): it should become a check (a `task:lint` rule, a test or a
   `docs:check` rule) in the next card that changes that tool.

### Commands (main folder only)

4. `task:backlog add --card <id> --file <path> [--lintable] <note…>` appends one row dated today (`people.timeZone`)
   and prints its id. Refused (exit 1, nothing written): `--card` not a card of the plan · `--file` absolute, with
   `..`, or not an existing path in the project · an empty note · a text field with ` · `, a line break, a control
   character or a match of the secret patterns (`secrets.mjs`).
5. `task:backlog close <B-id> folded <card id>` or `task:backlog close <B-id> dropped <reason…>` appends one closing
   line. Closing an unknown id or a row that is already closed is refused.
6. `task:backlog` with no sub-command prints the open rows grouped by file, then `open <n> · folded <n> · dropped <n>`.
7. Inside a lane worktree `add` and `close` are refused with the main-folder command; an agent in a lane puts a
   `backlog:` line in its report and the main session records it. The commands never commit; the main session commits
   the file alone (`git commit -m "chore(plan): backlog B-<nnn>" -- docs/plan/review-backlog.md`).
8. `docs/plan/review-backlog.md` is always allowed for every card (`alwaysAllowed` in `plan.mjs`), like the friction
   log.

### Where rows show up

9. `loadPlan` reads the backlog; a line below the marker that breaks rule 2, a duplicate or decreasing id, or a
   closing line for an unknown id is a plan issue naming the line number.
10. `task:start <id>` prints, after its usual lines, every open row whose file matches one of the card's `touch`
    globs and none of its `dont_touch` globs:
    `  backlog: fold these rows — B-<nnn> <file>: <note> · …` and the close command. It never refuses.
11. The session summary shows `Backlog: <open> open rows — <task:backlog command>` when any row is open.
12. `task:report <M>` has a section "Review backlog": every open row (id · from · file · lintable · note), then — when
    any row is open — `one cleanup card at milestone end: the designer folds the open rows into one card with added: cleanup, or drops each with a reason`,
    and the open `lintable` rows listed apart as checks to build.

### Text

13. The generated `/saf` command and the spec-reviewer agent template: a non-blocking finding is not a failed round —
    the reviewer reports it with the file and `lintable` when a tool could catch it; the main session records it with
    `task:backlog add`. This replaces writing review notes into `docs/plan/notes/` (old notes files stay as history).
    The designer agent template: when writing a card, fold the open rows of its files into "What to do" and close each
    as `folded` with the card id; at milestone end write the cleanup card.
14. `docs/card-lifecycle.md` has a section "Review backlog"; the CLAUDE templates list `task:backlog` in Commands.

## 3. Data

- `BACKLOG_FILE`, `BACKLOG_MARKER`, `parseBacklog`, `appendRow`, `closeRow`, `rowsForCard`: `kit/tools-saf/lib/backlog.mjs`
- CLI: `saf.mjs` · start lines: `task.mjs` · plan check, summary: `plan.mjs` · report: `report.mjs` · text: `text.mjs`
  · script `task:backlog`: `ENGINE_SCRIPTS` in `config.mjs`

## 4. Edge cases and errors

- The file a row names is deleted or renamed later → the row stays; the designer drops it with the reason.
- Two rows on one file → both print at start; each is closed on its own.
- A row added while a card that touches the file is in progress → shown at the next start only; the main session may
  tell the builder.
- A broken line (crash mid-append, hand edit) → plan issue (rule 9); the repair is a new closing line `dropped` for a
  readable row, or for an unreadable line the designer removes it and records a friction entry saying why.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| BLOG-AC-01 | a temp plan with card T-M1-01 and file `src/a.mjs`, no backlog file | `task:backlog add --card T-M1-01 --file src/a.mjs --lintable "comment stale"`, a second add, `close B-001 folded T-M1-01`, `task:backlog` | the file is created with header and marker; rows B-001 and B-002 in the rule-2 format (lintable / -); the closing line; the listing shows only B-002 and `open 1 · folded 1 · dropped 0` | unit |
| BLOG-AC-02 | the temp plan | `add` with an unknown card · `--file ../x` · a missing file · an empty note · a note with ` · ` · a note holding a fake `sk-…` key; `close B-009 folded T-M1-01`; closing B-001 twice | each exits 1 naming the cause; the file is unchanged | unit |
| BLOG-AC-03 | a backlog with a malformed line and a decreasing id | `task:state --check` | plan issues naming both line numbers; exit 1 | unit |
| BLOG-AC-04 | open rows on `src/a.mjs`, `src/b.mjs` and `docs/x.md`; card touch `src/**`, dont_touch `src/b.mjs` | `task:start T-M1-01` | prints B-rows of `src/a.mjs` only, with the close command; the card starts | integration |
| BLOG-AC-05 | two open rows (one lintable) and one folded | `task:report M1`; session summary | the Review backlog section lists the two open rows, the cleanup line and the lintable row apart; the summary shows `Backlog: 2 open rows` | unit |
| BLOG-AC-06 | a lane worktree | `task:backlog add …` | refused, exit 1, names the main-folder command; nothing written | integration |

Every row fails on the code before T-M5-08: `task:backlog` and `backlog.mjs` do not exist.

## 6. Out of scope

- Moving the old `docs/plan/notes/*-review-notes.md` files into the backlog (a designer pass, owner question in
  [M5](../plan/milestones/M5.md))
- Severity levels beyond "non-blocking"; blocking findings fail the round as today
