# M6 research — AI-SDLC, product practice and UX/UI roles

Input for the designer, written 2026-12-09. It is research, not a decision. Every outside claim has a source link.
Where sources disagree, the note says so. Inputs from this repository: `README.md`, `docs/plan/milestones/M6.md`, `M7.md`,
`docs/DECISIONS.md` D-013 · D-022 · D-029, `docs/companions.md`, `docs/card-lifecycle.md` (taste cards, review stop),
`kit/tools-saf/templates/agents/art-producer.md`, `kit/tools-saf/templates/skills/ui-frontend/SKILL.md`.

**The owner's request, translated.** Plan M6 so that SAF follows an AI-SDLC. Add an `art-review` role for UX/UI work and
a `uxui-producer` role that makes mockups before building. Add project-management practice for the AI era.

---

## 1. AI-native SDLC frameworks

### 1.1 What the frameworks say

| Framework | Phases | Artifacts | Human gates |
|---|---|---|---|
| **AWS AI-DLC** (blog version) | Inception → Construction → Operations | intents, units of work, "bolts" (short iterations), steering files, NFRs, risk assessments | the team reviews the AI's stories and units in "Mob Elaboration". It clarifies design in "Mob Construction". The AI "proactively seeks approval" |
| **AWS AI-DLC Workflows 2.0** (awslabs repo) | Initialization → Ideation → Inception → Construction → Operation (5 phases, 33 stages) | `aidlc-state.md` (progress), `audit/` (every decision), one folder per intent | you approve after each stage from Ideation on. In Construction, routine checkpoints may pass without stopping |
| **GitHub Spec Kit** | constitution → specify → plan → tasks → implement (+ analyze, converge) | `constitution.md`, spec, plan, tasks | the person reviews each document before the next command. `analyze` checks that spec, plan and tasks agree with each other and with the constitution |
| **Kiro** (AWS) | requirements → design → tasks (or design-first) | `requirements.md` in EARS form ("WHEN … THE SYSTEM SHALL …"), `design.md`, `tasks.md` | an approval between phases. "Quick Spec" skips those gates. Tasks run in dependency "waves" |
| **Claude Code best practice** | explore → plan → code → commit | the plan (plan mode) | the person approves the plan. Claude shows evidence: test output or screenshots |
| **Böckeler (Thoughtworks)** | — | — | three levels: spec-first, spec-anchored, spec-as-source |

Sources:
- AI-DLC phases: AWS DevOps blog <https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle/>
- Intents, units, bolts, steering files and mob rituals: IBM <https://www.ibm.com/think/topics/ai-dlc>
- AI-DLC Workflows 2.0: phases <https://github.com/awslabs/aidlc-workflows/blob/main/docs/guide/00-introduction.md> · gates <https://github.com/awslabs/aidlc-workflows>
- Spec Kit: <https://github.github.com/spec-kit/> · <https://developer.microsoft.com/blog/spec-driven-development-spec-kit/>
- Kiro: <https://kiro.dev/docs/specs/concepts> · Quick Spec <https://kiro.dev/docs/specs/quick-spec/>
- Claude Code best practice: <https://code.claude.com/docs/en/best-practices>
- Böckeler: <https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html> · summary <https://infoworld.com/article/4171332/four-cutting-edge-tools-for-spec-driven-development.html> · Thoughtworks Radar <https://www.thoughtworks.com/en-au/radar/techniques/spec-driven-development>

Two notes on the sources:
- The AWS blog post would not load in full, so the phase details come from IBM and the awslabs repository.
- The blog describes three phases and Workflows 2.0 describes five. Treat the repository as the current version.

**Common pattern.** The steps are intent, then spec, then design, then small tasks, then build, then operate. Each step
leaves an artifact, and a person approves before the next step. The rules (constitution or steering files) live in the
repository. A decision log gets an audit record.

### 1.2 Map to SAF

