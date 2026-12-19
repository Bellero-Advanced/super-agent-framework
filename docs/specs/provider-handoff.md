# Shared SAF workflow for Claude Code and Codex

## Rules

1. Support claude (default), codex and both at init and upgrade. Codex uses AGENTS.md and a SAF skill that points to the same installed rules, roles and skill sources. Preserve existing instructions. Keep Claude assets as shared data even in Codex mode.
2. A read-only handoff discovers active cards from main and inspects the actual lane. Report worktree, branch, uncommitted paths, last commit, card, criteria, constraints, verification, review history and next action even without a handoff note. Never print file diffs or secrets from the environment.
3. Both providers use the same start, approval, verification, review and merge gates. A fresh reviewer may use either provider. A dirty implementation or stale evidence cannot be presented as ready. Provider selection never launches another CLI or transfers a chat.
4. Preserve existing installs on upgrade. Keep custom files, protect symlinks and avoid duplicate generated instructions. Document the two directions in English and Thai.

### A release in flight (T-M11-03)

A session that takes over in the middle of a release — the version commit pushed, the tag not yet made — sees only the cards today, or "No active cards. Run task:next from main.", and may start new work on top of a release that is waiting for CI. The facts are all local: the release log, the tags and HEAD.

5. `node tools/saf/bin/handoff.mjs` reads `docs/plan/releases.md` (`RELEASE_LOG`) of the main folder with `readReleaseLog`. A release is in flight when the **last** log line's version `v<version>` has no local tag (`git tag --list v<version>` prints nothing); older untagged lines are never reported. Then handoff prints, before anything else:
   - `Release in flight: v<version> (<M>) — logged <date>, no local tag v<version>`
   - the release commit: the newest commit reachable from HEAD whose subject equals `RELEASE.subject(<version>, <M>)`, by its short hash, and either `HEAD is the release commit` or `HEAD is <n> commits after the release commit`; when no such commit is reachable, `the release commit "<subject>" is not in HEAD's history`
   - `next: npm run task:release -- <M>` (the dry run, which says whether to wait for CI, tag or prepare again).
   No network: no fetch, no `gh`, no registry. With a release in flight and no active card, the line `No active cards. Run task:next from main.` is not printed; active cards are still printed after the release lines. A missing log, a log with no line, or a last line whose tag exists prints nothing new — the output is exactly as before. The `handoff()` export keeps returning the card array; the release facts come from a separate export (`releaseInFlight(root)` in `kit/tools-saf/lib/providers.mjs`).

## Acceptance scenarios

| ID | Given | When | Then | Test |
|---|---|---|---|---|
| BRIDGE-AC-01 | fresh project | init with either provider or both | matching entry points share one engine | unit |
| BRIDGE-AC-02 | existing user instructions | upgrade twice | no overwrite or duplication | unit |
| BRIDGE-AC-03 | interrupted lane | switch providers | same files, evidence, constraints and next action | unit |
| BRIDGE-AC-04 | failed review or dirty work | inspect handoff | verification required before independent review | unit |
| BRIDGE-AC-05 | a git project with SAF and a bare origin, a release log whose last line is v1.1.0 (M2) and an earlier untagged line v1.0.0; (1) HEAD is the commit `chore(release): v1.1.0 (M2)`, no tag, no active card; (2) two commits after it; (3) the tag v1.1.0 exists; (4) no release log; (5) as (1) with the origin remote removed | run `tools/saf/bin/handoff.mjs` | (1) the first line names v1.1.0 (M2), then `HEAD is the release commit`, then `next: npm run task:release -- M2`, and no `Run task:next` line; v1.0.0 is not named; (2) `HEAD is 2 commits after the release commit`; (3) and (4) the output equals the output before the card; (5) the same lines as (1) — nothing needs the network | unit |

BRIDGE-AC-05 fails on the code before T-M11-03: handoff prints only the cards or the `Run task:next` line.
