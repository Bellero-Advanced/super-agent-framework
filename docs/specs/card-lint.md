# Spec — card lint (static checks of a card before it starts)

Decision: [D-027](../DECISIONS.md) (proposed — brief idea 7 with the GPS Thailand rules `pipe`, `pipe-early-close`
and `touch-tests`, and friction F-010, F-015; its recommended defaults are what the card builds unless the owner says
otherwise). Card: T-M5-09. Complements [designer-prerun.md](designer-prerun.md), which runs the commands; lint only
reads files.

## 1. Purpose

Six M3 cards bounced or blocked because the card itself was wrong: a test that pins the changed list was missing from
`touch` (F-015), a `node --test a b` command hid a missing new file (F-010), a spec amended mid-card was outside
`touch` (F-012). AEGIZOR and GPS Thailand caught this class of mistake with a static card lint before start. SAF gets
`task:lint`: it reads the card, the files it names and the plan, reports errors and warnings, and `task:start` refuses
a card with an error. The designer runs it before the hand-over.

## 2. Rules

### The command

1. `task:lint [<id>…]` lints the named cards; with no id, every card without evidence in the active milestone and in
   every planned milestone. One line per finding: `<id> <error|warn> <rule>: <message>`; a last line
   `<n> cards · <e> errors · <w> warnings`. Exit 1 when any error, 0 otherwise (warnings never fail). Read only.
2. The rules are the keys of `LINT_RULES` (`kit/tools-saf/lib/lint.mjs`), each with its level; rules 3–11 below
   define them. A rule finds nothing when the files it needs are absent (for example no backlog file).

### Rules

3. `dont-touch-shadow` (error): a `touch` entry that a `dont_touch` entry fully covers — the same pattern, a literal
   path the `dont_touch` glob matches, or a glob whose fixed prefix lies inside a `dont_touch` folder glob. Message
   names both entries.
4. `script-missing` (error): a "Done when" command that runs a package script (`npm run <s>`, `npm test`, `pnpm <s>`,
   `yarn <s>`, `bun run <s>`, matching `stack.packageManager`) whose script is not in `package.json`. When
   `package.json` is in `touch` the finding is `script-new` (warn) instead — the card may add it.
5. `file-missing` (error): a command `node <file>` or `node --test <file>…` names a file that does not exist and is
   matched by no `touch` entry.
6. `test-alone` (error, F-010): a `node --test` command that names two or more files, at least one of which does not
   exist yet — `node --test` exits 0 when some named files are missing, so a new test file needs its own command.
7. `pipe` (error, GPS `pipe` and `pipe-early-close`): a command with a `|` outside quotes that is not part of `||` —
   the exit code is the last command's, so a failure on the left is hidden (and `| head` can close the pipe early).
8. `spec-missing` (error): a `spec:` entry that is not an existing file. `scenario-unknown` (error): a `scenarios:` id
   that appears in the acceptance table of none of the card's `spec:` files. `scenario-no-spec` (warn): a card with
   `scenarios:` but no `spec:` (the ids cannot be checked).
9. `touch-tests` (warn, F-015): test files of the project (`commands.testFiles` globs, else `test/**` and
   `**/*.test.*`) that are not in `touch` and whose text contains the file name of a non-test file in `touch` —
   listed together: `these tests read files this card changes — add them to touch if the change breaks them: …`.
   At most `LINT_LIMITS.listed` names, then `and <n> more`.
10. `backlog-open` (warn): an open review-backlog row ([review-backlog.md](review-backlog.md)) on a file in `touch`
    whose id the card text does not mention.
11. `approved-file` (warn): a file in `touch` with a current owner approval
    ([owner-approvals.md](owner-approvals.md) rule 7) — `changing it needs a new owner approval`.

### Silencing and start

12. A "Done when" item may end with `— lint ok: <rule>: <reason>` after the backticked command; that finding of that
    rule for that command is not reported. Any other rule still is. A mark naming an unknown rule is itself an error
    (`lint-mark`).
