# Spec — standing orders (the owner's orders, with explicit exceptions, read literally)

Decision: [D-028](../DECISIONS.md) (proposed — brief idea 14, GPS Thailand GD-38, GD-44, GD-66; its recommended
defaults are what the card builds unless the owner says otherwise). Card: T-M5-10.

## 1. Purpose

In GPS Thailand a live action was taken with no order covering it, because the AI "interpreted" an older owner order.
Decisions (`docs/DECISIONS.md`) record how the product is built; they are not the right place for "you may deploy
staging without asking, except on Fridays". SAF gets one append-only file of **standing orders**: each order says what
is allowed or forbidden, its exceptions in the owner's words, and can only be revoked by a new line. A card that acts
on a live system must name the orders that cover it, and the engine refuses it when they do not exist or were revoked.

## 2. Rules

### The file

1. The orders are `docs/plan/orders.md` (`ORDERS_FILE` in `kit/tools-saf/lib/orders.mjs`), created by the first
   `task:order add` with a header (what an order is; read literally; an action no active order covers needs the owner)
   and the marker `<!-- orders: append only -->`.
2. Below the marker every non-blank line is an **order** or a **revocation**:
   - order: `- O-<nnn> · <YYYY-MM-DD> · <allow|forbid> · <action> · except: <exceptions or none> · said: <owner words>`
   - revocation: `- O-<nnn> → revoked · <YYYY-MM-DD> · said: <owner words>`
   Ids are `O-` plus at least three digits, unique and increasing; fields contain no ` · ` and no line break. An order
   is **active** until a revocation names it.
3. Commands (main folder only, refused in a lane worktree with the main-folder command; they never commit):
   - `task:order add --allow|--forbid --action <text> --except <text|none> --said <words>` appends an order, prints
     its id
   - `task:order revoke <O-id> --said <words>` appends a revocation
   - `task:order` lists the active orders, then `active <n> · revoked <n>`
   Refused (exit 1, nothing written): both or neither of `--allow`/`--forbid` · an empty field · ` · `, a line break, a
   control character or a secret-pattern match in a field · revoking an unknown or already revoked id.
4. `docs/plan/orders.md` is always allowed for every card (`alwaysAllowed` in `plan.mjs`).
5. `loadPlan` reads the file; a line below the marker that breaks rule 2, a duplicate or decreasing id, or a revocation
   of an unknown id is a plan issue naming the line number.

### Live cards

6. A card may set `live: true`: it acts on a live system (deploy, publish, production data, messages to real users,
   money). Another value than `true`/`false` → plan issue.
7. A live card must set `orders: [O-<nnn>, …]`, each an existing **active `allow`** order; otherwise plan issue
   `<file>: a live card needs orders: naming active allow orders (docs/plan/orders.md) — <what is wrong>`. A card with
   `orders` but without `live: true` → plan issue.
8. `task:start` and `task:verify` of a live card check rule 7 again at that moment and refuse (exit 1, nothing run)
   when an order was revoked since — the plan check names it too.
9. Lint rule `live-order` (warn, added to `LINT_RULES` of [card-lint.md](card-lint.md)): a card with role
   `release-operator` without `live: true`.

### Text and summary

10. The session summary shows `Standing orders: <n> active — act only inside them (docs/plan/orders.md)` when at least
    one order is active.
11. The CLAUDE templates ("Working with the owner") say: standing orders are read literally — an action is allowed
    only when an active `allow` order covers it and none of its exceptions apply; a `forbid` order wins over an
    `allow`; an action no order covers → ask the owner once with options and a recommendation; never stretch an order
    to a case it does not name. The CLAUDE templates list `task:order` in Commands. `docs/card-lifecycle.md` has a
    section "Standing orders" (orders vs decisions: an order permits or forbids actions; a decision says how the
    product is built).
12. This repository records its standing orders with the command (owner words quoted from DECISIONS and the brief):
    the release of a closed milestone under D-015 (allow, exceptions D-015's owner-only list), pushes only of the
    release commit and on the owner's order (D-004), and self-fix cards under D-017.

## 3. Data

- `ORDERS_FILE`, `ORDERS_MARKER`, `parseOrders`, `appendOrder`, `revokeOrder`, `activeOrders`: `kit/tools-saf/lib/orders.mjs`
- Plan checks, summary: `plan.mjs` · start/verify refusal: `task.mjs` · lint rule: `lint.mjs` · CLI: `saf.mjs` ·
  script `task:order`: `ENGINE_SCRIPTS` in `config.mjs` · text: `text.mjs`

## 4. Edge cases and errors

- An `allow` and a `forbid` order both cover an action → the `forbid` wins (rule 11); the engine does not judge
  coverage of free text — that is the agent's literal reading, and the plan check only checks ids and status.
- No orders file → no summary line; a live card is a plan issue (it has no order to name).
- A revocation mistake → a new order restores it (lines are never edited).

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| ORDER-AC-01 | a temp project without the file | `task:order add --allow --action "deploy staging" --except "Fridays" --said "ok staging"`, a `--forbid` add, `revoke O-001 --said "stop"`, `task:order` | file created with header and marker; two orders and the revocation in the rule-2 format; the listing shows O-002 only and `active 1 · revoked 1` | unit |
| ORDER-AC-02 | the temp project | add with both flags · neither · an empty `--said` · a field with ` · ` · a fake `sk-…` key; revoke O-009; revoke O-001 twice | each exits 1 naming the cause; the file is unchanged | unit |
| ORDER-AC-03 | cards: `live: true` without orders · with a revoked order · with a `forbid` order · with an unknown id · `orders:` without `live` · `live: "yes"` · `live: true` with an active allow order | `task:state --check` | one plan issue each for the first six, none for the last | unit |
| ORDER-AC-04 | a live card with an active allow order, started; then its order revoked | `task:verify <id>` | refused before any command, naming the revoked order | integration |
| ORDER-AC-05 | one active order; none | session summary | the rule-10 line; no line | unit |
| ORDER-AC-06 | a lane worktree | `task:order add …` | refused, exit 1, names the main-folder command; nothing written | integration |

Every row fails on the code before T-M5-10: `task:order`, `orders.mjs`, `live` and `orders` do not exist.

## 6. Out of scope

- The live-action log (one row per live action with dry run, result, rollback — GPS gate ⑨): M7 (moved from M6 by D-031, M8 merged into M7 by D-036): [audit-logs.md](audit-logs.md), brief idea 13
- Judging whether an action is covered by an order's text — agents read it literally; the engine checks ids only
- Hooks that block a command at run time (the owner question 14/N4 of M2 stays open)
