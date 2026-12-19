# Spec — SAF in Google Gemini

## 1. Purpose

Resume existing work using a Gemini-capable agent that reads project instructions. Extend [provider handoff](provider-handoff.md) using [Google's CLI migration guide](https://antigravity.google/docs/cli/gcli-migration/) for project context conventions.

## 2. Rules

1. Both `saf init` and `saf upgrade` accept `--provider gemini` and `--provider all`. Gemini adds GEMINI.md and the shared SAF skill entry points. All adds the Codex integration too. Preserve default Claude, explicit Claude, Codex and the meaning of `both` (Claude and Codex). Keep shared Claude assets in every mode. Bad selections fail before installation.
2. Gemini alone does not install Codex hooks, AGENTS.md or Codex agents. Give the correct first setup or resume instructions for the selected provider. GEMINI.md points to the installed CLAUDE.md, plan, orders, source roles, path rules, skills and command workflow. Tell the agent to read the assigned role and respect its tool limits, effort and risk, to stop for missing capabilities, and to apply rules manually. No claim that Claude or Codex commands, hooks or delegation run automatically.
3. `node tools/saf/bin/gemini.mjs sync` after setup or skill changes adds missing shared skill entry points from installed sources. Link each role to its existing source by a path convention or generated mapping. Mixed installs use one set of shared skills. A Gemini session must have a provider-neutral SAF entry or a Gemini-specific one alongside existing Codex instructions. Preserve user edits and existing project policies across installation, sync and upgrade. Report conflicts with guidance. Never write through linked destinations or copy linked skill sources.
4. Use the existing read-only handoff from main or a lane. Preserve uncommitted work and pending approvals. Keep dirty or stale work out of review, honor review holds, require fresh read-only independent review and use the same verify, diff, review and merge commands. Document the conservative re-verification when source and evidence are committed together after verify.
5. Include this project's generated Gemini entry points, sync instructions and English and Thai README examples for setup, upgrade and switching. No external calls, credentials, client installation or settings changes.

## 3. Data

Provider choices live in `kit/tools-saf/lib/providers.mjs`. Share the existing role and skill sources and the handoff evidence format.

## 4. Edge cases and errors

A preserved custom entry may need a manual reference. Show the path and the handoff command without printing its contents. Repeating sync is safe even when setup has installed only the setup skill.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| GEM-AC-01 | fresh projects | run the installer with Gemini, all, the legacy choices and an invalid selection | only requested integrations appear, help and next actions fit, invalid selection leaves the project alone | integration |
| GEM-AC-02 | custom GEMINI.md and skill plus installed role and skill sources | upgrade, sync repeatedly and add a skill | custom bytes survive with guidance, new skill is available once, role and path rules resolve, repo entry points match the generated ones | integration |
| GEM-AC-03 | linked Gemini file or skill directory and a linked skill source | install or sync | no target is overwritten or imported through a link, unsafe destinations are reported | unit |
| GEM-AC-04 | Gemini-enabled temporary Git project with a real lane | run the documented handoff from both folders while dirty, verified and held | same card and lane, accurate next actions, held work stops and no files change | integration |

The current installer rejects Gemini and all. No Gemini entry point or sync command exists. The legacy assertions protect the existing provider contract.

## 6. Out of scope

Model selection, paid client tests, native hook adapters and new permission grants.
