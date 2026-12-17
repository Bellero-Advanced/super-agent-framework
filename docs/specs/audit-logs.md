# Spec — the live-action log and the AI decision log

Decision: [D-036](../DECISIONS.md) (decided; brief idea 13, old M8 scope "every live action leaves a record the owner
can audit"). Card: T-M7-14 (also review backlog B-002, rule 9). Field feedback ([December 2026](../plan/feedback/field-2026-12.md)): E19. Builds on
[standing-orders.md](standing-orders.md) (`live: true` cards and their orders) and the append-only files of
[review-backlog.md](review-backlog.md).

## 1. Purpose

A live card (deploy, publish, production data, money) names the owner's allow orders, but nothing records what it
actually did: the dry run, the result, how to roll back. And decisions the AI took on its own inside a card (a default
picked, a retry, a skipped step) vanish into chat. After this spec both go to append-only logs, and a gate checks that
every passed live card has its row.

## 2. Rules

1. `docs/plan/live-log.md` and `docs/plan/decision-log.md` are append-only, written only by `task:log`, built-in
   always allowed, checked by `task:state --check` (a broken line is named).
2. `task:log live <card> --order <O-id>[,…] --dry-run "<text>" --result "<text>" --rollback "<text>"` appends
   `L-<nnn> · <date> · <card> · orders: … · dry run: … · result: … · rollback: …`. Refused when the card is not
   `live: true`, or an order is not an active allow order the card names in `orders:`.
3. `task:log decision <card> --what "<text>" --why "<text>" [--undo "<text>"]` appends
   `A-<nnn> · <date> · <card> · what: … · why: … · undo: …`. Any card may log one.
4. Field rules of the backlog apply (separator, length `LOG_LIMITS`, secret patterns, lane refusal; a lane agent puts
   a `log:` line in its report and the main session records it).
5. `task:log --check [<M>]` exits 1 naming every passed `live: true` card of the milestone (default: every active
   milestone) without an `L-` row; it is read-only. The plan README template (en, th) says a milestone with live cards
   lists it as an exit gate command (this repository's M7 has no live card, so its gates are unchanged).
6. `task:log` with no argument lists the last `LOG_LIMITS.list` rows of each log.
7. The release-operator template says: a live action is logged with `task:log live` before the report; the
   implementer template says: a choice the spec did not settle is logged with `task:log decision`.
8. `task:report <M>` lists the milestone's live rows and decision rows.
9. Append-only means append-only (review backlog B-002): for every built-in always-allowed append-only file
   (`APPEND_ONLY_FILES` in `plan.mjs`: the friction log, the review backlog, the orders, the ideas and both logs of
   this spec), `task:verify` and `task:merge` check that the content at the card's start (the start commit, or the
   merge base) is a prefix of the content now; otherwise they fail naming the file. Always-allowed still means the file
   needs no `touch` entry.

## 3. Data

- `kit/tools-saf/lib/auditlog.mjs` (new): `LOG_FILES`, `LOG_LIMITS`, parsers, `task:log` · script in `ENGINE_SCRIPTS`
- orders: `kit/tools-saf/lib/orders.mjs` · always-allowed list: `kit/tools-saf/lib/plan.mjs`

## 4. Edge cases and errors

- A live card abandoned before acting → no row needed (only passed cards are checked).
- An order revoked after the row was written → the row stays valid (as a done card stays valid, standing-orders).

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| AUDIT-AC-01 | a `live: true` card naming active allow order `O-001` | `task:log live <card> --order O-001 …` | one `L-001` line with every field | unit |
| AUDIT-AC-02 | a card that is not live; an order the card does not name; a revoked order | `task:log live` | each refused with the reason, nothing written | unit |
| AUDIT-AC-03 | any card | `task:log decision <card> --what x --why y` | one `A-001` line | unit |
| AUDIT-AC-04 | two passed live cards in M1, one with a row | `task:log --check M1` | exit 1 naming the other card; with both rows exit 0 | unit |
| AUDIT-AC-05 | a field with ` · `, a secret-looking value, a call in a lane worktree | `task:log` | refused each | unit |
| AUDIT-AC-06 | a broken line in `live-log.md` | `task:state --check` | names the line number | unit |
| AUDIT-AC-07 | the release-operator and implementer templates | the docs test runs | name `task:log live` / `task:log decision` | unit |
| AUDIT-AC-08 | a card that rewrites an old line of `docs/plan/friction.md`; one that only appends a line | `task:verify`; `task:merge` of a lane card doing the same | the rewrite fails naming the file in both; the append passes | integration |

Every row fails on today's code: `task:log` and the logs do not exist.

## 6. Out of scope

- Logging commands automatically from hooks · sending logs anywhere · a decision log that replaces `docs/DECISIONS.md`
  (owner decisions stay there; this log is for the AI's own small choices)
