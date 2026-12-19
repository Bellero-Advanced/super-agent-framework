# AI-SDLC map — where each phase of the life cycle lives in SAF

Frameworks for building software with AI agents (AWS AI-DLC, GitHub Spec Kit, Kiro, Claude Code's own advice) share one
shape: an intent, then a spec, then a design, then small tasks, then a build, then a release — and a person approves
before each next step. SAF has an artifact and a gate for every one of those steps. This page maps them, names the
outside sources, and says what SAF leaves out on purpose. Rules: [specs/sdlc-artifacts.md](specs/sdlc-artifacts.md).

## Phases

| Phase | SAF artifact | Gate | Sources |
|---|---|---|---|
| Brief | `docs/plan/briefs/<M>.md` from [`_template.md`](plan/briefs/_template.md): who it is for · job story · one outcome signal · the four risks · out of scope; a discovery card (`kind: discovery`) when the question is whether to build at all | the plan check (`task:state --check`) reports a missing brief file or heading; `task:lint` warns with `brief-missing`; the owner says Go per milestone | [Cagan: four product risks](https://svpg.com/product-risk-taxonomies) · [Design Council: Double Diamond](https://designcouncil.org.uk/our-resources/framework-for-innovation) · [HBS: jobs to be done](https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing) |
| Spec | `docs/specs/<topic>.md` with rules and an acceptance table (one id per scenario) | `npm run spec:matrix -- --check`: every scenario of a started card has a test with its id in the name; `task:approve --files` pins an approved spec by hash | [GitHub Spec Kit](https://github.github.com/spec-kit/) · [Kiro specs](https://kiro.dev/docs/specs/concepts) · [Böckeler: spec-driven development](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html) |
| Mocks | the options of the `TASTE_LIMITS` range (`tools/saf/lib/reviews.mjs`) as HTML in `docs/design/mocks/<card>/` (a taste card, `## Options`), checked by `task:mocks` | the owner's pick, recorded with `task:approve --pick`; a card behind a taste card without a pick is refused (`ready-pick`) | [Design Council: Double Diamond](https://designcouncil.org.uk/our-resources/framework-for-innovation) · [Playwright screenshots](https://playwright.dev/docs/screenshots) |
| Cards | `docs/plan/tasks/<M>/<id>.md`: `touch`, `dont_touch`, `scenarios`, "Done when", a size (M or L, with caps) | `task:lint` ready checks (`ready-pick`, `ready-question`, `ready-scenarios`, `dev-server`, `path-requires`); `task:start` refuses a card with a lint error | [DORA 2025: small batches](https://research.google/pubs/dora-2025-state-of-ai-assisted-software-development-report/) · [Scrum.org: definition of ready](https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide) · [Mountain Goat: the dangers of a definition of ready](https://mountaingoatsoftware.com/blog/the-dangers-of-a-definition-of-ready) |
| Verify | evidence in `docs/plan/evidence/<id>.json`: the commands run, the files changed, the size, the scenarios with tests | `npm run task:verify -- <id>` is the only way a card becomes done; a failing command, a file outside `touch` or a scenario without a test fails it | [Claude Code best practices: show evidence](https://code.claude.com/docs/en/best-practices) · [Scrum.org: definition of done](https://www.scrum.org/resources/what-definition-done) |
| Reviews | review rounds in `docs/plan/evidence/reviews/<id>.json` on a spec axis and a UX axis (`task:review`); the review backlog for small findings that can wait | a failed round reopens the card; after `REVIEW_STOP.fails` failed rounds the card is held until the owner answers, unless it already passed; `task:merge` refuses a held card | [Nielsen's 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) · [NN/g: expert reviews](https://nngroup.com/articles/ux-expert-reviews/) · [WCAG 2.2: what is new](https://w3.org/WAI/standards-guidelines/wcag/new-in-22/) · [AWS AI-DLC workflows: approval after each stage](https://github.com/awslabs/aidlc-workflows) |
| Release | the milestone's exit gates, the release dry run `task:release <M>` and the owner's order to deploy | `task:verify <M>` runs the exit gates; deploy and publish happen only on the owner's order | [AWS AI-DLC: operations](https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle/) · [DORA four keys](https://cloud.google.com/blog/products/devops-sre/using-the-four-keys-to-measure-your-devops-performance) |
| Retro | `docs/plan/reports/<M>.md` from `task:report <M>` (with its Flow section) and `docs/plan/retros/<M>.md` from `task:retro <M>`: the generated part and three owner lines | none: nothing blocks on a retro; the owner writes Start · Stop · Continue under the generated part and a re-run keeps those lines | [Atlassian: Start, Stop, Continue retrospectives](https://www.atlassian.com/blog/development/retrospectives-atlassian) · [METR: early-2025 study of AI and experienced developers](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/) |

## Flow metrics

`task:report <M>` has a "Flow" section, and the retro note repeats it. Every number is computed from the evidence files, the
cards and the review rounds — never estimated, never compared with a target, never projected to a date. A card whose
evidence has no usable `started.at` or `verified.at` is listed as "no times" and left out of every number.

| Metric | What it counts |
|---|---|
| Cycle time (median) | from `task:start` to the first passing `task:verify`, per done card; the median of the done cards |
| Throughput | done cards of the milestone |
| First-pass share | done cards whose first `task:verify` run passed, of the done cards |
| Review fail share | cards with a failed review round, of the cards with any review round |
| Rework | cards added as `review-bounce` or `fix` |
| Aging work in progress | the number of cards started and not done, and the oldest of them with its age now |

Why these: DORA 2025 names working in small batches among the capabilities that make AI help, and a small batch shows up as a
short cycle ([DORA 2025](https://research.google/pubs/dora-2025-state-of-ai-assisted-software-development-report/)). Cycle
time, work in progress and throughput are tied by Little's Law, which holds only while the flow is stable
([InfoQ: how Kanban works](https://www.infoq.com/articles/how-kanban-works)); the definitions of cycle time, throughput and
aging work in progress follow [Umbrex's Kanban metrics](https://umbrex.com/resources/frameworks/project-management-frameworks/kanban/).
DORA added rework rate as a fifth metric ([IBM: DORA metrics](https://www.ibm.com/think/topics/dora-metrics)).
The numbers are measured because feeling is a poor guide: in METR's 2025 study experienced developers were slower with AI
tools while believing they were faster
([METR](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/)) — a snapshot of early-2025 tools.

## What SAF leaves out on purpose

- Sprints, story points, velocity, planning poker and stand-ups: they coordinate people. One owner with agents gets the same
  effect from cards, gates and the session summary. SAF has no time estimates (D-006); its card budget counts cards.
- Deploy metrics (deployment frequency, lead time to production, change failure rate, time to restore): the project's deploy
  system owns that data. The flow numbers above are proxies from the evidence, not a replacement.
- Targets and forecasts: the Flow section describes what happened and never what should have happened.
- Token counts: the engine cannot read them (D-023).
- EARS as a required format for requirements: acceptance scenarios and `spec:matrix` already link each rule to a test.
