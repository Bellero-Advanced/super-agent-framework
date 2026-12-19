# Spec — project guards that `saf upgrade` never touches

Decision: [D-036](../DECISIONS.md) (decided; the field rows were roadmap → M8). Cards: T-M7-20 (rules 1–9) · T-M7-21
(rules 10–15). Field feedback ([December 2026](../plan/feedback/field-2026-12.md)): E28 (rules 1–3), E16 (rules 4–8),
E17 (rules 10–13), E22 (rules 14–15); review backlog B-185, B-187 (rule 6). Builds on the merge-lock hook
([parallel-sessions.md](parallel-sessions.md) rules 8–11) and `docs:check`.

## 1. Purpose

A project adds its own guards — a Bash rule that blocks a live database, a check that an agent file keeps a blocking
sentence — and the next `saf upgrade` overwrites them (E28). After this spec a project keeps its guards in one folder
SAF never writes, the Bash hook applies the project's rules as well as the merge lock, an edit outside a lane card's
`touch` is refused when it happens (not only at verify), and `docs:check` checks the project's mandatory text.

## 2. Rules

### The extension folder (E28)

1. `tools/saf-local/` (`EXTENSION_DIR` in `config.mjs`) belongs to the project. `setup`, `saf upgrade`, adopt and
   `saf:refresh` never create, write, archive or delete anything in it, and the manifest never lists it.
2. Files SAF reads there, each optional, each validated with a schema in `kit/tools-saf/schema/` (an invalid file is
   one error line naming the file and the field, and the guard it feeds is skipped — never a crash):
   `bash-rules.json` (rules 4–8) · `docs-rules.json` (rules 14–15).
3. `docs/extensions.md` (user docs, shipped) explains the folder, each file with an example, and that the example rules
   of E16 are a starting point the project copies — SAF ships none of them active.

### Project rules for the Bash hook (E16, B-185, B-187)

4. `bash-rules.json` is a list of `{ id, pattern, reason, where }`: `pattern` a regular expression matched against
   each simple command of the Bash input (after the split of rule 6), `where` `any` (default) or `main-folder`.
5. `saf hook pre-bash` reads its input when the merge lock is held **or** `bash-rules.json` exists (otherwise it exits
   0 at once, as today). A matching rule → exit 2 with `<id>: <reason>`; the merge-lock rule of parallel-sessions rule 10
   is checked first and unchanged.
6. The command split understands: `;`, `&&`, `||`, `|`, newlines, a `( … )` subshell (a `cd` inside it does not last
   after it — B-187), `cd -`, `cd ~`, `cd $VAR` and a bare `cd` (the folder becomes unknown: a later main-folder-only
   rule applies), `bash -c "…"` / `sh -c "…"`, `$( … )`, `then`, `do`, `!`, `exec`, `timeout`, `nohup` (B-185).
   Heredoc bodies are not commands.
7. `MERGE_LOCK_GIT` adds `add`, `rm`, `mv`, `restore`, `apply` (they write the index the merge commit takes in, B-185).
8. A hook that cannot parse its input still exits 0 with one stderr line (never block on a hook bug).

9. The README of the extension folder in `docs/extensions.md` lists the E16 examples: live-DB access, `--yes` on a
   database tool, SQL `UPDATE`/`DELETE` without `WHERE`, force-push, `git worktree prune`, `pkill`/`pgrep -f`, `rm -r`
   outside the temp folder.

### Edit-time touch guard (E17)

10. A second `PreToolUse` hook (matcher `Edit|Write|MultiEdit|NotebookEdit`) runs `saf hook pre-edit`. Setup and
    upgrade add it like the Bash hook (once, other hooks unchanged).
11. In a lane worktree with a card in progress: an edit of a file outside the card's `touch`, or inside its
    `dont_touch`, exits 2 naming the card and the list; always-allowed paths pass, except the card's own file and
    everything under `docs/plan/evidence/`: the engine and the main session write those (`task:verify`, `task:approve`,
    `task:review`; a designer change to the card reaches the lane by cherry-pick, not by an edit), so an edit of them
    in a lane exits 2 too (E40). The lane is found from the edited file's real path, not from the folder the hook runs
    in, and it stays guarded until `task:merge` whatever the card's evidence status says.
12. In the main folder: with `workflow.editGuard: strict` the same rule applies to the main-folder card in progress;
    with `warn` (default) the hook prints the same line on stderr and exits 0, because the main session also edits
    plan files that belong to no card; with `off` it exits 0 at once.
13. The hook reads only the plan and the evidence; it exits 0 when it cannot (never block on a hook bug).

### Mandatory text (E22)

14. `docs-rules.json` is a list of `{ file, mustContain: [<text>…] }`; `docs:check` fails naming the file and each
    missing text.
15. The same check runs for SAF's own rule: every agent file keeps the completion-contract sentence of
    [agent-instructions.md](agent-instructions.md) rule 10 (a line of `AGENT_REQUIRED_TEXT` in `docs.mjs`).

### Text that must not come back (T-M11-06, review backlog B-189, B-225)

