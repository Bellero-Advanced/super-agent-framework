# M5 brief: lessons from two real projects (owner order 2026-12-08)

> Input for the `designer` to write milestone **M5** (cards + specs) and add the decision rows. This is **not** a plan
> yet. The owner said Go on the direction below in chat on 2026-12-08. The designer writes M5, shows it, and waits for
> Go as usual. This file is a handoff note from the AEGIZOR session. Delete it, or move it to the archive, once M5 is
> written.

## Owner orders (2026-12-08, in chat)

1. Bring the experience of building AEGIZOR into SAF: the game, the SDLC, the card system, the idea bank and the rules.
   Also bring the experience of the second project (`gps_thailand_application`, §3). Work until SAF is complete.
2. **All idea groups in §2 are in scope**, groups A–D.
3. **Order:** these new ideas come first, as M5. The existing M4 (skill packs and reinstall, D-019 open) comes after.
   Re-number if you prefer, but the new work runs first.
4. **Release:** follow D-015 fully. Once a milestone passes every guard, SAF pushes, tags, creates the GitHub release
   and publishes to npm by itself.
5. Work happens in sessions opened in this folder, not from the AEGIZOR session.

## 1. Where the lessons come from

- **AEGIZOR** (`../aetherfall-broken-pantheon`), a 2D browser MMORPG built on an earlier copy of this card system
  (`/toh`, `tools/workflow/src/*.ts`).
  - **Size:** 2,497 commits from 2026-11-11 to 2026-12-08, about 330 cards, and 277 decision rows (`PD-*`).
  - **Paused by the owner on 2026-12-08** at M1 224/226. The owner's words: a month of work with no visible progress,
    while scene, map and character art still needed many fixes, at a high token cost.
  - That pause is the most important lesson. The engine proved every card, yet it still let a milestone grow to 226
    cards without the owner seeing the game get better.
- **GPS Thailand** (`../gps_thailand_application`): a fleet-tracking product (web + mobile + Supabase + Traccar) built
  since 2026-08-07, also on the `/toh` system. Findings are in §3.

## 2. Idea groups (all picked by the owner)

### A. Stop bloat; let the owner see progress (highest value)

1. **Card budget per milestone.**
   - The milestone file states a planned card count.
   - `task:state` and the report show planned vs added cards, and **why each was added** (review bounce, fix, new
     scope).
   - Past a threshold, the main session must ask the owner: continue, cut, or split.
   - Evidence: AEGIZOR M1 was planned as a "vertical slice" and ended with 226 cards, many of them `fix`/`retry` cards
     from flaky e2e and art rework.
2. **An owner-visible slice early in every milestone.**
   - A gate that something the owner can see, use or play exists before the first N cards are done.
   - The milestone report leads with "what the owner can see that is new", not card counts.
3. **Taste-judged work** (art, scenes, game feel, UI look).
   - Before building a pipeline around it: a cheap sample, an early owner look, and 2–3 options side by side
     (AEGIZOR PD-213).
   - Stop rule: after 2 failed fix rounds on the same thing (review or art), stop and ask the owner with options. Do not
     run a third round (AEGIZOR T-M1-263, PD-277: the town plaza art failed review twice, then the owner deferred it).
4. **Cost and token view per milestone.** Agents spawned, review rounds, and reruns of verify and merge, so the owner
   can see where effort goes (AEGIZOR PD-253 token saving).

### B. Owner approvals, review backlog, card lint

5. **Owner approval file** (AEGIZOR `tools/workflow/src/approval-write.ts`, `pnpm approval:write`).
   - Records the owner's words and the pick, and binds them to the sha of each approved file.
   - A card criterion fails if an approved file changed after approval.
   - Only the main session writes it, never by hand.
6. **Review backlog** (AEGIZOR `docs/plan/review-backlog.md`, PD-224).
   - Low-severity reviewer findings do not open a new round. They go into a table (from card, file, note).
   - The designer folds them into the next card that touches that file.
   - SAF has per-milestone review notes but no rolling backlog.
7. **`card:lint` before start** (AEGIZOR `tools/workflow/src/card-lint.ts`).
   - A `dont_touch` entry that shadows a `touch` entry is an error.
   - Criteria commands must exist.
   - Tests that read files in `touch` are listed.
   - `task:start` refuses a card with errors.
   - SAF has designer pre-run (`prerun.mjs`) but no static lint.

### C. Idea bank

8. **Idea bank** (AEGIZOR `docs/v2/15-idea-bank.md`, PD-180, PD-190).
   - An inbox that is not part of the plan. Every idea answers fixed criteria (AEGIZOR used fun, retention, cost).
   - Only the owner moves an idea into a milestone.
   - A "rejected" list with reasons, so ideas are not proposed again.
   - Each accepted idea is adapted to the project's own world or system first. SAF needs a generic version, plus a
     `/saf idea …` route.

### D. Machine, pause, models, creative pack

9. **`saf doctor` and machine hygiene.**
   - Free disk check before heavy runs, and lane cap by free disk: each worktree is a full checkout, about 7.5 GB in
     AEGIZOR.
   - Detect tests that leak temp dirs (AEGIZOR leaked `/tmp/map-forge-*` and `/tmp/tmp.*` copies).
   - Docker prune advice: keep build cache.
   - Evidence: disk hit 100% during a deploy on 2026-12-07.
