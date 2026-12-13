# Spec — the UX/UI loop: mocks before the build, a UX review after it

Decisions: [D-031](../DECISIONS.md) (M6 scope), [D-032](../DECISIONS.md) (role name), [D-033](../DECISIONS.md)
(screenshots), [D-034](../DECISIONS.md) (where design files live) — all proposed; the cards follow the recommended
option until the owner answers. Cards: T-M6-04 (rules 9–13, review page; UXL-AC-07 … 09) · T-M6-05 (rule 1 for the
producer, rules 2, 5–8; UXL-AC-02 … 06) · T-M6-06 (rule 1 for the reviewer, rules 3–4, 14–18; UXL-AC-01, 10 … 12). Research: [M6 research note](../plan/notes/M6-research.md) §3
and §5.1. Builds on taste cards and the review stop rule ([review-stop.md](review-stop.md), D-025), owner approvals
([owner-approvals.md](owner-approvals.md), D-024), review rounds ([review-rounds.md](review-rounds.md)) and the
companion tools ([companion-tools.md](companion-tools.md), D-029).

## 1. Purpose

Today no SAF role makes a screen before it is built, and no role reviews a screen against usability heuristics,
accessibility or the design tokens — the builder's own screenshots are the only look the owner gets, and they come
after the code. With this spec a `uxui-producer` makes two or three HTML mock options of a screen, with screenshots
when the project has Playwright; a `ux-reviewer` scores them (and later the built screen) on one short page; the owner
picks an option, and the pick is pinned by hash. Everything works without an API key and without new dependencies.

## 2. Rules

### Roles

1. `ROLE_LIBRARY` gains two optional roles (not core): `uxui-producer` (builder tier, main lane, tools Read, Grep,
   Glob, Write, Edit, Bash) and `ux-reviewer` (planner tier, main lane, tools Read, Grep, Glob, Write, Bash). Each has
   an agent template in `kit/tools-saf/templates/agents/` and an `extra-roles` explanation in `choices.mjs` (en, th)
   with the four parts every option has ([setup-choices.md](setup-choices.md)). Projects that do not enable them get
   no new file.
2. The `uxui-producer` template says, as rules the agent follows:
   - it works only on a card whose `touch` is its card's folder under `DESIGN_DIRS.mocks` (it never edits product code)
   - it makes between `TASTE_LIMITS.min` and `TASTE_LIMITS.max` options, each one self-contained `index.html`, using the
     project's token file (when one exists) and real copy in every UI language of the project, showing the five states
     of the `ui-frontend` skill (loading · empty · error · success · disabled)
   - it writes `brief.md` with the headings of `MOCK_BRIEF_HEADINGS`
   - it runs `task:mocks <card> --shots` and puts its output in the report
   - it never changes a file of an option the owner picked (an approved file stops the card — D-024)
   - an image model is an optional companion: the person keeps the key in an untracked env file, the agent never asks
     for, reads or prints a key, and the mock never depends on a generated image
   - when the `impeccable` skill is available it uses it to critique its own options before the report
3. The `ux-reviewer` template says: it never edits product code or mocks; it writes only its review file under
   `DESIGN_DIRS.reviews`; it scores every axis of `REVIEW_PAGES.ux` with the pass rule of §3; it uses
   `@axe-core/playwright` only when the project has it installed, otherwise it walks the manual accessibility items and
   says so; it runs `task:page` on its file and reports the verdict, and the main session records the round with
   `task:review <id> pass|fail --axis ux --page <file>` (as it does for a spec review); non-blocking findings go to the review backlog; it works in a context separate from the producer and the
   builder of the card.
4. The implementer template and the `ui-frontend` skill say: when the owner picked a mock for the screen, the picked
   option outranks the prose of the spec on look; a difference the builder could not avoid is named in the report.

### Mocks

5. `task:mocks <card>` reads `DESIGN_DIRS.mocks/<card>/`: each sub-folder is one option. It reports, one line each,
   and exits 1 when any holds: no folder · fewer than `TASTE_LIMITS.min` or more than `TASTE_LIMITS.max` options · an
   option without a non-empty `index.html` · no `brief.md` · a heading of `MOCK_BRIEF_HEADINGS` missing from it.
   Otherwise it prints the options and the owner's pick command
   (`task:approve <card> --pick <option> --files <every file of that option> --said "…"`) and exits 0.
