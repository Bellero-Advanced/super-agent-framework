# Spec — several sessions at once: shared append-only files, card ids, and the merge lock

Decisions: [D-031](../DECISIONS.md) (scope) and [D-035](../DECISIONS.md) (merge lock) — proposed; the cards follow
the recommended option until the owner answers. Cards: T-M6-01 (rules 1–4) · T-M6-09 (rules 5–11). Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): G3 (rules 1–4), G10 (rules 5–7), E3 (rules 8–11). Friction:
F-022 (rules 1–4). Builds on lanes ([lane-caps.md](lane-caps.md), D-018) and merge ([merge-allowed.md](merge-allowed.md)).

## 1. Purpose

Three things break when several sessions work on one project. Every card adds a line to `CHANGELOG.md`, so every
pair of cards "overlaps" and no two ever run in parallel (F-022; in one field project a release log blocked ten cards).
Two designer agents wrote cards with the same id at the same moment and one overwrote the other. And a commit made in
the main folder while `task:merge` was running its checks swallowed the half-done merge. With this spec an append-only
shared file no longer counts as an overlap and merges by keeping both sides' lines, a new card file gets its id from
one command that cannot hand out the same id twice, and a running merge holds a lock that SAF's commands and a hook
respect.

## 2. Rules

### Shared append-only files

1. New setting `workflow.sharedAppend`: a list of globs, default `["CHANGELOG.md"]`. Schema-checked; listed with its
   meaning in `choices.mjs` (en, th) and `docs/config-reference.md`. It is a project setting (not in `LOCAL_KEYS`).
2. For the parallel pick (`task:next --parallel`, `task:start` lane checks) a `touch` entry covered by
   `workflow.sharedAppend` does not count as an overlap. It still counts for `task:verify` (the file must be in
   `touch` to be changed) and for the size check.
3. `task:merge`: when `git merge` stops with conflicts **only** in files matched by `workflow.sharedAppend`, each such
   file is resolved by keeping the lines of both sides (a union of the two versions against their common base, the
   result of `git merge-file --union`), staged, and the merge goes on to its checks; the output names each file
   resolved this way. A conflict in any other file → exit 4 as today, and nothing is resolved.
4. `docs/plan/README.md` (templates and this repository) and `docs/card-lifecycle.md` say that shared append-only files
   do not block parallel cards and how they merge.

### Card ids from one command

5. `task:new <M> --title "<text>" [--size M|L] [--role <role>] [--added <reason>]` writes
   `docs/plan/tasks/<M>/T-<M>-<nn>.md` from `docs/plan/tasks/_template.md` with `id`, `milestone`, `title`, `size`
   (default `M`), `role` (default `implementer`) and `added` filled. `nn` is one more than the highest number among the
   card files of that folder and the ids in the milestone's `cards:`, two digits at least. The file is created with an
   exclusive create; when another session took that id first the command tries the next one, at most
   `NEW_CARD_LIMITS.tries` times. It prints the path and the line to add to the milestone's `cards:` — it never edits
   the milestone file. The card is complete from the moment its name exists (field feedback G14): the command writes
   the whole file under a temporary name in the same folder and links it into place (`linkSync`, which fails when the
   id is taken), so no session ever reads an empty or half-written card, and the written card passes
   `npm run task:state -- --check` as it is (its "Done when" placeholder is a lint finding, not a plan error). For that,
   a card file that no milestone's `cards:` lists yet and that has no evidence is not a plan error: the plan leaves it
   out, and `task:start` and `task:lint` refuse it with the `cards:` line to add. A card with evidence that no
   `cards:` lists stays a plan error. Never reserve an id by creating an empty file.
6. Refused, nothing written, with the reason: an unknown milestone · a milestone with `status: done` · an `active`
   milestone without `--added <reason>` (a reason of `ADDED_REASONS`) · a role that is not enabled · a size other than
   M or L · a title with a line break or longer than `NEW_CARD_LIMITS.title` characters · no free id within the tries.
7. `task:new` runs in the main folder only (refused in a lane worktree, like the other plan-writing commands). The
   designer agent template says to create every new card with it.

### Merge lock

8. `task:merge` creates `MERGE_LOCK` (a file in the git common folder, so every worktree sees it) with an exclusive
   create before it changes anything, holding the card id, the process id and the start time, and removes it on every
   way out (merged, refused after the lock, conflict, check failure, error). A second `task:merge` while the lock is
   held → exit 3 naming the card and the start time. A lock whose process is not running on this machine is stale: the
   next `task:merge` says so in one line and takes it over.
9. While the lock is held, SAF's commands that commit or move the main folder's branch refuse with the lock's card and
   start time: `task:start` (main folder), `task:abandon`, `task:release` and `task:merge`.
