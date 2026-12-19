# M<n> — problem brief

Copy this file to `docs/plan/briefs/M<n>.md` (files starting with `_` are ignored by the engine) and set `brief: docs/plan/briefs/M<n>.md` in the milestone file. One page: the designer writes it before the cards, and the {{owner}} can read it in a minute. The plan check requires the five headings for the user, job story, outcome signal, risks and scope.

## Who it is for

One or two lines: the person and the situation they are in.

## Job story

When <situation>, I want to <motivation>, so I can <outcome>.

## Outcome signal

Describe the one thing you can see or count to judge success. Write it as one paragraph. `task:report` and `task:watch` use the full paragraph.

## Measurement

Fill in any of these optional fields to explain how to judge the outcome.

- Baseline: What you observed before the change.
- Target: What you expect to observe if the change works.
- Source: Where you will get the evidence.
- Decision rule: What you will do for each result.

## The four risks

Name each in a line, and what would settle it. A risk that needs finding out first becomes a discovery card (`kind: discovery`).

- Value: will they want it?
- Usability: can they use it?
- Feasibility: can we build it?
- Viability: does it work for the {{owner}} and the project (cost, upkeep, rules)?

## Out of scope

- What this milestone will not do.