6. A mock file that contains `http://` or `https://` gets one warning line naming the file ("screenshots block the
   network; this will not load"); it is not an error.
7. `task:mocks <card> --shots` first does rule 5 (no shots when it fails). It looks for Playwright **only in the
   project** (the module `playwright` or `@playwright/test`, resolved from the project's own `package.json`); SAF never
   installs or fetches it. When found: for each option and each width of `MOCK_VIEWPORTS` it opens the option's
   `index.html` from disk and writes a full-page PNG `<option>/<width>.png`; every request whose URL is not a `file:`
   URL inside the project is aborted. When not found: it prints "HTML only — Playwright is not installed in this
   project; open index.html to see the mock" and exits 0 with no PNG written.
8. When Playwright is found but the browser does not start, `--shots` exits 1 with the reason and says that the
   project installs browsers with its own Playwright command; no PNG of that run is left behind. `task:mocks` writes
   nothing but those PNG files, never commits, and runs in a lane worktree as well as in the main folder.

### Review page

9. A review file is `DESIGN_DIRS.reviews/<card>.md` with front matter `card` (an id of the plan), `kind` (a key of
   `REVIEW_PAGES`), `subject` (`mock` or `build`) and `verdict` (`pass` or `fail`), and three sections: `## Axes` — a
   table with one row per axis of the kind, in the table's order: axis · `pass` or `fail` · short words; `## Images` —
   list items `<path> — <caption>`; `## Findings` — list items `severity <n> · <text>` (`n` from 0 to
   `REVIEW_PAGES.<kind>.maxSeverity`), or none.
10. `task:page <file>` refuses, one line per problem, exit 1, nothing written: an unknown card or kind · a missing,
    extra or repeated axis · a result other than pass or fail · more than `PAGE_LIMITS.words` words in a cell · an
    image path that is absolute, has a scheme (`http:`, `data:`, `file:` …), leaves the project or names no file · a
    severity out of range · a `verdict` that differs from the computed verdict of rule 11.
11. The computed verdict is `fail` when any axis is `fail` or any finding has severity
    `REVIEW_PAGES.<kind>.blocking` or higher; otherwise `pass`.
12. A valid file → `task:page` writes `<file without .md>.html` beside it: one self-contained file in the document
    language, no script, a CSP meta that allows no script and no network fetch, every value from the file escaped (the
    `esc` of `viewer.mjs`); the verdict first, then the axes table, then the images side by side grouped by caption
    (relative `src` only), then the findings. The same file gives the same bytes.
13. The page is generic: a review kind is one entry of `REVIEW_PAGES` (its axes with their labels in every document
    language, `blocking`, `maxSeverity`); no code outside the table names a kind. M7 adds `art` by adding an entry.

### The `ux` review axis

14. `task:review <id> pass|fail` takes `--axis <axis>` (a key of `REVIEW_AXES`: `spec` · `ux`; default `spec`) and
    `--page <file>`. Each new round stores `axis`; a round written before this card has none and reads as `spec`.
15. `--page` must name an existing review file whose `card` is `<id>` and whose computed verdict equals the result
    (`pass` with a passing page, `fail` with a failing one); the round stores its path. Otherwise refused, nothing
    written.
16. `REVIEW_KINDS` gains `ux` ("the UX review found a problem: heuristics, accessibility, tokens, states or the picked
    mock"). A fail with `--axis ux` needs at least one kind, as every fail does.
17. The review stop rule counts failed rounds of every axis together (`REVIEW_STOP` unchanged): a spec fail and a UX
    fail hold the card.
18. `task:review <id>` (no result) and the report's review rounds show the axis of each round, and the page path when
    there is one. `docs/roles.md` has a row per new role; `docs/card-lifecycle.md` has a section "UX/UI loop" with the
    loop: producer → `ux-reviewer` on the mocks → owner pick → build → verify → spec review + UX review → owner gate.

## 3. Data

- `DESIGN_DIRS` (`mocks`: `docs/design/mocks`, `reviews`: `docs/design/reviews` — D-034), `MOCK_VIEWPORTS`,
  `MOCK_BRIEF_HEADINGS`: `kit/tools-saf/lib/design.mjs`
- `REVIEW_PAGES` (kind `ux`: axes `heuristics` · `accessibility` · `design-system` · `states` · `pick-match`, the pass
  rule of each in its label), `PAGE_LIMITS`: `kit/tools-saf/lib/design.mjs`
- `REVIEW_AXES`, `REVIEW_KINDS`, `TASTE_LIMITS`, `REVIEW_STOP`: `kit/tools-saf/lib/reviews.mjs`
- Roles: `ROLE_LIBRARY` in `kit/tools-saf/lib/config.mjs` · templates `kit/tools-saf/templates/agents/uxui-producer.md`,
  `ux-reviewer.md` · explanations `choices.mjs`
- Scripts `task:mocks`, `task:page`: `ENGINE_SCRIPTS` in `config.mjs`

The pass rules of the `ux` axes (from the research note §5.1): heuristics — no problem of severity 3 on the NN/g
0–3 scale · accessibility — no axe violation at the WCAG A/AA tags, and the manual items (focus visible and not
hidden, targets at least 24 × 24 CSS px, keyboard path, contrast) checked · design system — no raw colour or size value
in new code or mock where a token exists · states — all five shown · pick-match — the build follows the picked option
or the page names the difference (a mock review writes "no pick yet").

## 4. Edge cases and errors

- A card folder with option folders but no `brief.md` → rule 5 error; `--shots` takes no screenshot.
- Playwright present, `index.html` loads a missing local file → the screenshot is taken as it renders; the review sees
  it.
- A review file for a card that has not started → `task:page` still renders it (a mock review happens before the
  build card starts); `task:review --page` needs a started card as today.
- The owner picks an option and a later card changes one of its files → the approval check of D-024 stops that card.
- A project with `stack.packageManager: "none"` → the commands run through `node tools/saf/bin/saf.mjs` as every other.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| UXL-AC-01 | a temporary project with `roles.enabled` holding `uxui-producer` and `ux-reviewer` | setup | `.claude/agents/uxui-producer.md` and `ux-reviewer.md` exist and hold the rules of rules 2 and 3 (mocks folder only, option count, brief headings, `--shots`, approved option, no key; read-only, review file only, axe when installed, `task:page`, `--axis ux --page`); `saf choices` prints an explanation for each in en and th | unit |
| UXL-AC-02 | mock folders with two valid options; then one option; four options; an option without `index.html`; no `brief.md`; a brief missing one heading | `task:mocks <card>` | exit 0 with both options and the pick command; then exit 1 naming each problem | unit |
| UXL-AC-03 | a valid set whose option `b` links `https://cdn.example/x.css` | `task:mocks <card>` | exit 0 and one warning line naming `b/index.html` | unit |
| UXL-AC-04 | a valid set in a project without Playwright | `task:mocks <card> --shots` | exit 0, the "HTML only" line, no PNG anywhere | unit |
| UXL-AC-05 | a valid set of two options in a project whose `node_modules/playwright` is a test stub that records pages, routes and screenshots | `task:mocks <card> --shots` | one PNG per option and width of `MOCK_VIEWPORTS`; the stub saw every non-`file:` request aborted; nothing else written | unit |
| UXL-AC-06 | the same stub whose browser launch throws | `task:mocks <card> --shots` | exit 1 with the reason and the install hint; no PNG left | unit |
| UXL-AC-07 | a valid `ux` review file with a `<script>` in a short-words cell and two images | `task:page <file>` twice | one `.html` with the text escaped, no `<script` tag, a CSP meta, images by relative path side by side; both runs give the same bytes | unit |
| UXL-AC-08 | review files with: an unknown kind · a missing axis · an extra axis · an image `https://x/y.png` · an image `../../outside.png` · a cell over `PAGE_LIMITS.words` · severity out of range · `verdict: pass` with an axis `fail` | `task:page <file>` | exit 1 naming each problem; no `.html` written | unit |
| UXL-AC-09 | `REVIEW_PAGES` with an extra kind injected by the test | render a file of that kind | a page with that kind's axes and labels, with no change to any other code | unit |
| UXL-AC-10 | a verified card; a passing review file for it | `task:review <id> pass --axis ux --page <file>`, then `task:review <id>` | the round stores `axis: ux` and the page path; the listing shows `ux` and the path; an older round without `axis` lists as `spec` | integration |
| UXL-AC-11 | the same card and a failing review file | `task:review <id> pass --axis ux --page <file>`; `--axis design`; `--page` of another card's file | each refused, nothing written | integration |
| UXL-AC-12 | a verified card with one failed `spec` round | `task:review <id> fail --axis ux --kind ux` | the card is held (two failed rounds across axes) | integration |

UXL-AC-09 fails before T-M6-04 because there is no `REVIEW_PAGES` table or `task:page`; every row fails on today's code
because none of `task:mocks`, `task:page`, the two roles or `--axis` exist (today `--axis` is refused as an unknown
option).

## 6. Out of scope

- Generated images, the image ledger and the art review kind — M7 (it adds `art` to `REVIEW_PAGES`)
- Installing Playwright, axe or any browser; calling an image model; storing any key
- Design tools with accounts (Figma Make, v0, Stitch) — the docs may name them as companions, SAF does not call them
- A UX review that blocks `task:merge` by itself — the milestone gate and the main session decide, as for spec reviews
