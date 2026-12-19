# Roles

Each enabled role becomes `.claude/agents/<role>.md` with a full model id, an effort level and (for restricted roles) a
tool list; with `models.effort: by-size` some roles also get a second file, see [Variant agent files](#variant-agent-files).
`docs:check` fails when an agent's model differs from `saf.config.json`.

| Role | Tier | Lane | Effort | Tools | Does |
|---|---|---|---|---|---|
| `designer` (core) | planner | main | high | Read · Grep · Glob · Write · Edit · Bash | milestones, cards, specs; never product code |
| `spec-reviewer` (core) | planner | main | high | Read · Grep · Glob (read only) | compares a passed card with its spec; pass/fail + every mismatch |
| `implementer` (core) | builder | code | high | all | one card: tests first, code inside `touch`, `task:verify` until it passes |
| `qa-runner` (core) | builder | code | medium | Read · Grep · Glob · Bash | real runs and real numbers; never fixes code to pass |
| `art-producer` | builder | main | medium | Read · Grep · Glob · Write · Edit · Bash | briefs → generation → post-processing → asset log |
| `art-reviewer` | planner | main | high | Read · Grep · Glob · Write · Bash | checks the brief, references, quality, consistency and rights in one Markdown review before owner approval. See [the creative pack](packs.md#creative) |
| `db-guardian` | builder | code | high | all | migrations, access rules, data fixes rehearsed on test databases |
| `release-operator` | builder | main | medium | Read · Grep · Glob · Write · Edit · Bash | the only role that touches live systems, on explicit owner order |
| `security-auditor` | planner | main | high | Read · Grep · Glob · Bash | audits by severity; fixes go through cards |
| `data-engineer` | builder | code | high | all | pipelines, evaluations, model integrations with measured results |
| `uxui-producer` | builder | main | medium | Read · Grep · Glob · Write · Edit · Bash | HTML mock options of a screen (the `TASTE_LIMITS` range in `tools/saf/lib/reviews.mjs`) in the card's mock folder, with screenshots when the project has Playwright; `task:mocks` checks the set; never product code |
| `ux-reviewer` | planner | main | high | Read · Grep · Glob · Write · Bash | scores mocks and built screens on heuristics, WCAG 2.2 AA, tokens, states and the picked option on one review page; recorded with `task:review --axis ux --page`; never edits product code or mocks |
| `content-writer` | builder | main | medium | Read · Grep · Glob · Write · Edit | user-facing copy and translations through i18n |

**Tier** picks the model from the preset ([model-presets.md](model-presets.md)). **Lane** is the default lane: it decides
where the role's cards run in parallel mode ([card-lifecycle.md](card-lifecycle.md#parallel-lanes)); a project can move a
role to the other lane, see [Moving a role to the other lane](#moving-a-role-to-the-other-lane).

## Moving a role to the other lane

`roles.lanes` maps a role name to `code` or `main` (default `{}`: every role keeps the lane of the table above):

```json
"roles": { "enabled": ["art-producer"], "lanes": { "art-producer": "code" } }
```

The useful move is into the code lane. Cards of a main-lane role such as `art-producer` (long image generation) work in
the main folder one at a time and block every other main-folder card, although their files are separate. In the code lane
a card started with `task:start <id> --worktree` gets its own git worktree and branch and runs beside other cards. Moving a role into the main lane is allowed too:
its cards then queue in the main folder.

- **Why it is safe.** A code-lane card works in its own worktree on its own branch; `task:verify` there counts files from
  the lane's start commit, so cards cannot mix; `task:merge` brings lanes back one at a time behind the merge checks; cards
  whose `touch` overlaps still wait for each other.
- **What it costs.** One checkout plus the lane install step (`workflow.laneInstall`) per card, disk for large media in
  every worktree, and git cannot merge generated binary files when two branches change the same file (the `touch` check
  prevents that inside the plan, not outside it). Generated media must be committed on the lane branch to reach main
  through `task:merge`; untracked or gitignored output stays in the worktree.
- **Locked roles.** `designer`, `spec-reviewer` and `release-operator` cannot move. The designer edits plan files that the
  main folder reads (cards on a branch stay invisible to `task:state` until merged), the spec-reviewer is read-only and
  runs no cards, and the release-operator acts on live systems and must work from the merged main folder. A custom role
  is not listed in `roles.lanes`: its lane is `roles.custom[].lane`. `saf config --check` and every engine run refuse a
  key that is locked, custom or unknown.
- **What does not change.** The main-folder lane stays one card (`workflow.lanes.main` is 1). With `workflow.worktrees`
  off or `workflow.lanes.code` 0 every card works in the main folder, whatever `roles.lanes` says. A key for a role that
  is not enabled has no effect. A card already in progress keeps its folder; the setting applies to the next start.
  There is no per-machine override.

## Variant agent files

Claude Code fixes a subagent's effort in its agent file, so a card that should run at another effort needs a second file.
With `models.effort: by-size` ([config-reference.md](config-reference.md#models)) setup writes, besides `<role>.md`, one
file `.claude/agents/<role>-<effort>.md` for every enabled role whose effort in the effort table (`EFFORT_BY_SIZE` in
`lib/config.mjs`, SAF's decision [D-016](DECISIONS.md)) differs from its effort in the table above, and for every such effort.
With today's table those are `implementer-medium` and `designer-medium`.

- **What is in it.** The same agent at another effort: the same model, tools and instructions as `<role>.md`, `name:
  <role>-<effort>`, and a description that starts with "Same as <role> at <effort> effort — use it only when task:start
  names it."
- **Who uses it.** `task:start` names the agent for each card: the variant when the card's size gets a lower effort in
  the table, otherwise the role's own agent; the main session starts that agent. When a designer variant exists,
  `/saf-plan` hands plan work to `designer-medium` and keeps `designer` for large design work (a plan that adds a new
  spec file, or a decision row that affects more than one card).
- **No file.** `models.effort: fixed` (the default) writes none. A role with an effort in `models.overrides` gets none
  either: every card of that role uses the override, which `<role>.md` already carries.
- **Upgrade and checks.** `saf upgrade` writes missing variant files and removes unedited ones that are no longer
  planned (a role disabled, the mode back to `fixed`); an edited one is kept and listed. The base files `<role>.md`
  change only when setup runs again. `docs:check` accepts `<role>-<effort>.md` of an enabled role when `effort` in its
  frontmatter equals the suffix and `name` equals the file name. A custom role may not be named like a variant.

### Strong agent files

With `models.pairing: on` ([config-reference.md](config-reference.md#models)) setup also writes
`.claude/agents/<role>-strong.md` for every enabled builder role that works in the code lane, and
`.claude/agents/spec-reviewer-strong.md` when `spec-reviewer` is enabled. The model is `models.planner` (or the planner model of the preset) and the efforts come from `PAIRING` in `lib/config.mjs`; the instructions are those of `<role>.md`, and the description starts with
"Stronger <role> — the planner model at <effort> effort".

- **Who uses them.** `task:start` of a card with `risk: high` names the strong builder of the card's role and
  `spec-reviewer-strong`, and records them in the evidence (`started.agent`, `started.reviewer`). After `PAIRING.escalateAfter`
  failed review rounds, the next `task:start --restart` and the fail message of `task:review` name the strong builder for the
  fix and say the reviewer must be a new agent. The review stop rule is unchanged: a held card stays held.
- **Always a new reviewer.** The reviewer is never the builder and has not seen the builder's session; `/saf` says so.
- **No file.** `models.pairing: off` (also when the setting is missing) writes none; a new setup writes `on` unless the person answers otherwise. A role that is disabled gets none.
- **Same model.** When the planner model equals the builder model, the strong agent differs only in effort.

## Custom roles

```json
"roles": {
  "enabled": ["db-guardian"],
  "custom": [{ "name": "level-designer", "description": "Designs levels: layout, pacing and encounters.", "tier": "planner", "lane": "main", "effort": "high", "focus": "playable greybox first" }]
}
```

`name` is lower-case with dashes. `tools` (comma list) restricts tools; `readOnly: true` makes `docs:check` enforce
Read/Grep/Glob only. Per-role model or effort: `models.overrides: { "qa-runner": { "effort": "low" } }`.

## Reports

Agents report in `roles.reportLanguage` (English by default — fewer tokens); the main session talks to you in your chat
language.
