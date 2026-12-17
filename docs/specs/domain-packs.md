# Spec — domain packs: checklists for regulated and hardware-heavy work

Decisions: [D-013](../DECISIONS.md) (pack trust model: skills, rules and checklists only, nothing ever run) and
[D-040](../DECISIONS.md) (decided 2026-12-15: packs SAF ships). Card: T-M7-25. Sources: the
[M5 brief](../archive/M5-owner-brief.md) idea 19; field feedback E20 (a database migration runbook), E27 (pinned
security scanners). Builds on [skill-packs.md](skill-packs.md) rules 18–22.

## 1. Purpose

Some projects keep relearning the same hard lessons: a store release with a staged rollout, a hardware protocol with
quirks, a switch only the owner may flip, a maintenance window, a submodule whose push deploys production, a migration
that must be rehearsed, a scanner that must be pinned. After this spec SAF ships one optional pack per domain — skills
that are checklists — and a project that needs none gets nothing extra.

## 2. Rules

1. `kit/tools-saf/packs/` holds these packs, each valid under [skill-packs.md](skill-packs.md) rules 1–5 and listed in
   `PACKS_SHIPPED`:
   - `mobile-release` — store releases: EAS or the platform build, TestFlight, Play staged rollout percentages, store
     listings, the owner's sign-off before each step
   - `hardware` — external hardware and protocol quirks, a quirk log, third-party binaries that must not be edited
     (list them in `dont_touch`)
   - `owner-switches` — feature switches only the owner flips for regulated integrations, tied to standing orders
   - `ops-runbooks` — maintenance windows, backup and disaster-recovery runbooks with a restore drill
   - `submodule-deploy` — submodules where a push deploys production: `live: true` cards, orders, the live-action log
   - `db-migration` — E20's runbook: a guard on the target, a self-check, red then green, a rehearsal in a rolled-back
     transaction, a rollback script that restores the exact live state, a post-check, then apply
   - `security-scanners` — E27: external scanners (for example gitleaks, osv-scanner) pinned by version and sha256 in
     the project's own tooling, run by the project, never by SAF
2. Each skill names the SAF mechanism it relies on (standing orders, `live: true`, the live-action log, `dont_touch`,
   owner approvals, `task:privacy`) by its command or field, and every command it names exists in `ENGINE_SCRIPTS` or
   is marked as the project's own.
3. No pack holds anything but `.md` files and `saf-pack.json`; no skill tells an agent to download or run a tool
   without the project's own pinned command.
4. `docs/packs.md` (user docs, shipped) lists every shipped pack with one line on who needs it and the `pack add`
   command.

## 3. Data

- `kit/tools-saf/packs/<name>/` · `PACKS_SHIPPED`: `kit/tools-saf/lib/packs.mjs`

## 4. Edge cases and errors

- A skill name that clashes with a core skill or another shipped pack → the pack is invalid (rule 5 of skill-packs);
  the test of rule 1 catches it before release.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| DOM-AC-01 | every folder of `kit/tools-saf/packs/` | `readPack`, `packHash` | each valid; the seven names of rule 1 present and in `PACKS_SHIPPED`; no skill name used twice across packs or by a core skill | unit |
| DOM-AC-02 | every pack skill | the docs test runs | each names at least one SAF command or field; every `npm run <script>` it names is in `ENGINE_SCRIPTS` or marked as the project's own | unit |
| DOM-AC-03 | every pack folder | file listing | only `.md` files and `saf-pack.json` | unit |
| DOM-AC-04 | `db-migration` and `security-scanners` | the docs test runs | the runbook steps of rule 1 in order; the scanners pinned by version and sha256 and run by the project | unit |
| DOM-AC-05 | `docs/packs.md` | the docs test runs | one line per shipped pack with its `pack add` command | unit |

Every row fails on today's code: `kit/tools-saf/packs/` does not exist.

## 6. Out of scope

- Tools for any domain (database query or apply tools are project code — E7, E20) · a pack registry