10. **`saf pause` / `saf resume`.** Close lanes (the branches stay), write a resume note (milestone, cards in progress,
    what waits for the owner), and clean build outputs. This is what was done by hand when AEGIZOR paused.
11. **Builder/reviewer model pairing** (AEGIZOR PD-276).
    - Builder and reviewer are never the same model or context.
    - A high-risk area (money, auth, personal data, keys, security) raises reviewer effort.
    - Check this against SAF D-016 and D-020 before adding anything.
12. **Optional creative pack.**
    - Roles: `art-producer` + `art-reviewer`. SAF has an `art-producer` template, but no reviewer.
    - Reference images outrank documents; every generated image is ledgered; owner-approved art is never overwritten;
      the art review must pass before the owner sees anything (AEGIZOR PD-203, `docs/ART-BIBLE.md`).
    - Owner review pages (one page, answer with short words).

### Other AEGIZOR mechanisms worth comparing (the designer checks whether SAF already covers them)

- **e2e test scope by touched files**, with a known blind spot (AEGIZOR `tools/workflow/e2e-scope.json`,
  `verify-scope.ts`, PD-199) vs SAF `testMode`.
- **Per-lane ports and test DB names** (AEGIZOR `lane-env.ts`, `local-db.ts`, `pnpm task:env`).
- **Heavy-run queue gated by load per core** (AEGIZOR `measure-core.ts`, PD-253 ②) vs SAF `measure.mjs`.
- **Deploy gate:** full e2e before deploy; retry on known transient cloud errors; staging-only rule.
- **"Card per system" sizing** for big milestones (AEGIZOR PD-243) vs SAF D-021 (sizes M/L).

## 3. GPS Thailand findings

This comes from a read-only survey on 2026-12-08. GPS uses `GD-*` decision ids. It confirms groups A–D from a second
project, and adds new items.

**Confirms the earlier groups:**

- **`card:lint`.** Same as idea 7, with extra rules: `pipe` and `pipe-early-close` (a pipe can hide a failure) and
  `touch-tests` (`tools/workflow/src/card-lint.ts`).
- **Approval file.** Same as idea 5 (`approval-write.ts`; an example is `docs/design/mocks/dlt-console/approval.json`).
- **Review backlog.** Same as idea 6, with two additions:
  - one cleanup card at the end of each milestone (GD-36);
  - findings that a tool could catch are tagged `[lintable]` and become a check in the next card that touches that tool
    (GD-51).
  - The record shows 38 round-2 and 5 round-3 review sections. Proposed rule: a third round triggers a check of the
    spec.
- **Idea bank.** Same as idea 8 (`docs/product/idea-bank.md`, GD-79).
- **Art reviewer, image budget and ledger.** Same as idea 12 (`.claude/agents/art-reviewer.md`,
  `tools/image-gen/{budget.json,ledger.jsonl}`).
- **Builder and checker on different models.** Same as idea 11 (GD-52).
- **Milestone sprawl.** Same as idea 1: M4 grew to 74 cards, M2 and M3 are paused, M5 went back to planned, and 152
  commits landed in one day.

**New items:**

13. **Live-action log.** An append-only row per live action: who ordered it, the dry run, the result, and how to roll
    back. A gate checks that every live card has a row (`docs/ops/release-log.md`, GPS M4 gate ⑨). SAF's release log
    covers only version tags.
14. **Standing orders with explicit exceptions,** so the AI does not "interpret" owner orders (GD-38, GD-44, GD-66).
    One live action was taken with no order covering it.
15. **Drift probe.** Compare documented rules with the live system. GD-92: a server cron job deleted data against a
    CLAUDE.md rule. GD-64: a feature dropped out of production and nobody noticed.
16. **Privacy and data lint.** Check fixtures, screenshots, store images and logs for personal data such as licence
    plates and coordinates, and add a gate before a repo goes public (GD-82, 86, 87, 91, 93).
17. **Self-driving loop template.** A loop prompt with hard stop rules: live work, 5 failed fixes in a row, or a
    question only the owner can answer (`.claude/loop.md`).
18. **Gates that need time after release,** for example 7 clean days in a row (GPS M4 gate ⑩).
19. **Domain packs to consider.** Each is optional and needs only a skill, a rule or a checklist:
    - mobile store releases: EAS, TestFlight, Play rollout % (GD-70), store listings;
    - external hardware and protocol quirks, and third-party binaries that must not be edited;
    - owner-only feature switches for regulated integrations (GD-83);
    - maintenance windows (GD-69) and disaster-recovery / backup runbooks (GD-96);
    - submodules where a push deploys production.

**Pain worth a rule:** decisions reversed (GD-03→36, GD-02→52, GD-15→57), and proof waived when real counters could
not be read (GD-45).

## 4. Suggested shape (the designer decides)

- Too much for one milestone. Proposed split:
  - **M5** = group A + idea 3 (taste/stop rule) + ideas 5, 6, 7 + 14. These change how every project runs.
  - **M6** = ideas 8, 9, 10, 11, 13, 15, 16, 17, 18.
  - **M7** = creative and domain packs (12, 19), building on M4 skill packs.
- Apply idea 1 to SAF itself: give each milestone a card budget, and lead each report with what the owner can now do.
