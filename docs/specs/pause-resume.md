# Spec — `saf pause` and `saf resume`: stop the work cleanly and pick it up from one note

Decision: [D-036](../DECISIONS.md) (decided; brief idea 10, old M8 scope). Card: T-M7-12. Builds on lanes
([lane-caps.md](lane-caps.md)), `task:start --resume`, and [machine-capacity.md](machine-capacity.md) (the doctor's
stale-worktree check).

## 1. Purpose

A project stops for days or weeks. Today the lanes stay open with their installs, build outputs fill the disk, and
nobody remembers which card was where. After this spec `task:pause` writes one resume note, closes the lane worktrees
(their branches and evidence stay) and clears the build outputs the project names; `task:resume` reads the note and
reopens the lanes.

## 2. Rules

1. `task:pause` runs in the main folder only, refuses while the merge lock is held or the main folder has uncommitted
   files, and with `--dry-run` prints every action and changes nothing.
2. It writes `docs/plan/notes/resume.md` (overwritten each pause, committed by the command alone): the date, every
   active milestone with done/total, every card in progress with its lane, branch, last verify result and the next step
   from the card's `## Steps` (the first step without a step commit), open owner asks (budget, slice, held reviews,
   owner questions), and the doctor's facts ([machine-capacity.md](machine-capacity.md) rule 10).
3. For each lane card in progress: keeps the lane open (names the files or the reason) when its worktree has
   uncommitted files, git-ignored files other than those resume puts back (the lane label, a `workflow.laneEnv.to`
   copy equal to its source, the lane install output), or is not on its card branch; otherwise removes the worktree
   with `git worktree remove` (never `--force`) and keeps the branch and the evidence. A worktree folder already
   deleted by hand is pruned from git's list. The evidence gets `paused: <time>` and the worktree path is kept for
   resume.
4. Build outputs: deletes only the paths in `workflow.pause.clean` (globs, default `[]`, inside the repository, never a
   tracked file — a tracked match is refused); prints each path and the size freed.
5. It never changes a milestone's `status` (only the owner does); its last line says the owner may set `paused`.
6. `task:resume` prints the resume note, then reopens each paused lane with the existing `task:start <id> --worktree
   --resume` path (worktree from the card branch, lane install), and clears `paused` in the evidence. A card whose
   branch is gone is listed with the reason and left for the owner.
7. The session summary shows `Paused <date> — read docs/plan/notes/resume.md` while any evidence has `paused`.
8. Both commands are in `ENGINE_SCRIPTS` (`task:pause`, `task:resume`) and in the Commands block of the generated
   `CLAUDE.md`.

## 3. Data

- `kit/tools-saf/lib/pause.mjs` (new) · `workflow.pause.clean` in the schema and `config.mjs` · `choices.mjs` (en, th)
- the resume note's words: `kit/tools-saf/lib/text.mjs`

## 4. Edge cases and errors

- A lane worktree already removed by hand → recorded as paused with "worktree already gone".
- Pause twice → the second pause rewrites the note; lanes already closed are listed as closed.
- Windows: `git worktree remove` of a folder a process holds open fails → that card is listed with the git message, the
  others go on, exit 1.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PAUSE-AC-01 | two lane cards in progress, one main-folder card, a held budget ask | `task:pause --dry-run` | every action listed; no file, branch or worktree changed | integration |
| PAUSE-AC-02 | the same | `task:pause` | the note names both milestones' counts, the three cards with lanes and next steps, the ask; both worktrees removed, branches kept, evidence `paused` | integration |
| PAUSE-AC-03 | a lane worktree with an uncommitted file | `task:pause` | that worktree kept, named with the file; exit 1 | integration |
| PAUSE-AC-04 | `workflow.pause.clean: ["dist/**", "src/**"]` with tracked `src/a.js` and untracked `dist/x` | `task:pause` | `dist/x` removed; refused for the tracked match, nothing under `src/` deleted | unit |
| PAUSE-AC-05 | after AC-02 | `task:resume` | both worktrees back on their branches, `paused` cleared, the note printed | integration |
| PAUSE-AC-06 | paused evidence | `sessionContext` | the paused line naming the note | unit |

Every row fails on today's code: neither command exists.

## 6. Out of scope

- Stopping running processes or Docker containers · pausing a single milestone while another runs (pause is the whole
  project)
