# Spec — adopting SAF keeps the project's rules, and a look-alike tool has a way in

Decisions: [D-039](../DECISIONS.md) (awaiting owner — rules 1–6 follow its recommended option (a) until the owner
answers; card T-M7-08 holds an owner question). Cards: T-M7-08 (rules 1–6) · T-M7-09 (rules 7–13). Field feedback
([December 2026](../plan/feedback/field-2026-12.md)): E29 (rules 1–6), E14 and E30 (rules 7–13). Builds on
[setup-rerun.md](setup-rerun.md) (first-run adopt, rule 37, D-019) and [upgrade-scripts.md](upgrade-scripts.md) (D-010:
existing scripts are never changed).

## 1. Purpose

On a first run with adopt on, setup moves an existing `CLAUDE.md` and `docs/DECISIONS.md` to `docs/archive/pre-saf/`.
SAF's own precedence says the archive is never a source of truth, so every rule the project had is silently dropped
(E29). And a project that runs its own look-alike workflow tool (same `task:*` script names, its own cards and
evidence) has no documented way in: `saf upgrade` says "run init first", the old scripts keep running the old tool, and
nothing says which old cards and evidence SAF can read (E14, E30). After this spec the project's rules stay binding in
a place every session loads, and a migration has one checked path.

## 2. Rules

### The project's rules stay binding (option (a) of D-039)

1. First run, adopt on, an existing `docs/DECISIONS.md` that SAF did not write: it is **kept where it is**. SAF's setup
   rows (`D-001` … of the template) are appended under a heading from the text table (`SAF setup decisions`) with ids
   continuing after the highest id already in the file; the existing rows and the file's other text are unchanged
   byte for byte. When the file has no decision table SAF can read, the SAF rows go in a new table under that heading.
2. First run, adopt on, an existing `CLAUDE.md` that SAF did not write: it is moved to `docs/project-rules.md` (not to
   the archive; the first free name `docs/project-rules.<n>.md` when that exists). The generated `CLAUDE.md` imports it
   (`@docs/project-rules.md`, a Claude Code import, so every session loads it) under a heading from the text table
   ("Project rules from before SAF — binding"), and `docs/INDEX.md` gets one row pointing to it.
3. The generated `docs/DECISIONS.md` precedence section (or, for a kept file, one appended row with status
   `decided (setup)`) says that `docs/project-rules.md` is binding at the level of `docs/DECISIONS.md` decided rows.
4. `setup --dry-run [--diff]` lists both actions as `keep` / `move` with the reason in one line each; nothing about
   them is archived.
5. A re-run (manifest exists) treats `docs/project-rules.md` as a living file ([setup-rerun.md](setup-rerun.md)
   `LIVING_FILES`): never archived or replaced.
6. Adopt off: neither file is touched (today); the dry run says the rules stay where they are and are not imported.

### From a look-alike tool (E14, E30)

7. `saf upgrade` in a folder with no `tools/saf/` exits 1 with the three steps of the move (`init`, then
   `setup --answers <file> --dry-run --diff`, then setup) and the path of `docs/migrate.md`, instead of only "run init
   first".
8. The setup dry run lists every `package.json` script whose name is a key of `ENGINE_SCRIPTS` and whose command does
   not run SAF's engine (`tools/saf/bin/saf.mjs`) as `kept — runs another tool: <command>`.
9. `setup --repoint-scripts` (explicit, never the default, also accepted by the dry run) replaces exactly those
   scripts with SAF's commands; every other script stays byte for byte (D-010). Without the flag they stay and setup's
   last lines name them and the flag.
10. After setup, `npm run task:state -- --check` and `npm run task:lint` judge the old cards: a card or milestone file
    SAF cannot read is a plan issue that names the file and the missing field (today's checks; nothing new is built).
11. Evidence written by another tool is never converted: SAF evidence is a record of a real SAF run. Setup moves files
    of `docs/plan/evidence/` that are not in SAF's shape (the plan's evidence-shape check) to
    `docs/archive/pre-saf/evidence/` and lists them (the one exception to [setup-rerun.md](setup-rerun.md) rule 37,
    and only with adopt on); the guide says how to record the old done work instead —
    `done_before_cards` of the milestone with its commits (the existing legacy form).
