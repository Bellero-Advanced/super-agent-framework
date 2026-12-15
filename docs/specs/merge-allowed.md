# Spec — `task:merge` honours the always-allowed globs the lane card added

Card: T-M3-34 (self-fix of friction F-011, kind `command-failed`, D-017) · T-M7-01 (rules 7–12: the incoming engine,
field feedback E15, friction F-005 and F-023). Builds on lanes and `task:merge`
(`precheck` in `kit/tools-saf/lib/task.mjs`, `docs/card-lifecycle.md` "Lanes") and the always-allowed list
(`alwaysAllowed` in `kit/tools-saf/lib/plan.mjs`, setting `workflow.alwaysAllowed`).

## 1. Purpose

Before merging, `task:merge` checks that the lane branch holds exactly the files `task:verify` counted in the lane, and
skips files that are always allowed. It reads the always-allowed list only from the main folder's `saf.config.json`.
A lane card that adds a glob to `workflow.alwaysAllowed` was verified with the new list, so files under the new glob
are not in its evidence — and the main folder, still on the old list, refuses the merge with "changed after
verification" (F-011, and F-005 before it). The owner's workaround was to copy the lane's config to main by hand.
After this spec the check uses both lists, so such a card merges in one step; a file that neither list allows still
refuses the merge.

## 2. Rules

1. The merge check skips a changed file when it matches the main folder's always-allowed list (today's rule) **or**
   a glob in `workflow.alwaysAllowed` of the `saf.config.json` committed on the lane branch, with the exceptions of
   rules 3 and 4. The card file itself stays skipped (unchanged).
2. The branch's list is read from the branch commit (`refs/heads/<branch>`), not from the lane worktree and not from
   the merged result.
3. `saf.config.json` itself is never skipped by a glob that only the branch's list has: a config changed after
   verification is still refused.
4. The branch's extra globs count only when the branch's `saf.config.json` is the one the lane verified: unchanged
   between the merge base and the branch, or listed in the card's `verified.files` with the same hash. Otherwise only
   the main folder's list is used (today's behaviour) — a config edited after verification cannot widen the check.
5. A branch `saf.config.json` that is missing, not valid JSON, or whose `workflow.alwaysAllowed` is not a list of
   strings adds no globs; the merge goes on with the main folder's list. It never throws for this reason.
6. Unchanged: exit codes (3 refused · 4 conflict · 5 merge check failed), the refusal text
   `changed after verification (does not match verified.files): …`, the merge checks, the rollback.

### The incoming engine judges its own rules (T-M7-01)

A lane card that changes the engine (`tools/saf/**`) was verified by that new engine, but `task:merge` judges it with
the main folder's engine, loaded in memory before the merge: a card that adds a built-in always-allowed path (F-005,
F-023) or relaxes a plan rule (E15: a raised side-milestone cap) cannot merge until its own code runs.

7. The branch "brings an engine" when a file under the engine folder (`ENGINE_DIR` in `config.mjs`, `tools/saf/`)
   differs between the merge base and the branch. Without that, every step is today's (rules 1–6) and no child process
   is started.
8. Before merging, when the branch brings an engine, the precheck also skips the paths the **branch's** engine always
   allows: it runs `node <worktree>/tools/saf/bin/saf.mjs internal allowed --json` with the lane worktree as the working
   folder (read-only, timeout `MERGE_ENGINE.timeoutMs`) and adds the globs it prints to the skip list. Rules 3 and 4
   still apply to `saf.config.json`. The branch engine is asked only when every file under `tools/saf/` that the
   branch changes is in the evidence's `verified.files` with the same hash in the worktree; otherwise no child starts,
   no engine globs are added and the merge goes on with rules 1–4 (a file only the branch engine allows → exit 3).
   Engine globs never skip `saf.config.json`, a path under `tools/saf/` or an owner-approved file.
9. After `git merge --no-commit`, when the branch brings an engine, the status rebuild and the plan check of the merge
   run as child processes of the **merged** engine in the main folder (`node tools/saf/bin/saf.mjs task state`, then
   `… task state --check`), not with the code already loaded; a child that exits non-zero fails the merge with exit 5
   and the last lines of its output, and the merge is rolled back as today.
10. `saf internal allowed --json` prints one JSON array of strings: `alwaysAllowed(loadConfig(<folder>))` of the folder
    it runs in. It writes nothing and has no npm script (`ENGINE_SCRIPTS` unchanged).
11. A child of rule 8 that fails (exit not 0, timeout, output that is not a JSON array of strings) adds no globs: the
    merge goes on with the lists of rules 1–4 and prints one warning line naming the reason. A child of rule 9 has no
    such fallback — the plan check must pass.
12. The steps that keep a merge safe always run in the main folder's engine: the merge lock, `git merge`, the union of
    shared append-only files, the merge checks, the rollback, the commit.

## 3. Data

- Built-in always-allowed paths and `workflow.alwaysAllowed`: `alwaysAllowed(config)` in `kit/tools-saf/lib/plan.mjs`
- Config file name: `CONFIG_FILE` in `kit/tools-saf/lib/config.mjs` · reading a file at a commit: `showFile` in
  `kit/tools-saf/lib/git.mjs`