13. `task:start <id>` runs the lint for that card first: errors → refused (exit 1, the findings printed, nothing
    written); warnings → printed, the card starts.
14. The generated `/saf-plan` command (step 3) and the designer agent template: run `task:lint` on the new cards and fix
    every error before the hand-over; read the warnings. `docs/card-lifecycle.md` has a section "Card lint"; the CLAUDE
    templates list `task:lint` in Commands.

### Docs and test helpers that name a touched file (T-M11-05, friction F-015, F-030, field feedback G6)

Cards kept missing the docs and the shared test helpers that describe or read what they change — a new config leaf
needs `docs/config-reference.md`, a renamed command needs the agent docs, a changed helper shape breaks
`test/helpers.mjs` — and the builder learned it only when `task:verify` refused a file outside `touch` (T-M3-18,
T-M6-07, T-M6-11). Rule 9 finds test files only.

Why a lint warning and not a new command: the designer already runs `task:lint` on every new card before the
hand-over (rule 14) and `task:start` runs it again (rule 13), so the list appears where the decision to widen `touch`
is made, at no new step to remember. A separate command would repeat rule 9's search and be skipped exactly when it is
needed. The warning reads the same files rule 9 reads and runs nothing.

15. `touch-docs` (warn): files of the project that are not in `touch` or `dont_touch`, whose text contains the file
    name of a non-test file in `touch` (the same name matching and `LINT_COMMON_NAMES` exclusion as rule 9, glob
    entries skipped), and that are either
    - a Markdown file (`*.md`) outside `LINT_DOC_SKIP` (`kit/tools-saf/lib/lint.mjs`: the plan folder, the archive,
      the specs and `CHANGELOG.md` — the designer owns the first three, the card already edits the last), or
    - a test helper: a file under the test globs of rule 9 that is not itself a test file.
    Listed together in file order, agent-loaded docs first (`isAgentLoaded` in `kit/tools-saf/lib/docs.mjs`:
    `CLAUDE.md`, `.claude/rules|agents|commands/`, `docs/INDEX.md`):
    `these docs and test helpers name files this card changes — add them to touch if the change makes them wrong: …`,
    at most `LINT_LIMITS.listed` names, then `and <n> more`.
16. `touch-docs` never changes what rule 9 lists, and `task:verify --quick` (fix-rounds rule 1) still runs only the
    files of rule 9. `touch-docs` joins `LINT_SILENCEABLE` (`kit/tools-saf/lib/lint.mjs`), so a
    `— lint ok: touch-docs: <reason>` mark after any "Done when" command silences it for the card — a doc that is
    named but stays right is common, unlike a test that reads a changed file (`touch-tests` stays not silenceable).
17. The designer template (`kit/tools-saf/templates/agents/designer.md`, step "Before a card is handed over") and
    `docs/card-lifecycle.md` "Card lint" name `touch-docs` beside `touch-tests`: a doc or helper it lists goes in
    `touch` when the card's change makes its text or code wrong.

## 3. Data

- `LINT_RULES`, `LINT_LIMITS`, `lintCard(plan, card, io)`, `lintPlan(plan, ids)`, `unquotedPipe(cmd)`:
  `kit/tools-saf/lib/lint.mjs`
- Start refusal: `task.mjs` · CLI: `saf.mjs` · script `task:lint`: `ENGINE_SCRIPTS` in `config.mjs` · text: `text.mjs`

## 4. Edge cases and errors

- Shell quoting: single and double quotes and backslash escapes are honoured when looking for `|` (a `|` inside
  `node -e "…"` is not a pipe). A command the parser cannot read (an unclosed quote) → `pipe` reports
  `cannot read the quoting`.
- A command that is not a package script, `node` or `node --test` (for example `git diff --quiet`) is not checked by
  rules 4–6.