12. `docs/migrate.md` (new, user docs, shipped) walks the move: what `init` and setup write, keep and move, the
    `--repoint-scripts` flag, `task:state --check` and `task:lint` on the old plan, `done_before_cards` for old done
    work, and that the old tool's folder can be deleted once `task:state --check` passes. `README.md` links it.
13. `docs/install.md` and the setup skill name the guide in one line.

## 3. Data

- Adopt, the archive, living files, the dry run: `kit/tools-saf/lib/generate.mjs` · headings: `kit/tools-saf/lib/text.mjs`
- `ENGINE_SCRIPTS`: `kit/tools-saf/lib/config.mjs` · upgrade: `kit/tools-saf/bin/saf.mjs` and `src/`
- evidence shape: `kit/tools-saf/lib/plan.mjs`

## 4. Edge cases and errors

- `CLAUDE.md` is a symlink or unreadable → setup stops before writing, naming the file (as rule 37's unreadable case).
- `docs/project-rules.md` already exists and was written by the project → the old `CLAUDE.md` goes to
  `docs/project-rules.1.md` and both are imported.
- `docs/DECISIONS.md` ids are not `D-<n>` → SAF's rows start at `D-001` under their own heading; the dry run says
  the ids could not be continued.
- A script named like an engine script that already runs SAF's engine (an older SAF) → not listed by rule 8.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| ADOPT-AC-01 | a project with its own `docs/DECISIONS.md` (rows `D-001`–`D-004`, other text), no manifest, adopt on | `generate` | the file keeps its bytes up to the end of the old content; SAF's rows follow under the heading with ids from `D-005`; nothing under `docs/archive/pre-saf/` | unit |
| ADOPT-AC-02 | a project with its own `CLAUDE.md` | `generate` | it is now `docs/project-rules.md` with the same bytes; the new `CLAUDE.md` holds `@docs/project-rules.md` under the heading; `docs/INDEX.md` has the row | unit |
| ADOPT-AC-03 | the same, and an existing `docs/project-rules.md` | `generate` | old `CLAUDE.md` → `docs/project-rules.1.md`; both imported | unit |
| ADOPT-AC-04 | the projects of AC-01/02 | `setup --dry-run` | `keep docs/DECISIONS.md` and `move CLAUDE.md → docs/project-rules.md` lines, each with its reason; nothing written | unit |
| ADOPT-AC-05 | a re-run after AC-02 with an edited `docs/project-rules.md` | `generate` | the file is kept (living file) | unit |
| ADOPT-AC-06 | a folder without `tools/saf/` | `saf upgrade` | exit 1 naming `init`, `setup --answers … --dry-run --diff` and `docs/migrate.md` | unit |
| ADOPT-AC-07 | `package.json` with `"task:verify": "node tools/workflow/verify.js"` and `"build": "tsc"` | `setup --dry-run`; setup; setup `--repoint-scripts` | listed as kept — runs another tool; unchanged without the flag; with it `task:verify` runs SAF's engine and `build` is byte-equal | unit |
| ADOPT-AC-08 | `docs/plan/evidence/T-M1-01.json` in another tool's shape | setup | moved to `docs/archive/pre-saf/evidence/` and listed; a SAF-shaped evidence file stays | unit |
| ADOPT-AC-09 | `docs/migrate.md`, `README.md`, `docs/install.md`, the setup skill | the docs test runs | the guide names `--repoint-scripts`, `task:state -- --check`, `task:lint` and `done_before_cards`; the others link it | unit |

Every row fails on today's code: adopt archives both files, upgrade prints only "run init first", there is no
`--repoint-scripts` and no guide.

## 6. Out of scope

- Converting another tool's evidence or cards (rule 11)
- Options (b) and (c) of D-039 unless the owner picks one — then T-M7-08 follows the pick and this section changes
- Merging the old `CLAUDE.md` text into the generated one line by line
