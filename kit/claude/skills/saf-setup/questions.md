# SAF setup questions

Every question, the `saf.config.json` key it sets, the options, and the recommended default.
What each option means (what it is · good for · cost · pick it when) is not here: it comes from
`node tools/saf/bin/saf.mjs choices --group <g> --lang <chat language>` (SKILL.md, Step 1).
"detected" = from `node tools/saf/bin/saf.mjs detect`.

## 1. Language and people

| Question | Key | Options | Recommended |
|---|---|---|---|
| Which language should we chat in? | `people.chatLanguage` | the languages `choices --group 1` lists | the language the user wrote in |
| Which language for project documents? | `people.docLanguage` | the languages `choices --group 1` lists | same as chat |
| What should agents call you? | `people.ownerTitle` | owner · founder · lead · free text | owner (Thai documents: a Thai title the user prefers) |
| Which languages does the product UI use? | `people.uiLanguages` · `people.i18nRequired` | one language · several (i18n required) · no UI | detected / chat language; i18n on when more than one |
| Your time zone (for timestamps in status files)? | `people.timeZone` | IANA name | the system time zone |

## 2. Project

| Question | Key | Options | Recommended |
|---|---|---|---|
| Name · one-line pitch · users / market · domain (free text) | `project.name` · `project.pitch` · `project.users` · `project.domain` | — | detected name and description |
| What kind of project? | `project.type` | web-app (web app / SaaS) · mobile · game · api · erp · data-ai · library-cli · other | from frameworks detected |
| What stage is it at? | `project.stage` | idea · prototype · mvp · production | prototype (production if it has users) |
| How strict should the workflow be? | `project.rigor` | light · standard · strict | standard |

Rigor sets defaults the user can still override:

| Rigor | Review | Merge checks |
|---|---|---|
| light | spec review for every new M and L card (legacy S cards together at the milestone gate) | test |
| standard | spec review for every card | typecheck · lint · test |
| strict | every card + security audit per milestone | typecheck · lint · test · build |

Card size caps come from the size table (`SIZE_CAPS` in `config.mjs`), the same for every rigor: `task:verify` warns above a cap and fails above twice it.

## 3. Stack

| Question | Key | Options | Recommended |
|---|---|---|---|
| Package manager? | `stack.packageManager` | pnpm · npm · yarn · bun · none (no Node tooling — SAF commands run as `node tools/saf/bin/saf.mjs …`) | detected from the lock file |
| Are these the real commands? (typecheck · lint · test · e2e · build) | `stack.commands.typecheck` · `stack.commands.lint` · `stack.commands.test` · `stack.commands.e2e` · `stack.commands.build` | confirm · edit | detected scripts; empty when none |
| Database? | `stack.database` | none · PostgreSQL · MySQL · SQLite · MongoDB · Supabase · other | detected |
| Monorepo? Git submodules? | `stack.monorepo` · `stack.submodules` | yes · no | detected |
| Stack in one line (free text, optional) | `stack.summary` | — | frameworks detected |

npm needs `--` before arguments (`npm run task:verify -- T-M1-01`); the generated docs already show it that way.

## 4. Models

| Question | Key | Options | Recommended |
|---|---|---|---|
| Model preset? | `models.preset` | Max · Balanced · Economy · Custom | Balanced |
| Custom only: planner model · builder model | `models.planner` · `models.builder` | full model ids | — |
| Model for sessions opened without `--model`? | `models.sessionDefault` | builder model · planner model | builder model |
| Effort for every card, or lower for M cards? | `models.effort` | fixed · by-size | fixed |
| Stronger builder and reviewer for risky cards? | `models.pairing` | on · off | on |

| Preset | Planner roles (designer · spec-reviewer · security-auditor) | Builder roles (implementer · qa-runner · others) |
|---|---|---|
| Max | `claude-fable-5-2` | `claude-opus-5-5` |
| Balanced | `claude-opus-5-5` | `claude-sonnet-5-5` |
| Economy | `claude-sonnet-5-5` | `claude-haiku-5-5` |