10. A `PreToolUse` hook on the Bash tool runs `saf hook pre-bash`. With no lock file it exits 0 at once without reading
    its input further. With the lock held it reads the tool input; when the command would run in the main folder and
    runs one of the git sub-commands of `MERGE_LOCK_GIT` (those that write the main folder's branch, index or stash:
    commit, merge, rebase, stash, reset, checkout, switch, cherry-pick, revert, pull, am), it exits 2 with one line
    saying a merge of `<card>` is running and to wait for it; any other command exits 0. Setup and upgrade add the hook
    to `.claude/settings.json` like the existing hooks (matcher `Bash`), without changing other hooks.
11. The implementer and release-operator templates and the `/saf` command say: never commit, stash or switch branches in
    the main folder while `task:merge` runs; wait for it.

## 3. Data

- `workflow.sharedAppend`: schema `kit/tools-saf/schema/saf.config.schema.json` · default `config.mjs` · overlap rule
  `comparableTouch` in `kit/tools-saf/lib/parallel.mjs` · union resolve in `mergeCard` (`kit/tools-saf/lib/task.mjs`)
- `NEW_CARD_LIMITS`, `task:new`: `kit/tools-saf/lib/newcard.mjs` · script in `ENGINE_SCRIPTS`
- `MERGE_LOCK`, `MERGE_LOCK_GIT`, the lock helpers: `kit/tools-saf/lib/mergelock.mjs` · hook command `HOOKS` in
  `kit/tools-saf/lib/generate.mjs` · `hook pre-bash` in `kit/tools-saf/bin/saf.mjs`

## 4. Edge cases and errors

- Both sides change the same existing line of `CHANGELOG.md` (not an append) → the union keeps both versions of the
  line; the reviewer sees it in the merge commit. Append-only is the contract of the setting.
- `workflow.sharedAppend: []` → today's behaviour exactly.
- A milestone folder that does not exist yet → `task:new` creates it.
- Two `task:new` at the same instant → different ids (rule 5); proved by running two processes against one folder.
- The hook's input cannot be parsed while the lock is held → exit 0 (never block on a hook bug) and one line on stderr.
- Windows: the hook command uses the same `cd "$CLAUDE_PROJECT_DIR" && node …` form as the existing hooks; the lock
  uses no file mode or signal that Windows lacks (process liveness through `process.kill(pid, 0)`).

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PAR-AC-01 | two todo code-lane cards whose `touch` share only `CHANGELOG.md` | `task:next --parallel` | both are picked; with `workflow.sharedAppend: []` the second waits with "touch overlaps … CHANGELOG.md" | unit |
| PAR-AC-02 | two lane branches that each add a different line under `## Unreleased` of `CHANGELOG.md`; the first merged | `task:merge` of the second | merged with both lines kept; the output names `CHANGELOG.md` as union-merged | integration |
| PAR-AC-03 | the same, plus a real conflict in `src/a.js` | `task:merge` of the second | exit 4 naming `src/a.js`; the main folder is as before (merge aborted) | integration |
| PAR-AC-04 | a milestone folder with `T-M1-01.md` and `T-M1-03.md`, and `cards:` naming `T-M1-04` | `task:new M1 --title "x"` | writes `T-M1-05.md` with id, milestone, title, size M, role implementer; prints the `cards:` line; the milestone file is unchanged | unit |
| PAR-AC-05 | the same folder | two `task:new M1` processes started together, and a `task:state --check` run in a loop beside them | two files with different ids, neither overwritten; every `task:state --check` run passes (no empty or half-written card is ever seen) | integration |
| PAR-AC-06 | an active milestone without `--added`; a done milestone; role `ghost`; size `S`; a title with a line break | `task:new` | each refused with the reason, nothing written | unit |
| PAR-AC-07 | a held merge lock (a live process id) | `task:merge` of another card; `task:start` of a main-folder card; `task:abandon` | each refused naming the locked card; with a stale process id `task:merge` takes the lock over with one line | integration |
| PAR-AC-08 | a held lock; hook input JSON for `git commit -m x` in the main folder, `git -C . stash` in the main folder, `git commit` in a lane worktree, `npm test` in the main folder | `saf hook pre-bash` | exit 2 / 2 / 0 / 0; without a lock file every input exits 0 | unit |
| PAR-AC-09 | a temporary project | setup, then upgrade | `.claude/settings.json` has the `PreToolUse` hook with matcher `Bash` once; the SessionStart and Stop hooks are unchanged | unit |
| PAR-AC-10 | a merge whose check fails, and one that throws after the lock was taken | `task:merge` | the lock file is gone after each | integration |

Every row fails on today's code: `CHANGELOG.md` counts as an overlap and conflicts end the merge with exit 4;
`task:new`, the lock and the hook do not exist.

## 6. Out of scope

- A merge queue or merging in a temporary worktree (team mode, ROADMAP)
- Lane slots for watch-only cards — M7 (M8 merged into M7, D-036): [self-driving.md](self-driving.md) rule 2
- A git `pre-commit` hook (D-035 option c)
