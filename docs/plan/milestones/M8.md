---
id: M8
title: "Ideas, machine care and live work"
status: planned
budget: 12
cards: []
gates:
  - id: cards
    text: every card of M8 passed task:verify and has a spec review pass round recorded with task:review
  - id: owner-slice
    text: the owner has tried the idea bank (/saf idea) and saf doctor on his own machine
    slice: 6
  - id: matrix
    text: every acceptance scenario of the M8 cards has a passing test
    run: ["npm run spec:matrix -- --check"]
  - id: lint
    text: every card that has not started yet passes card lint
    run: ["npm run task:lint"]
  - id: project-checks
    text: the project's own checks pass on Linux, macOS and Windows (CI matrix green)
    run: ["npm test"]
  - id: owner
    text: the owner tried the idea bank, saf doctor, pause and resume, the live-action log, the privacy lint and the self-driving loop template in this repository and accepts them
---

# M8 — Ideas, machine care and live work

Not planned in cards yet. This was the scope of M6 until the owner's order of 2026-12-12 made M6 the AI-SDLC milestone
([D-031](../../DECISIONS.md), proposed). The designer writes the cards when the owner picks the order and says Go;
`budget: 12` and `slice: 6` are the designer's proposal (M5's size) and are confirmed or changed at Go. Sources:
[M5 brief](../../archive/M5-owner-brief.md) groups C and D and §3, and the roadmap rows of the
[December 2026 field feedback](../feedback/field-2026-12.md).

## Goal

Ideas stop entering the plan by accident, the machine stays healthy during long milestones, a paused project can be
resumed from one note, lanes do not sit idle, and every live action leaves a record the owner can audit.

## Owner can see

- `/saf idea …` files an idea in the idea bank with the fixed criteria; only he moves one into a milestone
- `saf doctor` tells him free disk, leaked temp folders and lane room before heavy runs
- `saf pause` / `saf resume` close and reopen the work with one resume note
- every live action in a log row: who ordered it, the dry run, the result, how to roll back
- free lanes picked up without him asking (the self-driving loop template)

## Scope

- **Idea bank** (brief idea 8, AEGIZOR PD-180 · PD-190, GPS GD-79): an inbox outside the plan, fixed criteria per
  idea, a rejected list with reasons, only the owner promotes, a generic version plus a `/saf idea …` route
- **`saf doctor` and machine hygiene** (idea 9): free disk before heavy runs, lane cap by free disk, leaked temp
  folders, Docker prune advice (keep build cache); compare with `measure.mjs`
- **`saf pause` / `saf resume`** (idea 10): close lanes (branches stay), write a resume note, clean build outputs
- **Builder/reviewer model pairing** (idea 11, AEGIZOR PD-276, GPS GD-52, field feedback **E9**: same-model fix rounds
  kept failing; the second round went to a stronger model with a fresh reviewer): never the same model or context;
  high-risk areas raise reviewer effort — checked against D-016, D-020 and the review stop rule D-025 first, new rows
  only where they differ
- **Live-action log** (idea 13, GPS gate ⑨): one append-only row per live action, a gate that every `live: true` card
  (M5 standing orders) has its row
- **Drift probe** (idea 15, GPS GD-92 · GD-64): compare documented rules with the live system
- **Privacy and data lint** (idea 16, GPS GD-82 · 86 · 87 · 91 · 93): personal data in fixtures, screenshots, store
  images and logs; a gate before a repository goes public. M6's mock screenshots are a new input for it
- **Self-driving loop template** (idea 17, field feedback **G4**: lanes sat idle because the main session acts only on
  an event): hard stops — live work, 5 failed fixes in a row, an owner-only question; a built-in lane check and the
  rule "dispatch free lanes before writing a report"; and the second half of **G3**: a card that only watches (a
  7-day watch) must not hold a lane for days
- **Gates that need time after release** (idea 18): for example 7 clean days in a row; field feedback **E12**: a
  fallback check when a scheduled run did not fire (manual dispatch when no run started within the expected window);
  the research note's **outcome check after release** (the milestone's problem brief names one outcome signal, and
  a time gate asks the owner whether it moved)
- **AEGIZOR comparisons** (brief §2 "Other mechanisms"): e2e scope by touched files vs `testMode`; per-lane ports and
  test DB names vs `task:env` (with M6's lane-isolation rule for tests, field feedback G8, as the docs side); a
  heavy-run queue gated by load per core vs `measure.mjs`; the deploy gate (full e2e, retry on known transient
  errors, staging-only) — each becomes a card only where SAF lacks it
- The decision rows reversed in GPS (GD-03→36 and others) and the waived proof (GD-45) are inputs for the designer's
  rules on "a decision that reverses another names it"

## Risks

- **Large:** nine ideas plus four comparisons plus three feedback rows. Trigger: the cards do not fit 12. What we do:
  the designer moves the comparisons and the drift probe first and asks the owner once, as the budget rule asks
- **Touches the machine:** `saf doctor` and pause touch disk, Docker and worktrees. Trigger: any command that deletes.
  What we do: read-only by default, every change behind an explicit command
- **A loop that runs by itself:** the self-driving template can start work nobody looked at. Trigger: a card starts
  without a human event. What we do: the hard stops above, and the standing orders of M5 decide what it may do