A preset changes the models only; a role's own effort is the same in every preset (designer high · spec-reviewer high ·
implementer high · qa-runner medium · …). `models.effort` decides how that effort is used: `fixed` keeps one effort per
role for every card and the agent files as they are; `by-size` lowers it only for the roles and card sizes in the effort
table (`EFFORT_BY_SIZE` in `config.mjs`, SAF's decision D-016) and setup then writes one extra agent file
`.claude/agents/<role>-<effort>.md` per role and lowered effort, which `task:start` names for the card. M cards at a
lower effort may bounce more in review; `task:report` shows review rounds by size and effort. Per-role changes go in
`models.overrides` (`{"qa-runner": {"effort": "low"}}`) and win over both modes; a role with an effort override gets no
extra file.

`models.pairing` decides whether setup writes a stronger copy of each code-lane builder role and of `spec-reviewer`
(`.claude/agents/<role>-strong.md`, the planner model at the efforts of `PAIRING` in `config.mjs`): a card with
`risk: high` gets the strong builder and `spec-reviewer-strong`; after `PAIRING.escalateAfter` failed review round(s) the fix goes to the strong builder and the reviewer is a new agent. A new setup writes `on` when the person does not
say; `off`, or a config without the key, writes none. `workflow.riskPaths` is not asked and keeps its default `[]`.

## 5. Roles and skills

Core roles are always on: `designer` · `spec-reviewer` (read only) · `implementer` · `qa-runner`.

| Question | Key | Options | Recommended |
|---|---|---|---|
| Extra roles? (multi-select) | `roles.enabled` | art-producer · db-guardian · release-operator · security-auditor · data-engineer · content-writer | by type: game → art-producer · database → db-guardian · deploys → release-operator · strict rigor → security-auditor · data-ai → data-engineer · several UI languages → content-writer |
| A custom role? (name · what it does · planner or builder · focus) | `roles.custom` | — | none |
| Language of agent reports? | `roles.reportLanguage` | the languages `choices --group 5` lists | en (fewer tokens) |
| Optional skill packs? (multi-select) | `skills.packs` | ui-frontend · db-migrations · performance · i18n · mobile · game | by answers: web-app/mobile/game/erp → ui-frontend · a database → db-migrations · game → performance + game · several UI languages → i18n · mobile → mobile |
| Skill packs from a folder, or packs SAF ships? (one path or name at a time; each is shown with `pack show` or `pack add <name>` first, the names come from `pack list`) | `skills.external` | a list of `{ path, sha256 }` | none |

Core skills are always installed and load by themselves when the work matches: `debug-protocol` · `tdd` · `code-review` ·
`security-review` · `writing-for-agents` · `handoff` · `evidence-before-done` · `test-runner`. Each pack adds one skill of
the same name. Leaving `skills.packs` out uses the recommendation above.

## 6. Workflow

| Question | Key | Options | Recommended |
|---|---|---|---|
| Run cards in parallel lanes (git worktrees)? | `workflow.worktrees` · `workflow.lanes.code` · `workflow.lanes.main` | on (`auto`: the code cap is counted from this machine's CPU cores, free memory and free disk each time, and `npm run task:doctor` shows it) · on (code 3 · main 1) · on (custom code cap; the main lane stays 1) · off | on with `auto` for standard/strict, off for light |
| Side lanes — let cards of a later (planned) milestone run beside the active ones, e.g. a landing page? | `workflow.sideLanes.enabled` · `workflow.sideLanes.max` | on (1 at a time) · on (more at a time; never more than the lane caps leave free) · off | on, 1 at a time |
| Move a role to the other lane — e.g. image or copy cards into a worktree beside other cards? Ask only when worktree lanes are on (not `off`, code cap above 0) | `roles.lanes` | role → `code` or `main` for any library role except designer · spec-reviewer · release-operator (their lane is fixed); a custom role sets its own `lane` in `roles.custom`; none | leave empty (every role keeps its default lane) |
| Paths that only one card may touch at a time? | `workflow.solo` | globs | none (lock files are handled automatically) |
| Ports per lane for dev servers? | `workflow.lanePorts.base` · `workflow.lanePorts.step` · `workflow.lanePorts.env` | base · step · env names | base 3000 · step 10 · `PORT` |
| Test database name per lane? | `workflow.laneDb` | pattern with `{n}` | empty; with a database: `<name>_lane{n}_test` |
| Measure lock (heavy commands one at a time on this machine)? | `workflow.measure.enabled` | on · off | on |
| Performance budget file? | `workflow.perfBudgets` | path · none | none |
| Override card size caps? | `workflow.sizes` · `workflow.testCaps` | `{ M, L }` numbers | the size table (the same for every rigor) |
| Override merge checks? | `workflow.mergeChecks` | list of commands | from rigor (only commands whose scripts exist) |
| How often should the full test suite run? | `workflow.testMode` | every-card · targeted · milestone | milestone (the fastest; each person can override it on their own machine — see below) |
| Command that runs only some test files? | `stack.commands.testFiles` | command with `{files}` · empty | from the test runner: `node --test {files}` · `vitest run {files}` · `jest {files}` · `pytest {files}`; empty = cards fall back to the full suite |

### Test mode — explain each choice before asking

The four lines for each mode (what it is · good for · cost · pick it when) come from `node tools/saf/bin/saf.mjs choices --group 6 --lang <chat language>`, shown as printed — this file keeps no copy. Recommended: `milestone`. How each mode behaves (deferred evidence, the exit gate, the per-machine override) is in the SAF repository's docs/card-lifecycle.md, section Test mode.

Each person can override the repo's choice on their own machine, without changing a tracked file. The test mode: the environment
variable `SAF_TEST_MODE`, or an untracked `saf.config.local.json`; order: env, then local file, then `saf.config.json`, then the
default (`milestone`). The two caps (`workflow.lanes.code`, `workflow.sideLanes.max`): the local file, then `saf.config.json`, then
the default — there is no environment variable for lane caps, so every session on a machine counts the same caps. The local file
may hold only the test mode, the two caps and `models.effort` (any other key is refused, including `$schema` and `workflow.lanes.main`); `by-size` there lowers effort only when the project's `saf.config.json` also says `by-size` (setup then wrote the extra agent files), otherwise the role's own agent is used, and `fixed` there always turns it off. When the person says
the machine is weak or strong, offer to write the caps there. The main-folder lane stays one card because `task:verify` counts every file changed in the folder since a card's start commit as that card's, so two cards in one folder cannot be told apart; the code cap is at most
`LANE_CEILING` (`config.mjs`).

## 7. Policies

| Question | Key | Options | Recommended |
|---|---|---|---|
| Push | `policies.push` | only on your order · allowed | only on your order |
| Deploy | `policies.deploy.mode` · `policies.deploy.target` · `policies.deploy.exceptions` | only on your order · allowed · this project does not deploy | only on your order |
| Protected branches · branches that deploy on push | `policies.protectedBranches` · `policies.autoDeployBranches` | names | `main` · none |
| Never force-push or rewrite history | `policies.noForcePush` | yes · no | yes |
| Env files that hold secrets (never committed, never printed, keys counted only) | `policies.secrets.envFiles` | names | `.env` · `.env.local` · `.env.*.local` |
| Paths agents must never touch · paths only you may edit | `policies.forbiddenPaths` · `policies.ownerOnlyPaths` | globs | none |
| External services agents may touch | `policies.externalServices` | names | none |

Always on (not asked): no time estimates — gates, not dates · "done" needs real run evidence.

## 8. Token saving and the first milestone

| Question | Key | Options | Recommended |
|---|---|---|---|
| Token-saving mode | `tokenSaving.enabled` · `tokenSaving.silentInterim` · `tokenSaving.batchReviewerNotes` · `tokenSaving.reviewerDiff` · `tokenSaving.fixFlakyFirst` | on (all) · choose · off | on: silent on interim agent notifications · non-blocking review findings go to docs/plan/review-backlog.md · reviewer reads a diff file · fix flaky tests first |
| What should work at the end of the first milestone? (free text) | `firstMilestone.goal` | — | — (empty = no M1 draft yet) |

M0 (the setup gate) is always created and active. M1 is created as `planned` from the goal; the designer fills its cards;
work starts when the user says Go.

## Setup flow

Not config keys (no Key column): these change what `setup` and the first commit do.

- Keep the old docs as history (`adopt`) — asked only for an existing project (`detect` reports `adopt: true`) that is not a re-run. Options: yes · no. Recommended: yes. Step 3 passes `--adopt` for yes and `--no-adopt` for no or a skipped question.
- Commit the setup locally now (`commit`) — Options: yes · no. Recommended: yes. Never push.

## Example answers file

```json
{
  "project": { "name": "Shop", "pitch": "Online shop for local makers", "type": "web-app", "stage": "mvp", "rigor": "standard" },
  "people": { "ownerTitle": "owner", "docLanguage": "en", "chatLanguage": "en", "uiLanguages": ["en", "th"], "i18nRequired": true },
  "stack": { "packageManager": "pnpm", "commands": { "typecheck": "pnpm typecheck", "lint": "pnpm lint", "test": "pnpm test" }, "database": "PostgreSQL" },
  "models": { "preset": "balanced" },
  "roles": { "enabled": ["db-guardian", "release-operator"] },
  "skills": { "packs": ["ui-frontend", "db-migrations", "i18n"] },
  "policies": { "deploy": { "mode": "owner-order", "target": "staging" } },
  "firstMilestone": { "goal": "A visitor can sign up and buy one product." }
}
```
