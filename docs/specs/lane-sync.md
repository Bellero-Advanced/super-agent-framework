# Spec — a lane gets the main folder's card and spec, and a committed test env

Decision: [D-036](../DECISIONS.md) (decided; old M8 lane work). Card: T-M7-19. Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): G12, E6. Builds on lanes ([lane-caps.md](lane-caps.md)),
[verify-evidence.md](verify-evidence.md) rules 2–4 (plan files changed by someone else) and `check-secrets`.

## 1. Purpose

The main session amends a card or spec during a lane card's fix round, and the lane keeps reading the old copy until
merge (G12, seen in this repository too). And a lane has no `.env.local` (git ignores it), so tests that need
environment values have no sanctioned source (E6). After this spec one command brings the card's plan files into the
lane as a plan-only commit, and a project can name a tracked, secret-free env template that every lane gets.

## 2. Rules

### `task:sync-plan`

1. `task:sync-plan <id>` runs in the main folder for a lane card in progress. It copies from the main folder into the
   lane worktree: the card file, every spec the card names, its milestone file (the brief is not copied: `docs/plan/briefs/` is not a plan path, so verify would count it; a later card may add it).
2. It refuses, naming the files, when the lane has uncommitted changes in any of them, and does nothing when they are
   already equal.
3. It commits the copied files alone on the card branch, subject `chore(plan): <id> sync plan from main`, so the
   lane's verify does not count them (verify-evidence rule 3: plan files changed only by commits that change no file
   of the card's `touch`).
4. The `/saf` templates (en, th) say: after amending a card or spec of a lane card, run `task:sync-plan <id>` before
   the next fix round; `task:review … fail` prints the same hint when the card's plan files differ between the main
   folder and the lane.

### Lane test env (E6)

5. New setting `workflow.laneEnv`: `{ from: <tracked file>, to: <file name> }` (default unset). `task:start
   --worktree` copies `from` to `to` in the new worktree before the lane install step.
6. `from` must be tracked in git and pass `check-secrets`; `to` must be ignored by git. Otherwise loading the config
   is refused (`from`) or `task:start --worktree` refuses (`to`), naming the file and the rule.
7. `task:sync-plan` never touches `to`; `task:pause` and `task:merge` never copy it back.

## 3. Data

- `task:sync-plan`: `kit/tools-saf/lib/task.mjs` · `kit/tools-saf/bin/saf.mjs` · script in `ENGINE_SCRIPTS` ·
  `workflow.laneEnv`: schema, `config.mjs`, `choices.mjs` · secret check: `kit/tools-saf/lib/secrets.mjs`

## 4. Edge cases and errors

- The card names a spec that does not exist in the main folder → refused (the card is broken; lint says so too).
- A lane card started before `laneEnv` was set → `task:start <id> --worktree --resume` copies it.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| LSYNC-AC-01 | a lane card; the main folder amends its spec and card | `task:sync-plan <id>` | both files equal in the lane; one commit on the branch with only them; the lane's next verify does not count them | integration |
| LSYNC-AC-02 | the lane has an uncommitted change to the spec | `task:sync-plan <id>` | refused naming the spec; nothing copied | integration |
| LSYNC-AC-03 | nothing differs | `task:sync-plan <id>` | "already equal", no commit | integration |
| LSYNC-AC-04 | `laneEnv: { from: ".env.test", to: ".env.local" }`, `.env.test` tracked with dummy values, `.env.local` ignored | `task:start --worktree` | `.env.local` exists in the lane with the same bytes before the install step | integration |
| LSYNC-AC-05 | `from` untracked; `from` holding a secret-looking value; `to` not ignored | load / `task:start --worktree` | refused each, naming the file | unit |
| LSYNC-AC-06 | a review fail of a lane card whose spec differs between main and lane | `task:review … fail` | the output names `task:sync-plan <id>` | unit |

Every row fails on today's code: neither the command nor the setting exists.

## 6. Out of scope

- Syncing code files from the main folder into a lane (that is a rebase, the builder's call) · real secrets in lanes
