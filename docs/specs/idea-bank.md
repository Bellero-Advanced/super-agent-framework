# Spec — the idea bank: ideas wait outside the plan until the owner promotes one

Decision: [D-036](../DECISIONS.md) (decided, owner order 2026-12-15: M7 and M8 are one milestone; this was M8 scope,
brief idea 8). Card: T-M7-11. Sources: the [M5 brief](../archive/M5-owner-brief.md) idea 8 (AEGIZOR PD-180 · PD-190,
GPS GD-79). Builds on the append-only files of [review-backlog.md](review-backlog.md) and
[standing-orders.md](standing-orders.md), and on the problem brief of [sdlc-artifacts.md](sdlc-artifacts.md).

## 1. Purpose

Ideas reach the plan by accident: an agent hears "it would be nice if…" and writes a card. After this spec an idea goes
to one append-only file with the same fixed criteria every time; an agent may add and reject (with a reason), and only
the owner's words move an idea into a milestone's brief.

## 2. Rules

1. `docs/plan/ideas.md` is append-only, written only by `task:idea` (like the backlog and the orders); it is in the
   built-in always-allowed list, and `task:state --check` names a broken line.
2. `task:idea add --title "<text>" --problem "<text>" --who "<text>" --signal "<text>" [--source <text>]` appends one
   line `I-<nnn> · <date> · open · <title> · problem: … · who: … · signal: … · source: …` and prints its id. The fields
   are the criteria of `IDEA_FIELDS` (`ideas.mjs`); a missing one is refused, naming it. Ids come from an exclusive
   create under a lock (as `task:friction`).
3. `task:idea reject <I-id> --why "<text>"` appends a closing line; a rejected idea is listed under "Rejected" with its
   reason and never offered again.
4. `task:idea promote <I-id> <M> --said "<owner words>"` appends a closing line naming the milestone and the owner's
   words, and adds one line to the `## Ideas promoted` section of that milestone's brief (created when missing). The
   owner's words are required and are stored as given (as `task:approve --said`); it refuses a milestone that is
   `done`.
5. `task:idea` with no argument lists open ideas, then rejected ones with reasons, then the count per status.
6. Field rules of the backlog apply: no ` · ` or line break in a field, a length cap (`IDEA_LIMITS`), secret patterns
   refused; `add`, `reject` and `promote` refuse inside a lane worktree.
7. The `/saf` command templates (en, th) route "idea …" / "ไอเดีย …" to `task:idea add` and never to a card; the
   designer template says: never write a card from an idea that is not promoted.
8. The session summary shows `Ideas: <n> open` when any is open.

## 3. Data

- `IDEA_FIELDS`, `IDEA_LIMITS`, parser, `task:idea`: `kit/tools-saf/lib/ideas.mjs` (new) · script in `ENGINE_SCRIPTS`
- always-allowed list: `alwaysAllowed` in `kit/tools-saf/lib/plan.mjs`

## 4. Edge cases and errors

- Two `add` at once → different ids (lock); a stale lock is taken over as in `friction.mjs`.
- Promote into a milestone without a brief → the brief file is not created; the command refuses and names
  `docs/plan/briefs/_template.md`.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| IDEA-AC-01 | an empty project | `task:idea add` with every field; then without `--signal` | one line `I-001 · … · open · …`; the second refused naming `signal`, nothing written | unit |
| IDEA-AC-02 | two `add` processes at once | both run | two different ids, both lines present | integration |
| IDEA-AC-03 | `I-001` open | `reject I-001 --why "no user"`; then `task:idea` | listed under Rejected with the reason; open count 0 | unit |
| IDEA-AC-04 | `I-002` open, M9 planned with a brief | `promote I-002 M9 --said "เอาอันนี้"`; then without `--said` | the closing line and the brief line hold the words; the second refused | unit |
| IDEA-AC-05 | a broken line in `ideas.md` | `task:state --check` | names the line number | unit |
| IDEA-AC-06 | a card with `touch` not naming `docs/plan/ideas.md` and the file changed | `task:verify` | the file does not count (always allowed) | unit |
| IDEA-AC-07 | the `/saf` and designer templates (en, th) | the docs test runs | `/saf` routes an idea to `task:idea add`; the designer template forbids cards from unpromoted ideas | unit |

Every row fails on today's code: there is no `task:idea` and no ideas file.

## 6. Out of scope

- Scoring or ranking ideas · voting · a web page for ideas
