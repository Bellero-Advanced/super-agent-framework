# Spec — owner approvals (the owner's words and pick, bound to what was approved)

Decision: [D-024](../DECISIONS.md) (proposed — brief idea 5; its recommended defaults are what the card builds unless
the owner says otherwise). Card: T-M5-03. Used by [owner-progress.md](owner-progress.md) (budget and slice picks) and
[review-stop.md](review-stop.md) (the pick after a stopped review).

## 1. Purpose

When the owner approves something in chat — a sample image, a screen, a design document, "continue past the budget",
"one more review round" — the approval lives only in the conversation, and an agent can later change the approved file
without anyone noticing. AEGIZOR and GPS Thailand both solved this with an approval file written by a command. SAF
records each owner approval through one command: the owner's words, the pick, and the sha256 of every approved file.
A card that changes an approved file afterwards fails `task:verify` until the owner approves again.

## 2. Rules

### The command

1. `task:approve <target> --said <owner words> <kind>` records one approval. `<target>` is a milestone id or a card id
   of the plan. `<kind>` is exactly one of (`APPROVAL_KINDS` in `kit/tools-saf/lib/approvals.mjs`):
   - `--files <path>[,<path>…] [--pick <text>]` — kind `files`: binds the current bytes of each file
   - `--slice <gate id>` — kind `slice`: the owner has seen the milestone's slice gate (target = milestone)
   - `--budget <continue|cut|split>` — kind `budget`: the owner's answer when the card budget asks (target = milestone)
   - `--stop <more|accept|defer|cut>` — kind `stop`: the owner's answer when a card's reviews stopped (target = card)
2. `--said` is required: the owner's words, one line, at most `APPROVAL_LIMITS.said` characters, no control
   characters, no ` · `, and no match of the secret patterns (`secrets.mjs`). `--pick` follows the same rules with
   `APPROVAL_LIMITS.pick`.
3. Paths of `--files` are relative to the project root, use `/`, contain no `..`, and each must be a regular file
   inside the project (opened without following a symbolic link). Globs are not expanded.
4. `task:approve <target>` with no kind prints that target's records, newest last. `task:approve --check` (no target)
   prints every current file approval (rule 7) as `ok`, `changed` or `missing` and exits 1 when any is `changed` or
   `missing`, 0 otherwise — usable as a gate `run:` command.
5. Main folder only: inside a lane worktree the command is refused with the main-folder command to run instead.
   The command writes only the approvals file; it never commits. The main session commits it on its own:
   `git commit -m "chore(plan): approval <target> <n>" -- docs/plan/evidence/approvals/<target>.json`.
6. Refused with exit 1 and nothing written: an unknown target · no kind or two kinds · a value outside the kind's list
   · `--slice` with a gate id the milestone does not have or a gate without `slice:` · `--budget` on a card or
   `--stop` on a milestone · a path that breaks rule 3 · a `--said`/`--pick` that breaks rule 2. Missing arguments →
   exit 2 with the usage.

### Storage and meaning

7. Records are stored in `docs/plan/evidence/approvals/<target>.json` (engine-written evidence, never edited by hand):
   `{ target, records: [{ n, at, kind, said, pick?, gate?, files?: { <path>: <sha256> }, head }] }`; `n` counts from
   1, records are only appended, `head` is the commit at the time. The **current approval** of a file is the newest
   `files` record of any target that names it. `loadPlan` does not read this sub-folder as card evidence; a file in
   it that is not valid JSON or not of this shape is a plan issue naming the file.
8. `readApprovals(root)` and `latestPick(approvals, target, kind)` are the only readers other modules use (budget,
   slice and stop read picks through them).

### Verify refuses a changed approved file

9. `task:verify <id>` checks every file the card changed (the same list the touch check uses): when the file has a
   current approval and its bytes' sha256 differs from the recorded one, the card fails before any command runs, the
   evidence records a failed attempt with `verified.approvals: [{ path, target, n }]`, and verify prints per file:
   `  ✗ <path> was approved by the owner (<target> #<n>, <date>: "<said>") and has changed — show the owner and record a new approval (task:approve <target> --files <path> --said "…"), or undo the change`.
10. A deleted approved file counts as changed. A file approved after the card started and not changed since passes.

### Text

11. The generated `/saf` command says: when the owner approves a concrete thing in chat (a file, a sample, a screen),
    record it at once with `task:approve`, quoting the owner's words; never record an approval the owner did not give.
    `docs/card-lifecycle.md` has a section "Owner approvals"; the CLAUDE templates list `task:approve` in Commands.
12. Honest limit, written in `docs/card-lifecycle.md`: the engine cannot prove the words came from the owner — the
    record is as true as the main session that runs the command.

## 3. Data

- `APPROVAL_KINDS`, `APPROVAL_LIMITS`, `approvalsPath`, `readApprovals`, `latestPick`, `recordApproval`, `checkApprovals`:
  `kit/tools-saf/lib/approvals.mjs`
- Verify check: `kit/tools-saf/lib/task.mjs` · CLI: `kit/tools-saf/bin/saf.mjs` · script `task:approve`:
  `ENGINE_SCRIPTS` in `config.mjs` · text (en, th): `text.mjs`

## 4. Edge cases and errors

- Two approvals of the same file under different targets → the newest counts (rule 7).
- An approved file renamed by a card → the old path is `missing` in `--check` and the card fails at verify (rule 10);
  the owner approves the new path.
- A lane card that changes an approved file: its verify in the lane reads the approvals committed on its branch;
  an approval recorded on `main` after the lane opened is checked again by `task:merge`'s post-verify check (it reads
  the main folder's approvals) and the merge is refused with the rule-9 line.
- Line endings: the hash is of the bytes on disk; a checkout that converts line endings changes the hash — the
  document says to approve files on the machine that keeps them.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| APPR-AC-01 | a temp plan with milestone M1 and card T-M1-01, two files | `task:approve M1 --files a.png,b.md --pick "option B" --said "ok B"`, then again with `--files a.png` | the approvals file has records 1 and 2 with the sha256 of the bytes, `pick`, `said`, `head`; nothing else in the worktree changed; exit 0 both times | unit |
| APPR-AC-02 | T-M1-01 started, `a.png` approved, the card changes `a.png` | `task:verify T-M1-01` | fails before any command, prints the rule-9 line with target, number and words; after `task:approve M1 --files a.png --said "new ok"` verify passes | integration |
| APPR-AC-03 | the temp plan | `task:approve` with an unknown target · no `--said` · a `--said` holding a fake `sk-…` key · `--files ../x` · a folder · two kinds · `--budget maybe` · `--slice nogate` · `--stop more` on a milestone | each exits 1 naming the cause; no approvals file is written | unit |
| APPR-AC-04 | a lane worktree of a started lane card | `task:approve M1 --files a.png --said "x"` | refused, exit 1, names the main-folder command; nothing written | integration |
| APPR-AC-05 | two approved files, one changed afterwards, one deleted | `task:approve --check` | prints `ok` for none of them, `changed` and `missing`, exit 1; with both restored, exit 0 | unit |
| APPR-AC-06 | an approvals file that is not valid JSON | `task:state --check` | a plan issue naming the file; exit 1 | unit |

Every row fails on the code before T-M5-03: `task:approve` and `approvals.mjs` do not exist.

## 6. Out of scope

- Approving by signature or from another account; approvals outside a SAF project
- Approving a glob or a folder (list the files)
- Showing approved images to the owner — the owner sees them the usual way; this spec only records the answer
