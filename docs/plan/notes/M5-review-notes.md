Moved to docs/plan/review-backlog.md on 2026-12-08 (D-026); this file is history.

# M5 review notes (non-blocking, batched for the designer at milestone end)

## T-M5-01 (round 2 pass)

- low · `kit/tools-saf/lib/release.mjs:38-40` — the local secret table is a smaller copy of `run.mjs` `PATTERNS` (no database URL, webhook URLs, `authorization:` header, `?token=`/`?key=` query). Move the secret-name regex, minimum length and patterns into `config.mjs` and use one table in both modules.
- low · `release.mjs:575` — masking uses `ctx.env ?? process.env` but the check always runs with `process.env`; remove `ctx.env` or pass the same environment to the check.
- low · `release.mjs:569-574` — after a timeout Node's error message replaces stderr, so only stdout is in the printed tail.
- low · `release.mjs:570` — a timeout kills only the shell (`spawnSync`), not the process tree as `task:verify`'s `killTree` does; `npm test` children may outlive `commandTimeoutMs`.
- workflow · F-020 — mid-build plan/spec commits by the main session or designer count as the card's files outside `touch`; T-M5-01's `touch` was widened with notes as a workaround.

## T-M5-02 (round 2 pass)

- low · `docs/companions.md:38-40` — says only the designer reports a stale graph; rule 8 now has the implementer do it too.
- low · `test/unit/companions.test.mjs:178` — `INSTALL_WORDS` lacks `pipx install`, `uv tool install`, `/plugin install`.
- low · `companions.mjs:31,33` — graphify `privacy` says "summaries of your code" (guide: "code and documents"); `detect` text predates rule 4.
- low · COMP-AC-04 scan misses bare `"http"`/`"https"` and dynamic `import()`; dangling `graphify` symlink counts as present; folder names printed unescaped; lstat checks only the last path part; depth searches one level past the limit; CLI output English only.
- open · impeccable and graphify install texts were not checked against the projects' READMEs by a networked run (written README-driven on purpose).

## T-M5-03 (round 1 fail — non-blocking notes not folded into the fix)

- low · `text.mjs` — only `en.approvalChanged` added (Thai falls back to English); `task approve` usage is inline in `saf.mjs`.
- low · `approvals.mjs:110` — `policies.secrets.extraPatterns` not applied to `said`; no refusal for approving `.env`-style files (spec does not ask).
- low · `approvals.mjs:99` — newest record ordered by `at` string; ties across targets fall back to target name. Approved files under a user `alwaysAllowed` glob are never checked at verify (not documented in card-lifecycle.md).
- low · `saf.mjs:408-423` — lane refusal applies only to recording (list and `--check` allowed); reads differently from spec rule 5.
- health · `approvals.mjs` ↔ `plan.mjs` import each other; `approvalLines` exported from both `approvals.mjs` and `task.mjs` with different signatures.
- integrity · a lane branch that hand-edits `docs/plan/evidence/approvals/**` merges silently; possible rule: `task:merge` refuses such a branch.

## T-M5-03 (round 2 pass)

- doc · `docs/card-lifecycle.md:247` says verify fails "before any command runs" — add that a command rewriting an approved file also fails the card; spec rule 9 should describe the after-command check too.
- test · `test/unit/approvals.test.mjs:244` injects `slice: 1` through a line break in gate text; give the helper a `slice` option.

## T-M5-04 (round 1 fail — non-blocking notes not folded into the fix)

- text · `text.mjs:72,238` — the budget ask hard-codes "the owner"/"เจ้าของงาน" instead of `people.ownerTitle`; the Thai "ทำต่อ ตัด หรือแยก" is not mapped to the English picks in the command.
- design · spec rules 4–5: any recorded `--budget` answer (also `cut`/`split`) silences the ask before the designer has changed the plan — decide whether only `continue` should.

## T-M5-04 (round 2 pass)

- test · `test/unit/budget.test.mjs:147` — the mirror check does not pin which `no budget` line belongs to which milestone.

## T-M5-05 (round 1 pass)

- spec · rule 9 vs rule 13: the slice-count check is skipped while `cards:` is empty (`plan.mjs:180`); amend rule 9 ("checked once the milestone lists cards") and `docs/card-lifecycle.md:68`; no direct unit test for the skip.
- health · `task.mjs:689`, `plan.mjs:319` filter slice approvals by hand twice instead of `sliceOf`/`latestPick`.
- text · `report.mjs:136-137` — exact lowercase heading match (mirror accepts prefix); an empty `## Owner can see` body prints the "no section" line.
- text · `plan.mjs:570` — mirror still adds the manual suffix to a slice gate passed by approval.
- test · PROG-AC-07 does not check the HTML view for a slice gate.
- text · `text.mjs:72,281` — "1 cards" at k = 1; spec needs a plural form.
- workflow · `saf:refresh` does not re-render `examples/todo-api/docs/plan/README.md` / `tasks/_template.md` after a template change (builders re-render with a one-off planSetup script).

## M5 milestone file

- text · `docs/plan/milestones/M5.md` "Owner can see" still says 0.2.1 after T-M5-01 if D-030 (a) — the owner picked (b); also uses "his" for the owner (use "the owner").

## T-M5-06 (round 2 pass)

- spec · rule 15 says "the three cards with the most …"; code shows at most three and skips zero totals (also `docs/card-lifecycle.md:37`).
- test · `effort-view.test.mjs:289` zero-total skip uses a card with no evidence; use a card with evidence and total 0.
- spec · rule 14 does not say a restart carries `merges` (`carryCounters`); no test restarts an already-merged card.

## T-M5-07 (round 1 fail — non-blocking notes not folded into the fix)

- text · new en lines in `text.mjs` hard-code "the owner" (older lines take an `owner` argument); th `saf.md` hard-codes "เจ้าของงาน" where en uses `{{owner}}`.
- design · `task:start <done card> --restart` with ≥2 old fails holds the card at once (follows rule 1 and spec §4).
- workflow · held/taste text goes to stderr via `ctx.log` (saf.mjs outside touch); consider stdout.
- workflow · `saf:refresh` does not re-render this repo's `.claude/agents/designer.md`, `spec-reviewer.md` (hand-edited to match templates again).

## T-M5-07 (round 2 pass)

- text · session summary omits the held line for an unreadable reviews file without saying why (`plan.mjs:254`).
- test · merge refusal on an unreadable reviews file untested; the unreadable-file test is named STOP-AC-01 (rename for spec:matrix).