- Globs in `touch` count as matching a missing file when the file's path matches the glob.
- Plan issues (`task:state --check`) stay separate: lint never repeats a plan issue and runs only on a valid plan.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| LINT-AC-01 | cards with touch `kit/x.mjs` + dont_touch `kit/**`; touch `src/a/**` + dont_touch `src/**`; touch `src/a.mjs` + dont_touch `src/b.mjs` | `task:lint` | `dont-touch-shadow` error for the first two, nothing for the third; exit 1 | unit |
| LINT-AC-02 | Done when `npm run nope` (package.json not in touch) · `npm run nope` (package.json in touch) · `node scripts/missing.mjs` (not in touch) · `node --test test/new.test.mjs` (missing, in touch) | `task:lint` | `script-missing` error · `script-new` warn · `file-missing` error · nothing | unit |
| LINT-AC-03 | `node --test test/old.test.mjs test/new.test.mjs` with only the old file present | `task:lint` | `test-alone` error naming `test/new.test.mjs` | unit |
| LINT-AC-04 | `npm test \| tail -5` · `node -e "a\|\|b"` · `node -e "x \| y"` · `a \|\| b` · `echo "unclosed` | `task:lint` | `pipe` error · nothing · nothing · nothing · `pipe` error "cannot read the quoting" | unit |
| LINT-AC-05 | a card naming a missing spec; one naming `FOO-AC-99` absent from its spec; one with scenarios and no `spec:` | `task:lint` | `spec-missing` and `scenario-unknown` errors; `scenario-no-spec` warn | unit |
| LINT-AC-06 | touch `lib/thing.mjs`; `test/thing.test.mjs` imports `thing.mjs` and is not in touch | `task:lint` | `touch-tests` warn listing `test/thing.test.mjs`; exit 0 | unit |
| LINT-AC-07 | an open backlog row on a touched file not named in the card; an approved touched file | `task:lint` | `backlog-open` and `approved-file` warns; exit 0 | unit |
| LINT-AC-08 | a card with a `pipe` error; then the item marked `— lint ok: pipe: tail only trims output`; then marked `— lint ok: piep: x` | `task:start` / `task:lint` | start refused with the finding, no evidence written · lint clean and start works · `lint-mark` error | integration |
| LINT-AC-09 | a plan with a done card holding an error, an active milestone's card without evidence and a planned milestone's card | `task:lint` (no id) | lints the last two only | unit |
| LINT-AC-10 | touch `lib/thing.mjs`; `CLAUDE.md` and `docs/guide.md` mention `thing.mjs`; `docs/plan/notes/x.md`, `docs/specs/thing.md`, `CHANGELOG.md` and `docs/other.md` (in `dont_touch`) mention it too; `test/helpers.mjs` imports `../lib/thing.mjs`; `test/thing.test.mjs` imports it | `task:lint` | one `touch-docs` warn listing `CLAUDE.md`, `docs/guide.md`, `test/helpers.mjs` in that order and nothing else; the `touch-tests` warn lists only `test/thing.test.mjs`; exit 0 | unit |
| LINT-AC-11 | the card of LINT-AC-10 with eleven more docs naming `thing.mjs`; then with `— lint ok: touch-docs: wording only` after a "Done when" command | `task:lint` | the warn lists `LINT_LIMITS.listed` names then `and <n> more`; with the mark no `touch-docs` finding | unit |

LINT-AC-10 and LINT-AC-11 fail on the code before T-M11-05: no rule lists docs or helpers.

LINT-AC-01 to LINT-AC-09 fail on the code before T-M5-09: `task:lint` does not exist and `task:start` runs no lint.

## 6. Out of scope

- Running commands (that is `task:prerun`); checking that a test really tests the scenario
- Rules for other languages' test runners (pytest, go test) — a later card adds rows to `LINT_RULES`
- The `live-order` rule ([standing-orders.md](standing-orders.md), T-M5-10 adds it)
