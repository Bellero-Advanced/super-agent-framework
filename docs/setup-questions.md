# Setup questions

The interview `/saf-setup` runs, grouped in this order — each question shows a recommended default, and you can answer
"use the recommendations for the rest" at any point (except "Install this pack?" in item 5, which has no recommended
answer and is asked for each pack):

1. **Language and people** — chat language · document language (en / th) · how agents address you (owner title) · UI languages and i18n
2. **Project** — name · pitch · users/market · domain · type (web-app/SaaS · mobile · game · API · ERP · data/AI · library/CLI · other) ·
   stage (idea · prototype · MVP · production) · rigor (light · standard · strict)
3. **Stack** — package manager (pnpm · npm · yarn · bun · none) · the real typecheck/lint/test/e2e/build commands · database ·
   monorepo · submodules
4. **Models** — preset (Max · Balanced · Economy · Custom) · default session model ([model-presets.md](model-presets.md)) · effort
   (`fixed` · `by-size`, recommended `fixed`: `by-size` gives M cards a lower effort and adds agent files — [roles.md](roles.md#variant-agent-files)) ·
   pairing (`on` · `off`, recommended `on`: a card with `risk: high` gets a stronger builder and reviewer — [roles.md](roles.md#strong-agent-files))
5. **Roles and skills** — optional library roles · a custom role · report language ([roles.md](roles.md)) · optional skill
   packs (ui-frontend · db-migrations · performance · i18n · mobile · game — [skills.md](skills.md)) · skill packs from
   your own folder, and the packs SAF ships (`saf pack list`): each is shown with `saf pack show` or `saf pack add` first and
   installed only after you answer yes, with no recommended answer
6. **Workflow** — parallel lanes and caps · side lanes (on/off, how many at a time) · moving a role to the other lane
   (only with lanes on) · solo paths · ports and test database per lane · test mode (how often the full suite runs —
   `every-card` · `targeted` · `milestone`, recommended `milestone`) and the command that runs only some test files ·
   measure lock · performance budgets · card size caps (M / L, one table for every rigor) · merge checks
7. **Policies** — push · deploy (target, exceptions) · protected and auto-deploy branches · no force-push · env files ·
   forbidden and owner-only paths · external services
8. **Token saving and the first milestone** — token-saving mode · the goal of M1

Always on, not asked: no time estimates (gates, not dates) · "done" needs real run evidence.

Every option comes with four short lines — what it is · good for · cost · pick it when — printed by
`node tools/saf/bin/saf.mjs choices --group <1-8|flow> --lang <en|th>`, and the confirm step lists every setting the
interview did not ask, with where to change it, from `node tools/saf/bin/saf.mjs choices --not-asked --lang <en|th>`.

The complete table — every question, the `saf.config.json` key it sets, the options and the recommended default — lives in
one place, the skill's own reference: [`kit/claude/skills/saf-setup/questions.md`](../kit/claude/skills/saf-setup/questions.md).

## Example answers file

See the end of [questions.md](../kit/claude/skills/saf-setup/questions.md#example-answers-file).