- The check: `precheck` in `kit/tools-saf/lib/task.mjs`
- Rules 7–12: `ENGINE_DIR` (new) in `kit/tools-saf/lib/config.mjs` · `MERGE_ENGINE` (new: the child timeout) and the
  children in `precheck` / `mergeLocked` of `kit/tools-saf/lib/task.mjs` · `internal allowed` in `kit/tools-saf/bin/saf.mjs`

## 4. Edge cases and errors

- The branch removes a glob the main folder still has: the union keeps it — the lane verified with the smaller list,
  so its evidence already holds those files and they match by hash.
- Main changed its own list after the lane opened: the union still holds main's list (today's rule).
- A lane without any `saf.config.json` change: the branch list equals the base list; nothing new is skipped.
- Built-in paths an engine change adds in `plan.mjs` (F-005, F-023): covered by rule 8 since T-M7-01.
- The lane worktree was removed by hand: the precheck already refuses ("no worktree …"), so rule 8 always has one.
- The branch's engine cannot even load (a syntax error): rule 8 falls back with a warning (rule 11), and rule 9's
  child fails the merge with exit 5 — the lane verified with that engine, so the reviewer sees the output.

## 5. Acceptance

Run in temporary git repositories with `task.startCard(…, { worktree: true })` as the lane tests in
`test/unit/task.test.mjs`; the main folder's context keeps the config from before the lane, the lane verifies with
its own `loadConfig`.

| id | given | when | then | test layer |
|---|---|---|---|---|
| MALLOW-AC-01 | lane card with `touch` `src/**` and `saf.config.json`; in the lane it adds `gen/**` to `workflow.alwaysAllowed`, writes `src/a.ts` and `gen/out.txt`, verifies (pass), commits, then changes `gen/out.txt` again and commits | `task.mergeCard` in the main folder (main config without `gen/**`) | the merge succeeds (no exit 3); the merge commit holds `gen/out.txt` and `saf.config.json` | unit |
| MALLOW-AC-02 | the lane of MALLOW-AC-01, and after verification `src/late.ts` (outside both lists) is also written and committed | `task.mergeCard` in the main folder | exit 3; the message has `changed after verification` and names `src/late.ts`; it does not name `gen/out.txt` | unit |
| MALLOW-AC-03 | the lane of MALLOW-AC-01, and after verification the lane edits `saf.config.json` to add `src/**` to `workflow.alwaysAllowed` and writes `src/late.ts`, then commits | `task.mergeCard` in the main folder | exit 3; the message names `saf.config.json` and `src/late.ts` | unit |
| MALLOW-AC-04 | a temp project with the engine copied to `tools/saf/`; a lane card with `touch: [tools/saf/**]` whose branch adds `docs/plan/extra.md` to the built-in always-allowed list in `tools/saf/lib/plan.mjs`, verifies, then writes `docs/plan/extra.md` and commits | `task.mergeCard` in the main folder (main engine without the path) | merged (no exit 3); the merge commit holds `docs/plan/extra.md` | integration |
| MALLOW-AC-05 | the same temp project; the branch changes `tools/saf/lib/plan.mjs` so a plan the main engine refuses (a milestone field only the new engine reads, used in a milestone file on the branch) is valid | `task.mergeCard` | merged; the plan check ran as a child process of the merged engine (no "task:state --check" failure) | integration |
| MALLOW-AC-06 | a branch that brings an engine whose `internal allowed` exits 1 | `task.mergeCard` | one warning line naming the reason; the merge goes on with main's lists (a file only the branch engine allows → exit 3 as today) | integration |
| MALLOW-AC-07 | a branch that changes only `src/**` | `task.mergeCard` with a spawn counter injected | no child process started; result as today | unit |
| MALLOW-AC-08 | the MALLOW-AC-04 branch, but after verification it also commits an edit to an engine file outside `verified.files` that makes `internal allowed` print that file and `src/evil.js`, then commits `src/evil.js` | `task.mergeCard` with a spawn counter injected | exit 3 naming the unverified files; no child process started; no lock left | integration |

MALLOW-AC-01 fails today (refused, `gen/out.txt` is not in `verified.files`); MALLOW-AC-02 fails today (the message
also names `gen/out.txt`). MALLOW-AC-03 holds on today's code — it passes by design: it is the guard of rules 3 and 4
that a config edited after verification cannot widen the check. MALLOW-AC-04 and MALLOW-AC-05 fail today (exit 3
"changed after verification: docs/plan/extra.md" · exit 5 "task:state --check"); MALLOW-AC-06 fails today (no warning
line, the branch engine is never asked); MALLOW-AC-07 fails today only because the spawn hook it injects does not exist
— its result part is a guard that a merge without an engine change is unchanged.

## 6. Out of scope

- `task:verify`, `task:start` and `task:next --parallel` (they read the folder's own config).
- Making main's config follow the branch before the merge (the merge itself brings the branch's config).
