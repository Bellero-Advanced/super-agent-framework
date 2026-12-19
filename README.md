# SAF — Super Agent Framework

[![CI](https://github.com/Bellero-Advanced/super-agent-framework/actions/workflows/ci.yml/badge.svg)](https://github.com/Bellero-Advanced/super-agent-framework/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/super-agent-framework.svg)](https://www.npmjs.com/package/super-agent-framework)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**SAF makes Claude Code prove its work: no "done" without a real run, a reviewer who is not the builder, and a plan of
small cards that big work cannot drift from.**

[ภาษาไทย](README.th.md)

![A real SAF run: setup, a card whose first verify fails, then passes with evidence](docs/assets/demo.svg)

<sub>Every line above is real output, recorded from a fresh project by [`scripts/demo.mjs`](scripts/demo.mjs). The
builder's first try had a failing test and touched a file outside its card, so the engine refused to call it done.</sub>

## Quickstart (30 seconds)

```bash
cd your-project            # new or existing, any language
npx create-saf             # copies the engine (tools/saf/) and the setup skill
claude                     # then type: /saf-setup
```

`/saf-setup` asks a few grouped questions (each with a recommended answer, except "Install this pack?"), generates everything, runs the first card,
and has the designer draft your first milestone — then waits for your Go.

Without npm's `create` step: `npx github:Bellero-Advanced/super-agent-framework init`. Without questions:
`npx create-saf --answers answers.json` ([docs/install.md](docs/install.md)).

## How it works

```
             ┌──────────── milestone M1 (owner said Go) ────────────┐
 designer ──▶│ card T-M1-01   card T-M1-02   card T-M1-03 …          │  each card: the files it may touch,
 writes      └──────┬───────────────┬──────────────────────────────┘  the commands that prove it, scenarios
 cards              ▼               ▼
            task:start          task:start --worktree  ◀── parallel lanes: own git worktree, own port
                │                   │                       (+ side lanes for cards of the next milestone)
           implementer          implementer
                │                   │
           task:verify ──✗──▶ not done: failing command, file outside the card, scenario without a test
                │ ✓  evidence JSON: commit, every command, exit code, output, changed files
          spec-reviewer (read only, never the builder)  ·  qa-runner (real runs)
                │
          commit / task:merge (one at a time, re-checked, rolled back if it breaks)
                ▼
          task:verify M1 ── exit gates ──▶ report ──▶ owner closes the milestone
```

- **Roles** with fixed models and effort: `designer` and `spec-reviewer` plan and judge; `implementer` and `qa-runner`
  build and test — plus optional roles (release, security, database, art, data, content) and your own
- **Gates** per milestone: commands that must pass plus manual checks, recorded as evidence
- **Test mode**: choose how often the full test suite runs (every card, targeted, or once at the milestone gate — the
  default); `task:culprit` finds the card that broke the suite
- **Lanes**: independent cards run side by side in worktrees; `task:next --parallel` tells you which are safe together
- **A SessionStart hook** tells every new session the milestone, the card in progress and its criteria — so it does not
  start from zero or wander off the plan

## Why not plain Claude Code?

| Plain Claude Code | With SAF |
|---|---|
| "Done!" — you find out later whether it runs | `task:verify` runs the card's commands; only a pass is recorded as done, with the output kept as evidence |
| The model that wrote the code also judges it | `spec-reviewer` is a separate, read-only role that checks the code against the spec |
| A long task slowly drifts from what you asked | Work is cut into small cards; edits outside a card's files fail verify; milestones have exit gates |
| Each new session forgets where you were | The hook injects the current milestone, card and criteria at every start |
| Parallel agents step on each other | Worktree lanes with their own ports and test databases; merges go one at a time with checks |
| Rules live in one long prompt | Generated `CLAUDE.md`, path rules, roles and skills — checked by `docs:check` so they stay true |

The engine is plain Node (≥ 20) with **zero dependencies**, vendored into your repo at `tools/saf/`, and works with npm,
pnpm, yarn, bun or no package manager. Linux, macOS and Windows are tested in CI.

## What you get

- `/saf <anything>` — one entry point that routes your request (build through a card, plan, bug, tests, security,
  question); `/saf-plan` for planning and `/saf-setup` to change settings
- **Skills** loaded when the work matches: debug protocol, TDD, code review, security review, test runner,
  evidence-before-done, handoff, writing for agents — plus optional packs (UI, database migrations, performance, i18n,
  mobile, game)
- **Guards**: `docs:check` (agent docs stay true), `check-secrets`, `spec:matrix` (every scenario ↔ a test), a measure
  lock that queues heavy test runs

See a real project taken through two milestones: [examples/todo-api](examples/todo-api).

## Documentation

| Topic | Doc |
|---|---|
| Install, non-interactive setup, adopting an existing project | [docs/install.md](docs/install.md) |
| Every setup question and the config key it sets | [docs/setup-questions.md](docs/setup-questions.md) |
| Cards, milestones, lanes, side lanes, evidence | [docs/card-lifecycle.md](docs/card-lifecycle.md) |
| Agent roles | [docs/roles.md](docs/roles.md) |
| Skills and skill packs | [docs/skills.md](docs/skills.md), [shipped packs](docs/packs.md) |
| Model presets | [docs/model-presets.md](docs/model-presets.md) |
| `saf.config.json` reference | [docs/config-reference.md](docs/config-reference.md) |
| Moving a project from another workflow tool onto SAF | [docs/migrate.md](docs/migrate.md) |
| Upgrading | [docs/upgrade.md](docs/upgrade.md) |
| Your own guards that an upgrade never touches (a Bash rule for your project) | [docs/extensions.md](docs/extensions.md) |
| FAQ | [docs/faq.md](docs/faq.md) |
| Contributing · security · roadmap · changes | [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [ROADMAP.md](ROADMAP.md) · [CHANGELOG.md](CHANGELOG.md) |

## License

[MIT](LICENSE)

## Switch between Claude Code, Codex and Gemini

Use `saf init --provider both` for a new project or `saf upgrade --provider both` for an existing SAF install.
For Gemini, use `saf init --provider gemini` or `saf upgrade --provider gemini`.
Use `--provider all` with either command to add both integrations. The default is `claude`.
Every mode installs the shared SAF files. The `codex` and `both` modes add Codex,
and `gemini` adds GEMINI.md and shared skill references under .agents/skills.
For first setup in Codex or Gemini, open the project and follow .claude/skills/saf-setup/SKILL.md.

After a rate limit, open the same Git checkout with the other client. Run
`node tools/saf/bin/handoff.mjs` from main or a card worktree. If a release is in flight (its version commit is made,
but the local tag is not), the command names it first and gives the next step: `npm run task:release -- <M>`.
The command reads the main plan
and inspects the actual lane, including uncommitted changes. Read the listed card and review history,
check staged and unstaged diffs, then resume in the reported worktree. Stop the previous writer first.
In Codex or Gemini, read the matching .claude/rules before editing and keep the same checks,
owner approvals and independent review. Handoff reads the Git worktree and SAF evidence.

Commit source changes before running `npm run task:verify -- <id>`, then commit the evidence separately.
If you committed source and evidence together after verification, handoff may ask you to verify again
even if the verified file hashes still match. Run the same verification on the clean source commit
and commit the refreshed evidence separately before requesting review.

### Gemini setup

Read GEMINI.md for the workflow, then use the shared roles under .claude/agents and skills under .claude/skills.
After setup or a skill change, run `node tools/saf/bin/gemini.mjs sync`. It adds missing skill references
and preserves custom files. If sync reports a custom GEMINI.md or skill, add a reference to
.claude/commands/saf.md and `node tools/saf/bin/handoff.mjs` to your instructions.
Gemini support uses project instructions and installs no native roles or hooks.

### Native Codex setup

After setup or a change to skills or roles, run `node tools/saf/bin/codex.mjs sync`.
It adds missing skill wrappers in .agents/skills and roles in .codex/agents.
Each uses the source's single-line `description` as its trigger, with a generic fallback.
Codex sync sets `allow_implicit_invocation: false` for an explicit-only skill with `disable-model-invocation: true`.
Review this local policy manually if the source later removes the flag.
With the designer role and no shared `plan` skill, sync adds a native `saf-plan` planning skill.

Sync updates a file only when its bytes match an earlier generated form for the current source.
Customized files, including .codex/hooks.json and non-regular paths, stay byte-identical and are reported once as conflicts.
Back up the conflicting file, remove it and rerun sync to take the generated form. Sync deletes, renames and moves nothing.

Opus roles use GPT-6.3 Astra, Sonnet roles use GPT-6.2 Sol. Other roles inherit the session model.
Check model access before delegating. Roles whose explicit tool lists omit Write and Edit get a read-only paragraph.
QA runners with Bash retain their assigned checks and evidence collection.
The read-only instruction does not provide sandbox isolation.

Review the hooks in .codex/hooks.json with `/hooks`. Once trusted, they run the SAF session summary, Bash guard,
patch file checks and advisory Stop messages. Warnings from allowed calls appear unchanged as a system message.
Read matching .claude/rules manually. Shell writes and other tools still need the normal verification gate.