Reviews keep finding a number from a code data table written out in a doc (`LINK_LIMIT`'s value in
`docs/extensions.md`, the `TASTE_LIMITS` range in `docs/ai-sdlc.md`, `docs/card-lifecycle.md` and `docs/roles.md`).
Once fixed, nothing stops the same words from coming back.

16. A `docs-rules.json` entry may set `mustNotContain: [<text>…]` beside or instead of `mustContain` (at least one of
    the two, each a non-empty list; the same `DOCS_RULE_LIMITS` per list). `docs:check` fails naming the file and
    each listed text the file contains, compared as rule 14 compares (line ends as `\n`). An entry with neither list,
    or with an empty one, is one schema issue naming the entry, as any invalid file is.

## 3. Data

- `EXTENSION_DIR`, `workflow.editGuard`: `kit/tools-saf/lib/config.mjs`, schema · schemas of the two files:
  `kit/tools-saf/schema/` · Bash split and project rules: `kit/tools-saf/lib/mergelock.mjs` (or a new `bashguard.mjs`)
  · `pre-edit`: `kit/tools-saf/lib/editguard.mjs` (new) · hooks: `HOOKS`, `UPGRADE_HOOKS` in
  `kit/tools-saf/lib/generate.mjs` · `docs:check`: `kit/tools-saf/lib/docs.mjs`

## 4. Edge cases and errors

- A pattern that is not a valid regular expression → that rule is skipped with one stderr line; the others apply.
- `tools/saf-local/` in a lane worktree is the branch's copy (it is tracked like any project file).

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| EXT-AC-01 | a project with `tools/saf-local/bash-rules.json` and `docs-rules.json` | `saf upgrade`; setup re-run with adopt; `saf:refresh`-style re-render | both files byte-equal; not in the manifest | unit |
| EXT-AC-02 | a rule `{ id: "no-force", pattern: "git push .*--force" }`, no lock | hook input `git push --force origin x`; `git push origin x` | exit 2 `no-force: …`; exit 0 | unit |
| EXT-AC-03 | held lock, inputs `(cd other && git pull); git commit -m x` in the main folder; `cd -; git commit -m x`; `bash -c "git commit -m x"`; `git add .` | `saf hook pre-bash` | exit 2 for each | unit |
| EXT-AC-04 | an invalid `bash-rules.json`; a rule with a broken pattern | the hook | exit 0 with one stderr line naming the file / rule; valid rules still apply | unit |
| EXT-AC-05 | a lane worktree with card touch `src/a/**`, dont_touch `src/a/gen/**` | `pre-edit` input for `src/b.js`, `src/a/gen/x.js`, `src/a/ok.js`, `docs/plan/friction.md` | exit 2, 2, 0, 0 | unit |
| EXT-AC-06 | the main folder, a main-folder card in progress, an edit outside its touch | `pre-edit` with `editGuard` `warn` / `strict` / `off` | exit 0 with a stderr line / exit 2 / exit 0 silent | unit |
| EXT-AC-07 | a temporary project | setup, then upgrade | both `PreToolUse` hooks once each, other hooks unchanged | unit |
| EXT-AC-08 | `docs-rules.json` asking `CLAUDE.md` to contain "never force-push"; the text removed | `docs:check` | fails naming `CLAUDE.md` and the text | unit |
| EXT-AC-10 | a lane worktree with a card in progress | `pre-edit` input for `docs/plan/evidence/reviews/T-M1-01.json`, `docs/plan/evidence/approvals/M1.json`, `docs/plan/evidence/T-M1-01.json`, the card's own file; the same inputs with the hook started from the main folder and absolute lane paths; the same after the card's evidence says `done` | exit 2 for each | unit |
| EXT-AC-09 | an agent file without the completion-contract sentence | `docs:check` | fails naming the agent file | unit |
| EXT-AC-11 | `docs-rules.json` with `{ "file": "docs/a.md", "mustNotContain": ["more than 40 links"] }` and `{ "file": "docs/b.md", "mustContain": ["keep"], "mustNotContain": ["two or three"] }`; `docs/a.md` holding the phrase with a CRLF line end inside the file, `docs/b.md` holding both texts; then both phrases removed; then an entry with neither list | `docs:check` | first: fails naming `docs/a.md` with its text and `docs/b.md` with `two or three`, nothing about `keep`; second: passes; third: one issue naming `tools/saf-local/docs-rules.json` and the entry | unit |

EXT-AC-11 fails on the code before T-M11-06: the schema refuses `mustNotContain` and requires `mustContain`.

EXT-AC-01 to EXT-AC-10 failed on the code before their cards: no extension folder is read, the Bash hook only knows the merge lock and misses the
B-185/B-187 cases, there is no `pre-edit` hook and `docs:check` has no mandatory-text check.

## 6. Out of scope

- Verify steps run from the extension folder (projects already add "Done when" commands and `workflow.lintRequires`)
- Running project code from the extension folder: SAF reads its JSON files and never runs anything in it (D-013's rule
  "nothing from a pack is ever run" holds for project files too)
