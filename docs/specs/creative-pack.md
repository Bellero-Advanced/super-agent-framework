# Spec — the creative pack: briefs, an image ledger with a budget, and the art review page

Decisions: [D-013](../DECISIONS.md) (pack trust model), [D-032](../DECISIONS.md) (`art-reviewer` stays the name for
images), [D-033](../DECISIONS.md) (SAF never asks for, reads or stores an image API key), [D-040](../DECISIONS.md)
(proposed: packs SAF ships). Card: T-M7-23. Sources: the [M5 brief](../archive/M5-owner-brief.md) idea 12 (AEGIZOR
PD-203, GPS art reviewer), field feedback E26 (an image-mock pipeline with H1–H5 verdicts). Builds on
[ux-loop.md](ux-loop.md) (the review page, `REVIEW_PAGES`), [owner-approvals.md](owner-approvals.md) and
[skill-packs.md](skill-packs.md) rules 18–22.

## 1. Purpose

Projects that make art rebuild the same pipeline each time: a brief, a provider, a log of every generated image, a
budget, a reviewer before the owner sees anything, and a rule that approved art is never overwritten. After this spec
an `art-reviewer` role and an `art` review page come with the engine, the image ledger and its budget are checked by
`task:verify`, and the creative pack (skills only) teaches the producer and the reviewer how to work.

## 2. Rules

### Engine

1. `ROLE_LIBRARY` gets `art-reviewer` (tier planner, lane main, tools Read, Grep, Glob, Write, Bash; never edits images
   or product code; writes one review file). `art-producer` keeps its entry; its template says: reference images
   outrank documents, every generated image gets a ledger line, approved art is never overwritten, the art review
   passes before the owner sees anything, the provider key is the person's own and is never written to a file.
2. `REVIEW_PAGES` gets the `art` kind with the axes `brief`, `reference`, `quality`, `consistency`, `rights` (E26's
   H1–H5) and their labels in en and th; `task:page` renders an art review file like a UX review (no other code names
   the kind — the `design.mjs` rule).
3. New setting `workflow.images`: `{ dirs: [<globs>], ledger: <path>, budget: <n> }` (default unset → rules 4–6 are
   off). The ledger is JSON lines, append-only, one object per image: `path`, `sha256`, `card`, `brief`, `provider`
   (a name, never a key), `at`.
4. `task:verify <id>`: every changed file matching `workflow.images.dirs` needs a ledger line with its path and its
   current sha256; a missing one fails the card naming the image.
5. Budget: when the ledger lines of the card's milestone exceed `workflow.images.budget`, `task:verify` of a card that
   adds an image fails with "image budget of <M> reached (<n>)"; the owner raises the budget in `saf.config.json`.
6. `task:report <M>` and the session summary show `images: <used>/<budget>` while `workflow.images` is set.
7. Approved art: an image approved with `task:approve … --files` is protected by the existing hash check
   (owner-approvals); the art-producer template names it.

### The pack

8. `kit/tools-saf/packs/creative/` is a pack in the format of [skill-packs.md](skill-packs.md) rules 1–5 with three skills:
   `art-brief` (how to write an image brief; reference images first; sizes and states), `art-ledger` (the ledger line
   format, the budget, the shared-append setting for the ledger), `art-review` (the five axes with pass/fail examples,
   the order: art review → owner).
9. Its skills say the ledger file belongs in `workflow.sharedAppend` so cards that add images can run side by side.
10. Nothing in the pack generates an image or names a provider's endpoint; a provider is the project's companion.

## 3. Data

- `ROLE_LIBRARY`: `kit/tools-saf/lib/config.mjs` · template: `kit/tools-saf/templates/agents/art-reviewer.md` (new),
  `art-producer.md` · `REVIEW_PAGES`: `kit/tools-saf/lib/design.mjs` · ledger and budget: `kit/tools-saf/lib/images.mjs`
  (new), called from `kit/tools-saf/lib/task.mjs` · `workflow.images`: schema, `config.mjs`, `choices.mjs` · the pack:
  `kit/tools-saf/packs/creative/`

## 4. Edge cases and errors

- A ledger line that is not valid JSON → verify fails naming the line number (the ledger is evidence the card relies on).
- An image deleted by a card → no ledger line needed.
- Two cards add images at once → each appends its own lines; the union merge of shared-append keeps both.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| ART-AC-01 | `roles.enabled` with `art-reviewer` | `generate` | `.claude/agents/art-reviewer.md` from the template; the role table lists it | unit |
| ART-AC-02 | an art review file with the five axes | `task:page` | one page with the art labels in en and th, the verdict and the images | unit |
| ART-AC-03 | `workflow.images` set; a card adds `art/hero.png` with a ledger line of the right hash, then one with a wrong hash, then none | `task:verify` | pass · fail naming the image · fail naming the image | unit |
| ART-AC-04 | budget 2, two ledger lines of M1 already, a card adds a third image | `task:verify` | fail "image budget of M1 reached (2)" | unit |
| ART-AC-05 | `workflow.images` set, 1 line of 3 | `sessionContext`; `task:report` | `images: 1/3` in both | unit |
| ART-AC-06 | `kit/tools-saf/packs/creative/` | `readPack`, `packHash` | valid, three skills, only `.md` files | unit |
| ART-AC-07 | the art-producer and art-reviewer templates, the pack skills | the docs test runs | name the ledger, the budget, reference-images-first, the approval rule, the review-before-owner order, and say no key is written | unit |

Every row fails on today's code: no `art-reviewer`, no `art` kind, no `workflow.images`, no pack.

## 6. Out of scope

- Calling an image provider · storing or reading a key (D-033) · image diffing or pixel checks
