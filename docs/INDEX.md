# Index — one home per topic

Each topic has exactly one home. Other files link to it instead of copying it. When information conflicts, follow
[DECISIONS.md](DECISIONS.md) §0. Add a row here whenever a new topic gets a home.

## 1. Start here

| Topic | Home |
|---|---|
| Unbreakable rules · commands | [CLAUDE.md](../CLAUDE.md) |
| Current work and status (generated) | [plan/STATE.md](plan/STATE.md) |
| How cards, milestones, lanes and evidence work | [plan/README.md](plan/README.md) |
| Decisions and precedence | [DECISIONS.md](DECISIONS.md) |

## 2. Product

| Topic | Home |
|---|---|
| What we build and for whom | [CLAUDE.md](../CLAUDE.md) (pitch) — move to its own doc when it grows |
| System specs with acceptance scenarios | `docs/specs/` (template [specs/_template.md](specs/_template.md)) |
| User-facing docs (shipped on GitHub, not in the npm package) | [../README.md](../README.md) · `docs/*.md` (install · card-lifecycle · ai-sdlc · setup-questions · config-reference · skills · roles · upgrade · extensions · releasing · faq) |
| Release (automatic release, kill switch, tag workflow, npm trusted publishing), roadmap, contributing | [releasing.md](releasing.md) · [../CHANGELOG.md](../CHANGELOG.md) · [../ROADMAP.md](../ROADMAP.md) · [../CONTRIBUTING.md](../CONTRIBUTING.md) · `.github/workflows/release.yml` · release checks `scripts/release-check.mjs` |
| Companion tools (impeccable · graphify): detect, install, privacy, conflicts | [companions.md](companions.md) · rules [specs/companion-tools.md](specs/companion-tools.md) · table `COMPANIONS` in `kit/tools-saf/lib/companions.mjs` |
| A real project taken through two milestones | `examples/todo-api/` |

## 3. How the AI team works

| Topic | Home |
|---|---|
| Roles, models and effort | `.claude/agents/` |
| Slash commands: `/saf` (one entry point — also answers "help") · `/saf-plan` · `/saf-setup` | `.claude/commands/` |
| Path-scoped rules | `.claude/rules/` |
| Skills — load by themselves when the work matches: `debug-protocol` · `tdd` · `code-review` · `security-review` · `writing-for-agents` · `handoff` · `evidence-before-done` · `test-runner` | `.claude/skills/` |
| SAF settings (schema-validated) | [saf.config.json](../saf.config.json) · schema `tools/saf/schema/saf.config.schema.json` |
| Card template | [plan/tasks/_template.md](plan/tasks/_template.md) |
| Card sizes (M · L), caps, the hard stop, L cards in steps | rules [specs/card-sizes.md](specs/card-sizes.md) · table `SIZE_CAPS` in `kit/tools-saf/lib/config.mjs` · [D-021](DECISIONS.md) |
| Workflow friction (append-only) | [plan/friction.md](plan/friction.md) · commands `npm run task:friction` · rules [specs/friction-log.md](specs/friction-log.md) |
| Review rounds (spec and UX results of a card, the review stop) | [card-lifecycle.md](card-lifecycle.md#when-reviews-stop) · commands `npm run task:review` · rules [specs/review-rounds.md](specs/review-rounds.md) · [specs/review-stop.md](specs/review-stop.md) |
| UX/UI loop (mock options → UX review → owner pick → build) | [card-lifecycle.md](card-lifecycle.md#uxui-loop) · rules [specs/ux-loop.md](specs/ux-loop.md) · commands `npm run task:mocks` · `npm run task:page` |
| Non-blocking review findings (review backlog, append-only) | [plan/review-backlog.md](plan/review-backlog.md) (created by the first row) · commands `npm run task:backlog` · rules [specs/review-backlog.md](specs/review-backlog.md) · older per-milestone files stay as history in `docs/plan/notes/` |
| AI-SDLC map (phase → SAF artifact and gate → sources · flow metrics · what SAF leaves out) | [ai-sdlc.md](ai-sdlc.md) · rules [specs/sdlc-artifacts.md](specs/sdlc-artifacts.md) |
| Discovery decisions before delivery (planned in M9) | [specs/discovery-decision.md](specs/discovery-decision.md) · [D-042](DECISIONS.md) |
| Retro notes (one per milestone: generated part and the owner's Start · Stop · Continue lines) | `docs/plan/retros/<M>.md` (created by the first `npm run task:retro -- <M>`) · [card-lifecycle.md](card-lifecycle.md#milestone-close-report-and-retro) · rules [specs/sdlc-artifacts.md](specs/sdlc-artifacts.md) |
| Standing orders (the owner's allow and forbid orders, append-only) | docs/plan/orders.md (created by the first order) · commands `npm run task:order` · rules [specs/standing-orders.md](specs/standing-orders.md) · [card-lifecycle.md](card-lifecycle.md) section "Standing orders" |
| Several active milestones at once and the machine's room | how to use [card-lifecycle.md](card-lifecycle.md) · rules [specs/multi-milestone.md](specs/multi-milestone.md) · [specs/machine-capacity.md](specs/machine-capacity.md) · [D-036](DECISIONS.md) · [D-037](DECISIONS.md) · [D-038](DECISIONS.md) |
| Moving a project onto SAF: its rules stay binding, look-alike tools (planned in M7) | rules [specs/adopt-rules.md](specs/adopt-rules.md) · [D-039](DECISIONS.md) |
| Adding SAF alongside active LWF work (planned in M10) | [specs/lwf-bridge.md](specs/lwf-bridge.md) · [D-043](DECISIONS.md) |
| Ideas, pause and resume, builder and reviewer pairing, live and decision logs, privacy lint (planned in M7) | rules [specs/idea-bank.md](specs/idea-bank.md) · [specs/pause-resume.md](specs/pause-resume.md) · [specs/model-pairing.md](specs/model-pairing.md) · [specs/audit-logs.md](specs/audit-logs.md) · [specs/privacy-lint.md](specs/privacy-lint.md) |
| Live work: the self-driving loop, gates that need time, fix rounds, lane sync (planned in M7) | rules [specs/self-driving.md](specs/self-driving.md) · [specs/time-gates.md](specs/time-gates.md) · [specs/fix-rounds.md](specs/fix-rounds.md) · [specs/lane-sync.md](specs/lane-sync.md) |
| Project guards that upgrade keeps: the project's own extension folder and its Bash rules · packs SAF ships (planned in M7) | how to use [extensions.md](extensions.md) · folder name `EXTENSION_DIR` in `kit/tools-saf/lib/config.mjs` · Bash split and rules `kit/tools-saf/lib/bashguard.mjs` · schema `kit/tools-saf/schema/bash-rules.schema.json` · rules [specs/extension-points.md](specs/extension-points.md) · [specs/creative-pack.md](specs/creative-pack.md) · [specs/domain-packs.md](specs/domain-packs.md) · [D-040](DECISIONS.md) |

## 4. Code is the truth

Numbers, data tables and behaviour live in code. Documents point to the code; they never hold a second copy.

## 5. History

`docs/archive/` is history only — never a source of truth. Files SAF replaced during setup are kept there.