| Generic phase | What SAF has today | What is missing |
|---|---|---|
| Ideation / intent | owner brief → archive; M6 already plans the **idea bank** (`/saf idea`) | a short **problem brief** per milestone: who it is for, the job, the outcome, the four risks (§2) |
| Constitution / steering | `CLAUDE.md` unbreakable rules, `.claude/rules/`, `DECISIONS.md`, standing orders | nothing important. SAF is stronger here (`docs:check`, orders read literally) |
| Requirements | specs with acceptance scenarios, `spec:matrix` | EARS form is optional. The scenario-to-test link already covers its purpose |
| Design (technical) | designer role, specs | — |
| **Design (UX/UI)** | `ui-frontend` skill, taste cards with `## Options`, `task:approve --pick`, impeccable companion | **no role makes mockups before the build, and no role reviews UX against heuristics or WCAG** — the owner's request |
| Tasks | cards, `touch`, `task:lint`, `task:next --parallel` (similar to Kiro's waves) | **definition of ready** is only implicit (card lint) |
| Construction | implementer, `task:verify` evidence, worktree lanes | — |
| Review | spec-reviewer, `task:review`, review stop, review backlog | a **UX review** axis |
| Analyze (consistency) | `task:lint`, `docs:check`, `spec:matrix`, `task:approve --check` | — |
| Operations | release-operator, owner-ordered deploys; M6 plans the live-action log and gates that need time after release | runtime monitoring is project-specific and out of scope |
| Learn / retro | `task:friction`, `task:report` | a **retro note** at milestone close, and **flow metrics** from the evidence |

**Conclusion.** SAF already covers more gates than Spec Kit or Kiro: proof before done, a reviewer who is not the
builder, and owner approvals pinned by hash. The real gaps are at the two ends:
- before the build: discovery, mockups and a definition of ready
- after the build: UX review, retro and metrics

---

## 2. Project-management practice for a solo owner with AI agents

Only practices that suit one owner plus agents are listed. Each is mapped to SAF.

| Practice | What the source says | Fit for SAF |
|---|---|---|
| **Small batches** | DORA 2025 names "working in small batches" among the seven capabilities that strengthen AI's effect. AI adoption raises throughput but still hurts stability | SAF already has this through card size caps (M ≤ 800 lines). Keep it, and cite DORA in the docs |
| **WIP limits / Little's Law** | cycle time = WIP ÷ throughput. Lowering WIP cuts waiting and task switching. The law holds only for a stable system | SAF has one card at a time per lane plus a lane cap. Add a **lane cap rule** (M6 `saf doctor` already caps lanes by disk) and an aging warning for a card started long ago |
| **Outcome vs output** | Torres puts a product outcome at the top of the opportunity solution tree. A feature-adoption metric is too narrow | the milestone file states the outcome ("Goal", "Owner can see"). The problem brief could add one measurable outcome |
| **Discovery vs delivery** | Cagan: discovery tests four risks (value, usability, feasibility, viability). Dual-track runs discovery and delivery at the same time | the idea bank plus a **discovery card type** (no product code, its output is a brief or mockup) fits SAF's card model |
| **Appetite, not estimates** | Shape Up: start from a fixed time budget, let scope vary, and "hammer" the scope to fit | SAF has no time estimates. Its **card budget** is the same idea measured in cards. No change |
| **Definition of done** | Scrum: a formal quality state that the increment must reach | SAF's DoD is stronger: `task:verify` plus evidence |
| **Definition of ready** | Scrum.org and Mountain Goat warn that a DoR can become a gate that stalls work or gives false clarity. It is not in the Scrum Guide | make it a **lint, not a meeting**: `task:lint` already refuses bad cards. Add a few ready checks: scenarios exist, mock picked for a taste card, open owner questions answered |
| **Risk register / pre-mortem** | Atlassian's pre-mortem: imagine at the start how the project fails, then plan for it | each milestone already has `## Risks`. Add a short pre-mortem prompt for the designer, with an owner and a trigger for each risk |
| **Retrospectives** | Start / Stop / Continue: three columns, a vote, 30–60 minutes | solo version: a **retro note** generated from friction rows, held cards, review fail kinds and backlog rows, plus three owner lines |
| **DORA four keys** | deployment frequency, lead time, change failure rate, time to restore. Read them together. A fifth metric, rework rate, was added in 2024 | most need production data. SAF can compute **proxies** from evidence (§5.2) |
| **Flow metrics** | lead time, cycle time, throughput, aging WIP | computable from `task:start` / `task:verify` timestamps |
| **A perception check** | in METR's 2025 study, experienced developers were 19% slower with AI tools but believed they were 20% faster | an argument for **measured** metrics from evidence instead of feelings. It is a snapshot of early-2025 tools |

Sources:
- DORA 2025: <https://research.google/pubs/dora-2025-state-of-ai-assisted-software-development-report/> · <https://www.splunk.com/en_us/blog/learn/state-of-devops>
- Little's Law: <https://www.infoq.com/articles/how-kanban-works> · <https://www.scrum.org/resources/blog/professional-scrum-kanban-p%73k-dont-just-limit-wip-optimize-it-post-1-3> · metric definitions <https://umbrex.com/resources/frameworks/project-management-frameworks/kanban/>
- Torres: <https://producttalk.org/opportunity-solution-tree>
- Cagan: <https://svpg.com/product-risk-taxonomies>
- Shape Up: <https://basecamp.com/shapeup/2.2-chapter-08>
- Definition of done: <https://www.scrum.org/resources/what-definition-done>
- Definition of ready: <https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide> · <https://mountaingoatsoftware.com/blog/the-dangers-of-a-definition-of-ready>
- Pre-mortem: <https://www.atlassian.com/team-playbook/plays/pre-mortem>
- Start / Stop / Continue: <https://www.atlassian.com/blog/development/retrospectives-atlassian>
- DORA four keys: <https://cloud.google.com/blog/products/devops-sre/using-the-four-keys-to-measure-your-devops-performance> · <https://www.atlassian.com/devops/frameworks/dora-metrics> · rework rate <https://www.ibm.com/think/topics/dora-metrics>
- METR: <https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/>

**Leave out:** sprints, story points, velocity, planning poker and stand-ups. They coordinate people. One owner with
agents gets the same effect from cards, gates and the SessionStart hook.

---

## 3. Product engineer and product design practice

### 3.1 The product engineer

- PostHog defines the product engineer as someone who owns *what* to build as well as *how*. They decide which change is
  worth making, ship it, measure whether it worked, and decide what comes next. The role is a split of responsibility,
  not a technology. <https://posthog.com/hogpedia/product-engineering>
- The top priority is solving users' problems. Product engineers talk to users and run experiments. Mindset matters as
  much as coding skill. <https://posthog.com/blog/product-engineer-vs-software-engineer> · <https://posthog.com/product-engineer/traits>
- **For SAF:** the owner plus the designer act as the product engineer. The missing piece is "measure whether it worked."
  A milestone could name one outcome signal and check it after release. This joins M6's "gates that need time after
  release".

### 3.2 Design process models

- **Double Diamond** (Design Council): Discover → Define (the problem) → Develop → Deliver (the solution). The first and
  third steps widen the options; the second and fourth narrow them. Published under CC BY 4.0.
  <https://designcouncil.org.uk/our-resources/framework-for-innovation> · <https://www.designcouncil.org.uk/our-resources/the-double-diamond/history-of-the-double-diamond/>
- **Jobs to be done:** people "hire" a product for a job (Christensen's milkshake study). The job story form is "When
  [situation], I want to [motivation], so I can [outcome]." Later work is by Moesta and Klement.
  <https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing> · <https://www.toptal.com/designers/product-design/jobs-to-be-done>
- **For SAF:** the problem brief is the first diamond. Two or three mock options, then the owner's pick, is the second
  diamond's widen-then-narrow step. It fits the existing taste card (`## Options`, `TASTE_LIMITS`, `task:approve --pick`).

### 3.3 Design critique and heuristic review

- **NN/g design review:** a list of usability strengths, plus a recommendation for each problem, rated on a simple
  3-point severity scale. A critique is separate: a conversation about whether the design meets its goals.
  <https://nngroup.com/articles/ux-expert-reviews/>
- **Nielsen's 10 heuristics:**
  1. visibility of system status
  2. match with the real world
  3. user control and freedom
  4. consistency and standards
  5. error prevention
  6. recognition rather than recall
  7. flexibility and efficiency
  8. aesthetic and minimalist design
  9. help users recover from errors
  10. help and documentation

  <https://www.nngroup.com/articles/ten-usability-heuristics/>
- **Critique pitfalls:** set roles and share context before the critique.
  <https://jakobnielsenphd.substack.com/p/design-crit>
- **WCAG 2.2:** nine new success criteria. The AA ones that matter most for agent-built UI:
  - Focus Not Obscured (Minimum), 2.4.11
  - Dragging Movements, 2.5.7
  - Target Size (Minimum), 2.5.8: at least 24 × 24 CSS px, with exceptions

  Some pages number Focus Not Obscured differently. Use the W3C page.
  <https://w3.org/WAI/standards-guidelines/wcag/new-in-22/> · <https://dequeuniversity.com/resources/wcag-2.2>
- **Automated accessibility checks:** `@axe-core/playwright` (`AxeBuilder`, `withTags` for WCAG A/AA). Automated checks
  find only part of the problems. Focus order and keyboard flow still need a manual or scripted pass.
  <https://playwright.dev/docs/accessibility-testing>

### 3.4 Design systems and tokens

- The W3C Design Tokens Community Group published its first stable format, **2025.10**, on 2025-10-28. It is a
  Community Group report, not a W3C Standard.
  <https://w3.org/community/design-tokens/2025/10/28/design-tokens-specification-reaches-first-stable-version/> · <https://www.designtokens.org/tr/2025.10/>
- **For SAF:** the `ui-frontend` skill already says "tokens, not values." A UX review can check that mockups and code use
  the project's token file, in DTCG format when one exists, and count raw hex or px values.

### 3.5 How AI tools make UI mockups

| Approach | What it produces | External API key? | Fit for SAF |
|---|---|---|---|
| **HTML/Tailwind mock pages written by the agent** + Playwright `page.screenshot({ fullPage: true })` | static HTML plus PNG per viewport | **No.** Runs locally. Playwright is the project's own dev dependency, not SAF's | **default.** Text-diffable, works offline, and the HTML can become the build's starting point |
| **Playwright MCP / CLI** (`@playwright/mcp`) | accessibility-tree snapshots plus screenshots for an agent | No | companion: SAF detects it, never installs it |
| **Claude Code artifacts** | a live private web page on claude.ai, published from the session | No API key (uses the person's claude.ai account) | optional "show the owner" channel for the same HTML |
| **v0** (Vercel) | React/Tailwind UI from prompts | the web app needs an account. API access is on paid tiers only. Billing is by tokens | describe only |
| **Figma Make** | prompt-to-app prototypes, can use the design system | a Figma account and plan, no key in the repository | describe only. For teams already in Figma |
| **Google Stitch** | UI screens, HTML/CSS (Tailwind) export, paste to Figma, `DESIGN.md` | a Google account (Labs, free with limits) | describe only |
| **Image models** (OpenAI GPT Image, Gemini "Nano Banana") | raster concept images | **Yes:** `OPENAI_API_KEY` (some accounts need organization verification); Gemini key from AI Studio. Gemini output carries a SynthID watermark | optional companion. The pack describes the provider and never stores the key (D-013, M7 risk) |

Sources:
- Playwright screenshots: <https://playwright.dev/docs/screenshots>
- Playwright MCP: <https://playwright.dev/docs/getting-started-mcp> · <https://playwright.dev/mcp/introduction>
- Claude Code artifacts: <https://code.claude.com/docs/en/artifacts>
- v0 pricing and API access: <https://v0.app/docs/pricing> · <https://vercel.com/blog/updated-v0-pricing>
- Figma Make: <https://figma.com/blog/introducing-figma-make/> · <https://help.figma.com/hc/en-us/articles/31304485164695-Create-a-Figma-Make-file>
- Stitch: <https://developers.googleblog.com/en/stitch-a-new-way-to-design-uis/> · `DESIGN.md` <https://siliconangle.com/2026/03/19/google-upgrades-stitch-ai-interface-development-tool/>
- OpenAI image generation: <https://developers.openai.com/api/docs/guides/image-generation>
- Gemini image model: <https://ai.google.dev/gemini-api/docs/models/gemini-2.5-flash-image>

Two cautions on the sources:
- OpenAI model names differ from page to page. Name only the provider, not the model.
- Third-party v0 plan prices conflict with Vercel's own page. Do not quote prices in SAF docs.

**Why HTML first:**
- An image model gives a picture that the builder must reinterpret.
- An HTML mock uses real fonts, real text (including Thai), real tokens and real breakpoints.
- axe can check an HTML mock before any product code exists.
- It needs no key, so it fits SAF's zero-dependency, never-store-keys stance.

---

## 4. Skill ideas people use with Claude Code and agents

The format is an open standard: a folder with `SKILL.md` (name plus description in the frontmatter). Only the metadata
loads at the start; the body loads when the skill is used. <https://agentskills.io/> · <https://agentskills.io/specification.md>

Official set: anthropics/skills holds `frontend-design`, `webapp-testing`, `web-artifacts-builder`, `theme-factory`,
`brand-guidelines`, `canvas-design`, `skill-creator` and others. <https://github.com/anthropics/skills/tree/main/skills>

Community directories:
- hesreallyhim/awesome-claude-code <https://github.com/hesreallyhim/awesome-claude-code>
- ComposioHQ/awesome-claude-skills <https://raw.githubusercontent.com/ComposioHQ/awesome-claude-skills/HEAD/README.md>
- travisvn/awesome-claude-skills <https://github.com/travisvn/awesome-claude-skills>

The star and install counts on registry pages conflict, so this note ranks by fit, not by popularity.

| # | Skill idea | Source | Use in SAF | Already in SAF? |
|---|---|---|---|---|
| 1 | **frontend-design**: a distinctive look, avoids the "generic AI look" (overused fonts, purple gradients) | anthropics/skills <https://www.skills.sh/anthropics/claude-code/frontend-design> | style rules for `uxui-producer` mocks | partly (`ui-frontend`, impeccable) |
| 2 | **webapp-testing**: test local web apps with Playwright | anthropics/skills (list above) | the screenshot step of the mock loop and the UX review | qa-runner does screenshots |
| 3 | **web-artifacts-builder**: multi-part HTML artifacts | anthropics/skills (list above) | mock pages as one self-contained HTML file | no |
| 4 | **theme-factory / brand-guidelines**: apply a consistent theme or brand | anthropics/skills (list above) | the token file feeds every mock | no |
| 5 | **web-design-guidelines** (Vercel): a UI review checklist (spacing, hierarchy, interaction). It *fetches its rules from the web at run time* | <https://tessl.io/registry/skills/github/vercel-labs/agent-skills/web-design-guidelines> | a model for the review checklist. Copy the idea, not the skill: SAF packs must not fetch | no |
| 6 | **impeccable** audit / critique / polish: audit is a technical report (a11y, performance, theming, responsive, anti-patterns) and fixes nothing. Critique is the design diagnosis. Polish is the last pass | <https://raw.githubusercontent.com/pbakaus/impeccable/main/skill/reference/audit.md> · <https://tessl.io/registry/skills/github/pbakaus/impeccable> | the UX reviewer reads impeccable's audit when present (D-029 companion) | companion |
| 7 | **ui-ux-pro-max**: a searchable database of styles, palettes and font pairs. It runs `scripts/search.py` (Python) | <https://github.com/nextlevelbuilder/ui-ux-pro-max-skill> | idea source for mock options. It runs a script, so it is a companion, not a pack (D-013) | no |
| 8 | **brainstorming** (superpowers): question the idea, explore alternatives, approve the design in sections before code | <https://claude.com/plugins/superpowers> · <https://tessl.io/registry/skills/github/obra/superpowers> | the problem-brief interview | partly (`/saf-plan`) |
| 9 | **writing-plans** (superpowers): small tasks with exact paths and verification | same | — | yes (cards) |
| 10 | **test-driven-development** (superpowers) | same | — | yes (`tdd`) |
| 11 | **Spec Kit `analyze`**: check spec, plan and tasks against each other and the constitution | <https://github.github.com/spec-kit/> | — | yes (`task:lint`, `docs:check`) |
| 12 | **Kiro EARS requirements** | <https://kiro.dev/docs/specs/concepts> | optional wording for scenarios | no (scenarios already) |
| 13 | **skill-creator**: create and evaluate skills | anthropics/skills (list above) | build and test the two new role skills | no |
| 14 | **Playwright MCP accessibility snapshot**: the agent reads the a11y tree instead of pixels | <https://playwright.dev/mcp/introduction> | the UX reviewer checks names, roles and focus order | no |
| 15 | **axe-core accessibility scan** (`@axe-core/playwright`) | <https://playwright.dev/docs/accessibility-testing> | the scored WCAG line of the UX review | no |

**What these skills have in common:**
- They design before they code.
- They avoid the generic look.
- They review against a fixed checklist.
- They prove the result with a browser.

SAF already has the TDD, plan and review ideas. The UI ones (items 1–7 and 13–15) are the gap.

---

## 5. Proposals for SAF M6

### 5.1 The two roles

#### `uxui-producer` (new agent template, optional role)

- **Job:** before a UI card is built, make 2–3 mock options that the owner can compare side by side.
- **Default output, no API key:**
  - `docs/design/mocks/<card-id>/<option>/index.html`: one self-contained page, Tailwind through a pinned CDN or the
    project's own CSS. It uses the project's token file and real copy in the UI languages (en, th).
  - `…/<option>/<viewport>.png` at 375 / 768 / 1280 px. They come from the project's own Playwright
    (`page.screenshot({ fullPage: true })`). With no Playwright, the HTML alone is the mock and the owner opens it.
  - `…/brief.md`: the job story, the screen states from `ui-frontend` (loading / empty / error / success / disabled),
    the tokens used, and what each option trades off.
- **Optional companions, which SAF detects and never installs** (in the style of `saf companions`):
  - impeccable, for critique of the options
  - Playwright MCP
  - an image-model provider for mood or concept images. The pack describes how the person sets their own key in an
    untracked env file. SAF never reads, stores or prints it (D-013, art-producer rule "never print API keys").
- **Rules:**
  - never edits product code; its `touch` is the mocks folder only
  - a mock is a taste card (`taste: true`, `## Options` within `TASTE_LIMITS`)
  - never overwrites an option the owner picked (M5 owner approvals)
- **Model:** a builder model (Sonnet tier). It makes things; the review is a separate role.

#### `ux-reviewer` (recommended name; the owner said "art-review")

- **Name:** M7 already plans `art-reviewer` for generated images. The owner's "art-review" asks for UX/UI review. Two
  similar names will confuse the router (`/saf`), so the recommendation is **`ux-reviewer`** for UI and **`art-reviewer`**
  for images in M7. This is an owner question with a recommended default (§5.4).
- **Job:** a read-only review of a mock (before the build) or of the built UI (after verify). It never edits.
- **Input:** the screenshots, the HTML or the running app (through qa-runner's run), the token file and the card's
  scenarios.
- **Output:** one short page, `docs/plan/evidence/…` or a review note, recorded with `task:review <id> pass|fail --kind ux`:

  | Axis | Scored how | Pass rule |
  |---|---|---|
  | Heuristics (Nielsen 10) | 0–3 severity for each problem found (NN/g scale) | no severity-3 problem |
  | Accessibility (WCAG 2.2 AA) | axe violations at the A/AA tags + manual: focus visible and not obscured, target ≥ 24 px, keyboard path, contrast | 0 axe A/AA violations; manual items ticked |
  | Design system | raw hex/px count vs tokens; components reused vs new | 0 raw values in new code (matches `ui-frontend`) |
  | States | each of the five states shown | all present |
  | Match to the picked mock | side-by-side screenshots of the pick and the build | the owner's pick is honoured or the difference is named |

  Answers are short words, as M7 asks for the art review page. Non-blocking findings go to the review backlog.
- **Separation:** a different model or context from the builder and the producer (M6 idea 11, builder/reviewer pairing).
  It counts as a review round, so review stop applies after `REVIEW_STOP.fails` failed rounds.

#### How they fit the SAF loop

```
problem brief (designer) ─▶ uxui-producer: 2–3 HTML mocks + screenshots   (taste card)
        ─▶ ux-reviewer on the mocks (cheap: catches a11y and heuristics before code)
        ─▶ owner pick: task:approve <id> --pick <option> --files <mock files>   (hash-pinned)
        ─▶ implementer builds the card (touch = product files; mock = reference)
        ─▶ task:verify (tests + screenshots + axe as card commands)
        ─▶ spec-reviewer (spec axis)  +  ux-reviewer (UX axis, scored page)
        ─▶ owner gate: sees the page + pick-vs-build screenshots, accepts or answers
```

The pieces that already exist are reused, so the new parts are two agent templates, one skill, a mocks folder
convention and a `ux` review kind:
- taste card
- `task:approve --pick`
- review stop
- the backlog
- qa-runner screenshots

### 5.2 SDLC phase artifacts SAF could add

| Artifact | Phase | Shape | How it is proved | Size guess |
|---|---|---|---|---|
| **Problem brief** | discovery (diamond 1) | `docs/plan/briefs/<M>.md`: who · job story · outcome signal · four risks (value / usability / feasibility / viability) · out of scope | plan check: a milestone with `status: active` links one; idea-bank promotion fills it | S |
| **Discovery card** | discovery | `kind: discovery`: output is a brief, a mock or a spike note; no product code; may close as "do not build" | `task:verify` checks the output file exists and the touch list holds no product paths | S |
| **Definition of ready** (as lint) | tasks | `task:lint` ready checks: scenarios named · taste card has a picked mock when UI · depends passed · no open owner question on it | errors refuse `task:start` (as now) | S |
| **Pre-mortem in `## Risks`** | planning | each risk: trigger · owner · what we do | designer template prompt; lint warns on a risk without a trigger | XS |
| **Retro note** | learn | `task:retro <M>`: generated from friction rows, held cards, review fail kinds, backlog opened vs closed, added cards vs budget; three owner lines (start / stop / continue) | written at milestone close next to `task:report` | S |
| **Flow metrics from evidence** | learn | in `task:report`: cycle time per card (start → verify pass) · throughput per milestone · first-verify pass rate · review fail rate (a change-failure proxy) · rework (added `review-bounce` / `fix` cards, like DORA's rework rate) · oldest card in progress (aging WIP) | computed only from evidence and the plan, never estimated; no dates as targets (the "no time estimates" rule) | M |
| **Outcome check after release** | operate | the milestone names one outcome signal; a time gate (M6 idea 18) asks the owner if it moved | owner gate | XS (rides on idea 18) |

**Not recommended:**
- EARS as a required format, since scenarios plus `spec:matrix` already do the job
- story points
- DORA deployment metrics computed by SAF, since the project's deploy system owns them

### 5.3 Overlap with M7's creative pack

| Item | M6 (core workflow) | M7 (creative pack) | Recommendation |
|---|---|---|---|
| `uxui-producer`, HTML mocks + screenshots | ✔ | — | **M6.** It is part of the UI build loop and needs no key |
| `ux-reviewer` (heuristics, WCAG, tokens) | ✔ | — | **M6.** Every UI project needs it, not only art projects |
| `art-producer` (template exists) / `art-reviewer`, generated images | — | ✔ | **M7**, unchanged |
| Image-model provider description (key handling) | optional mention | ✔ | **M7** owns the provider text. M6's `uxui-producer` links to it and works fully without it |
| Image ledger and image budget | — | ✔ | **M7** |
| Owner review page format (one page, short answers) | ✔ the scored UX page | ✔ the art review page | **build once in M6** as a generic "review page" layout. M7 reuses it for art. This removes a duplicate |
| Taste cards, never overwrite approved files | from M5 | from M5 | already shared. No new work |
| impeccable companion use | reviewer reads its audit | producer uses it for UI look | already D-029. Each role's template names when to use it |
| Reference images outrank documents | mocks: the picked mock outranks the spec's prose on look | ✔ | state the rule once (M6, for the picked mock). M7 extends it to art |

### 5.4 Questions for the owner (one each, with a recommendation)

1. **Role name:** (a) `ux-reviewer` for UI, with `art-reviewer` kept for images in M7 (recommended); (b) one
   `art-reviewer` that does both; (c) `art-review` as the owner wrote it.
2. **M6 is already large** (M6.md risk: nine ideas plus four comparisons). Options:
   (a) put the two roles plus the problem brief, ready lint, retro note and flow metrics into M6, and move the AEGIZOR
   comparisons and the drift probe to a later milestone (recommended);
   (b) add everything and raise the budget;
   (c) make a separate milestone for the AI-SDLC work, between M6 and M7.
3. **Screenshots need Playwright in the user's project.** Options:
   (a) use it when present, and otherwise the HTML-only mock and a note (recommended, keeps SAF zero-dependency);
   (b) make Playwright a prerequisite for UI projects.
