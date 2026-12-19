# Spec — source hygiene of this repository (T-M11-06)

Decision: none needed — a repository test, no product behaviour. Card: T-M11-06. Review backlog: B-073, B-252 (folded);
the open rows of the same kinds stay open with the reason in rule 3's table.

## 1. Purpose

Reviewers of this repository keep writing the same two findings by hand: a name exported by two engine modules with
different meanings (B-073: `approvalLines` in `approvals.mjs` and `task.mjs` with different signatures), and a named
import that nothing uses (B-252 and twelve more found on 2026-12-19). A machine can find both. This spec makes them a
unit test of this repository so a review round is never spent on them again.

Why a repository test and not `docs:check` or `task:lint`: both are product commands that read a user's plan and docs;
neither reads source code, and users' source is not ours to judge by these rules. The test runs in `npm test`, which
every card's "Done when" and every merge check of this repository already runs.

## 2. Rules

1. **One meaning per exported name.** No name is declared and exported (`export [async] function|const|let|class
   <name>`) by two or more modules of `kit/tools-saf/lib/`, unless the name is in the allow table
   `HYGIENE.sharedExports` in `test/unit/source-hygiene.test.mjs` with a reason for every entry. A finding names the
   export and every module that declares it. A re-export of a binding the module imported (`export { PLAN_DIR }` in
   `task.mjs`, `export { scanLines }` in `plan.mjs`, `export … from "…"`) is the same thing under the same name and
   is not counted.
2. **No unused named import.** In every `.mjs` file under `kit/`, `scripts/`, `bin/`, `src/`, `test/` and
   `packages/` (folders named `node_modules` and the installed copies `tools/saf/`, `examples/` excluded, the copies
   being equal to `kit/`), every name bound by a static `import { … } from "…"` (the local name after `as`, when
   given) appears again in the same file outside import statements as a whole word — a property access (`x.name`)
   or a spread (`...name`) counts as a use. A finding names the file and the import. Default and namespace imports
   are not checked.
3. The allow table starts with the names that are the same thing kept in two places on purpose or are already a
   separate backlog row, each with its reason: `CLOSE_STATUSES`, `countByStatus`, `DIFF_LIMITS`, `readLock`,
   `pidAlive`. `approvalLines` is not in it: `task.mjs`'s function is renamed (it formats the approved files a card
   changed) and its callers follow.
4. A test of the checker itself: given a temporary folder with two modules exporting `x` and a file importing
   `{ a, b as c }` and using only `a`, the checks report `x` with both modules and `c` in that file; with `x` in the
   allow table and `c` used, they report nothing.

## 3. Data

- `HYGIENE` (the folders of rule 2, the excluded folders, `sharedExports` with reasons): the top of
  `test/unit/source-hygiene.test.mjs` — data, not logic.

## 4. Edge cases and errors

- A name exported twice in one module is not this test's business (a syntax error already).
- Text inside comments and strings counts as a use for rule 2 (the checker reads words, it does not parse); it may miss
  an import used only in a comment — accepted, the rule is meant to catch the common case cheaply.
- A file that cannot be read fails the test naming the file.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| HYG-AC-01 | this repository | the export check of rule 1 | no finding; `approvalLines` is exported by `approvals.mjs` only; every allow-table entry has a non-empty reason and is still exported by two or more modules | unit |
| HYG-AC-02 | this repository | the import check of rule 2 | no finding | unit |
| HYG-AC-03 | the temporary folder of rule 4 | both checks, then again after the allow entry and the use are added | `x` named with both module paths and `c` named with its file; then no finding | unit |

HYG-AC-01 and HYG-AC-02 fail on the code before T-M11-06: `approvalLines` is exported by two modules besides the five
allowed names, and twelve named imports are unused (three in `kit/tools-saf/lib`, nine in `test/unit`). HYG-AC-03
fails before the card because the checker does not exist.

## 6. Out of scope

- Other duplicate code that is not an exported name (B-006, B-040, B-065, B-081, B-111) and wrong scenario ids in test
  titles (B-048, B-091, B-181, B-214, B-238): judged by meaning, not by a word match; they stay in the backlog.
- A product lint for users' source.
