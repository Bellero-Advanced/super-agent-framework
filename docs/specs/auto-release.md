# Spec — automatic release (guarded, with a kill switch)

Decision: [D-015](../DECISIONS.md) (decided, amends D-004). Cards: T-M3-09 (`task:release` dry run and guards) ·
T-M3-10 (`--prepare` and `--tag`) · T-M3-11 (release workflow with npm trusted publishing, `release-check`, docs) ·
T-M5-01 (release checks before the commit, this repository's version copies — friction F-019, [D-030](../DECISIONS.md)) ·
T-M11-02 (CI proof before the version bump, rule 28) · T-M11-08 (changelog fragments, rules 29–32 — waits for [D-045](../DECISIONS.md)).
**Security-relevant:** every card of this spec is built and reviewed with the `security-review` skill — it pushes to
`main`, creates tags and publishes packages.

## 1. Purpose

SAF should ship its own fixes without waiting for a person to type release commands, but a release is the one step
that cannot be undone (npm versions are immutable). So the engine releases only when every guard holds, writes down
what it did before it does it, and stops when the kill switch is off. The engine's part (`task:release`) is generic
and ships to every project, off by default; the npm publish runs only in this repository's GitHub workflow, on a tag
the engine created, through npm trusted publishing (no stored token). The workflow and its guards run from the tagged
commit, so a hand-pushed tag stops before publishing only while that commit's workflow and checks are unchanged —
the owner's tag ruleset is what stops the rest (rule 21).

## 2. Rules

### Setting and kill switch

1. New settings under `policies.release`: `auto` (`off` default · `on`), `packages` (folders whose `package.json` is
   released together, default `["."]`), `versionFiles` (text files that hold only the version, default `[]`),
   `ciWorkflow` (the CI workflow file name, default `ci.yml`). Not per machine (never in `LOCAL_KEYS`). This
   repository: `auto: on`, packages `.` and `packages/create-saf`, version file `kit/tools-saf/VERSION`.
2. Kill switch: `policies.release.auto` must be `on` in `saf.config.json` at HEAD **and** on `origin/<release branch>`
   (read with `git show` after `git fetch`). The release branch is the first entry of `policies.protectedBranches`
   (`main` when empty). The release workflow checks `origin/main` again right before each publish step (rule 18), so
   turning it `off` on `main` stops every release that has not published yet.

### `task:release <M>` — dry run (default)

3. `task:release <M>` evaluates every guard (rules 4–9), prints each as `✓`/`✗` with the reason, then the version and
   the exact actions `--prepare` or `--tag` would take. It writes nothing, pushes nothing, creates no tag. Exit 0 when
   the guards for the next step all hold, 1 when one fails, 2 on usage errors.
4. **G-switch:** rule 2.
5. **G-branch:** the current branch is the release branch, the worktree is clean, no card is in progress in the main
   folder, and HEAD equals `origin/<release branch>` after a fetch (for `--tag`: HEAD is the release commit, rule 11).
6. **G-milestone:** milestone `<M>` has `status: done` (the owner closed it), every card of it is done, its gate
   evidence `docs/plan/evidence/<M>.json` has no gate with `pass: false`, and the files changed between the gate
   evidence `head` and HEAD are only release files: `CHANGELOG.md`, the `package.json` of each released package, the
   version files, anything under `docs/plan/` (closing the milestone, the report, evidence, the release log, friction)
   and `.saf/plan.md`. Anything else → "run `task:verify <M>` again".
7. **G-version:** `CHANGELOG.md` has a non-empty `## Unreleased` section. The bump (`nextVersion` in
   `kit/tools-saf/lib/release.mjs`): a `### Breaking` sub-section → major (minor while the major is 0) · any other
   non-empty sub-section except `### Fixed` → minor · only `### Fixed` → patch. Every released package has the same
   current version; the next version is greater than every version of each package on the registry
   (`npm view <name> versions --json`; unreachable registry → guard fails) and no tag `v<next>` exists locally or on
   origin.
8. **G-ci** (for `--tag`, and since T-M11-02 for the prepare step too — rule 28): the newest run of `ciWorkflow` for the exact HEAD commit (`gh run list --commit`) is
   completed with conclusion `success`, and every job of that run (`gh run view --json jobs`) concluded `success` — a
   skipped, cancelled or missing job fails the guard. `gh` missing or not logged in → guard fails with the reason.
9. **G-log** (only for `--tag`): the release log has the entry for `<next>` written by `--prepare` (rule 10).

### `--prepare` and `--tag`

10. `task:release <M> --prepare` runs only when rules 4–7 and 28 hold. It sets `<next>` in the `version` of every released
    package, in each dependency of one released package on another (exact version), and in every version file;
    renames `## Unreleased` to `## <next> — <date>` and adds a new empty `## Unreleased` above it; appends to the
    release log `docs/plan/releases.md` (append-only, created with a header on first use) one entry:
    `- v<next> · <date> · <M> · gate <short head> · from v<previous> · bump <major|minor|patch> (<reason>)`; commits
    exactly those files as `chore(release): v<next> (<M>)`; pushes that one commit with one explicit refspec,
    `git push --no-follow-tags origin <release sha>:refs/heads/<branch>` (never a plain `git push`, never `--force`;
    a rejected push leaves the local commit and exits 1 with the reason and the next step of §4). It pushes nothing
    and exits 1 when HEAD moved while the guards ran, or when another commit landed under the release commit (its
    parent is not the HEAD the guards checked).
11. `task:release <M> --tag` runs only when HEAD's subject is `chore(release): v<version in package.json> (<M>)` and
    rules 4–9 hold. It creates the annotated tag `v<version>` on HEAD (message: the CHANGELOG section) and pushes only
    that tag (`git push --no-follow-tags origin refs/tags/v<version>`). It never moves, replaces or deletes a tag.
12. The engine source for release contains no `--force`, `-f` push, `push --delete`, `tag -d`, `unpublish` or
    `deprecate`, and never runs `npm publish` — publishing belongs to the workflow.
13. Every `task:release` run (dry, prepare, tag) prints the guard list; `--prepare` and `--tag` print each git command
    before running it.
14. The generated `/saf` command: when `policies.release.auto` is `on` and the owner has closed a milestone, the main
    session runs `task:release <M>` (dry), then `--prepare`, waits for CI, then `--tag`, and reports the result; when
    it is `off` it says releases need the owner's order (D-004 wording).

### Release workflow (this repository, T-M3-11)

15. `.github/workflows/release.yml` runs only on `push` of tags matching `v*`. Top-level `permissions: contents: read`;
    the publish job has `contents: write`, `id-token: write` and `actions: read` — nothing more than these three
    (`actions: read` lets the guards of rule 17 read the CI run with `gh run list` / `gh run view`; an explicit
    permissions block leaves every other scope at none) — and runs in the GitHub environment `npm`, on Node ≥ the
    minimum npm trusted publishing needs and an npm CLI ≥ its minimum (both pinned in the workflow, with a comment
    linking npm's trusted-publishing docs).
16. No step references `secrets.NPM_TOKEN`, `NODE_AUTH_TOKEN` or any npm token; publishing authenticates through OIDC
    only, and provenance is attached (trusted publishing adds it).
17. Before publishing, `node scripts/release-check.mjs guards <tag>` checks: the tag equals `v` + the version of every
    released package and the version file · the tag commit is the release commit on the release branch (G-commit,
    rule 22) · `CHANGELOG.md` has the
    `## <version>` section · the CI run for the tag commit is green with every job successful and at least one job per
    OS of the CI matrix (`ubuntu`, `macos`, `windows`, read from `ci.yml`) · `policies.release.auto` is `on` on
    `origin/main`. Reuses `nextVersion`, the CHANGELOG reader and the release-log reader from
    `tools/saf/lib/release.mjs` (no copy). The policy is read from the tag commit's `saf.config.json`: when that file
    is missing, is not valid JSON or fails schema validation, `guards` fails with that reason — never a silent
    default. These checks stop a hand-pushed tag only when the tagged commit's own `release.yml` and
    `scripts/release-check.mjs` are unchanged (rule 21).
18. Publish order: `super-agent-framework`, then wait until `npm view super-agent-framework@<version>` answers (bounded
    retries with a growing delay, up to the total wait of `POLICY.wait` — long enough for the registry, which took
    more than two minutes for 0.3.1, friction F-026), then `create-saf`. Before each publish the step runs `node scripts/release-check.mjs published <dir>
    <version>`, whose own exit code decides: 0 (that exact version is on npm) → that publish is skipped (safe re-run
    after a partial failure); 3 (npm answers definitely not found, E404) → publish; every other outcome — exit 1 (a
    crash or Node's default failure exit), exit 2 (usage error), any error, `saf.config.json` unreadable, the folder
    not in `policies.release.packages`, an `npm view` failure other than not-found — stops the job and nothing more is
    published. Exit 3, not 1, means "publish" so that a crashed process can never lead to a publish. The kill-switch check of rule 17 runs again right before each publish. Then
    `gh release create v<version>` with the CHANGELOG section as notes (skipped when it exists), then
    `node scripts/release-check.mjs npm` and `release`.
19. `node scripts/release-check.mjs workflow` (read-only, no network) checks `release.yml` statically for rules 15–16
    and the guards step of rule 17 — the M3 gate runs it.
20. `docs/releasing.md` explains, for maintainers of any SAF project: the setting, the guards, the dry run, prepare and
    tag, the kill switch, what the project's own tag workflow must do (with this repository's workflow as the
    example), npm trusted publishing setup, and what SAF cannot do (rule 21).
21. Honest limits written in `docs/releasing.md`: SAF cannot set up the trusted publisher or the GitHub environment
    (owner, web UI); cannot push or tag without the git and `gh` credentials of the machine running it; cannot tell a
    breaking change nobody wrote under `### Breaking`; cannot undo a publish; cannot release while CI is red or
    GitHub/npm are down; cannot stop a tag on a commit whose workflow was changed: GitHub runs the `release.yml` of
    the tagged commit, which runs that commit's own `scripts/release-check.mjs`, and npm trusted publishing binds only
    repository + workflow file name + environment (not the ref), while the environment rule `v*` accepts any `v*`
    tag — so anyone with write access could push a branch whose workflow or checks skip the guards, tag it, and
    publish through OIDC (the `origin/main` ancestry and kill-switch checks do not help, because that commit's script
    runs). Only the owner's GitHub tag rulesets stop this — two rulesets for `v*`: one restricts creations with a
    bypass only for the account, role, team or app that runs `task:release --tag`; the other restricts updates and
    deletions with no bypass (a bypass belongs to a whole ruleset) — and, optionally,
    required reviewers on the environment `npm`.
22. **G-commit** (in `release-check guards <tag>`, rule 17): the checked-out HEAD is the commit of `<tag>`; the
    release log has the entry for `<tag>` and HEAD's subject is the release commit subject of that entry's milestone;
    the release branch is a plain branch name and `git merge-base --is-ancestor HEAD origin/<release branch>` holds
    (the tagged commit is on the release branch). Any miss → the guard fails with the reason and nothing is published.

### Release checks before the commit (T-M5-01, friction F-019)

23. New setting `policies.release.checks`: a list of commands; a missing `checks` means `[]` (read in
    `release.mjs` `settings()`, `config.mjs` `DEFAULTS` unchanged). After `--prepare` has written the
    release files (rule 10) and **before** `git add`, it runs each command in the project root, in order, with the
    timeout `workflow.commandTimeoutMs`, and prints `$ <command>` before each. The first command that exits non-zero
    or times out stops the release: every release file is put back to its bytes before (the same undo as a failed
    commit), nothing is staged, committed or pushed, exit 1, and the output ends with
    `✗ release check failed: <command> (exit <n>) — every file is back as it was; nothing was committed or pushed`
    after the last lines of the command's output (at most `RELEASE.checkTail` lines). The dry run lists
    `run release check: <command>` among the planned actions, after the file changes. The commands come from
    `saf.config.json` at HEAD, the same file the guards read.
24. This repository: `policies.release.versionFiles` lists every copy of the engine version that a test keeps equal to
    `kit/tools-saf/VERSION` (`tools/saf/VERSION`, `examples/todo-api/tools/saf/VERSION`), and
    `policies.release.checks` runs `npm run saf:refresh -- --check` and `npm test`, so a release commit that would turn
    CI red is never made. No test pins a literal release version: `test/package/pack.test.mjs` reads the expected
    version from `package.json`, `test/e2e/init.test.mjs` reads it from `kit/tools-saf/VERSION`.

### The registry wait and the check supervisor (T-M6-11, friction F-026, review backlog B-113 · B-114)

25. `published <dir> <version> --wait` sleeps between tries with a delay that grows from `POLICY.wait.firstDelayMs` by
    `POLICY.wait.factor` up to `POLICY.wait.maxDelayMs`, and stops when the next sleep would pass `POLICY.wait.totalMs`
    in sum; it then fails with exit 1 and a line that says how long it waited in total. `POLICY.wait.totalMs` keeps
    both waits inside the job's `timeout-minutes` (the `workflow` check refuses a policy whose two waits do not fit).
26. The release-check supervisor (`checkrun.mjs`) reports a timeout only when its own timer fired: a check that
    prints the timeout marker on its own stderr, or that exits 0 as the timer fires, is not a timeout; its lines are
    kept in the output.
27. On POSIX, a terminal interrupt or termination (`SIGINT`, `SIGTERM`, `SIGHUP`) sent to the supervisor while a check
    runs stops the check's whole process group and the supervisor exits with 130 (`SIGINT`) or 143 (the others);
    `task:release` reports the check as stopped, not as failed by its own exit.

### CI proof before the version bump (T-M11-02)

v0.6.0 and v0.7.0 were prepared — the version commit pushed — and never tagged, because the Windows jobs of CI failed
on the release commit (CI run 50543931730 on 558b340; `CHANGELOG.md` 0.6.1 and Unreleased; `docs/plan/releases.md`).
The same jobs were already red, or never ran, on the commit `--prepare` started from, so the version number was spent
on a commit nobody could tag.

28. **G-ci applies to the prepare step too.** The dry run for the prepare step and `--prepare` evaluate G-ci (rule 8)
    on HEAD — the commit the release starts from, which G-branch (rule 5) requires to equal
    `origin/<release branch>` — with exactly the reading of rule 8: the newest run of `ciWorkflow` for that exact
    commit is completed with conclusion `success` and every one of its jobs concluded `success`; a run still in
    progress, a skipped, cancelled, failed or missing job, no run at all, or `gh` missing or not logged in fails the
    guard with the reason. `--prepare` writes, stages, commits and pushes nothing while G-ci fails (exit 1, as for any
    failed guard of rule 10). For `--tag` nothing changes: G-ci reads the release commit as before. The guard list of
    the prepare step therefore reads G-switch, G-branch, G-milestone, G-version, G-ci.

### Changelog fragments (T-M11-08 — option a of [D-045](../DECISIONS.md))

Rules 29–32 apply only if the owner picks option (a) of D-045; until then they are the plan of T-M11-08 and no code
reads them. Why: every card adds a line to `CHANGELOG.md`, so the file sits in every card's `touch` (friction F-022,
field feedback G3, G13, G15). Since T-M6-01 `workflow.sharedAppend` stops it from blocking the parallel pick and
`task:merge` keeps both sides' lines, but a merge of `main` into a lane by hand still conflicts on it, the union keeps
lines in whatever order the two sides had, and every card still counts the file in its size and review diff.

29. A card that changes what users see writes its changelog lines in its own file `<fragments dir>/<card id>.md`
    (`RELEASE.fragments` in `kit/tools-saf/lib/release.mjs`) instead of editing `CHANGELOG.md`. The file holds one or
    more `### <Section>` headings (the sub-section names of `## Unreleased`: `Breaking`, `Added`, `Changed`, `Fixed`,
    …), each followed by `- ` list lines; blank lines are allowed. Anything else in it (text outside a list, a heading
    of another level, an empty section) is a malformed fragment.
30. G-version (rule 7) reads the bump from the `## Unreleased` section **and** every fragment together: a `### Breaking`
    line in either → major (minor while the major is 0), and so on as rule 7. Unreleased empty and no fragment → "nothing
    to release" as today. A malformed fragment fails G-version naming the file and the line.
31. `--prepare` (rule 10) writes the new version section from the Unreleased lines and the fragment lines together:
    one `### <Section>` per name in the order `Breaking`, `Added`, `Changed`, `Fixed`, then any other name in
    alphabetical order; inside a section the Unreleased lines first, then the fragments' lines in file-name order, each
    line unchanged. It deletes every fragment file it folded, and the release commit holds those deletions with the
    other release files. A failed release check (rule 23) or commit puts every fragment file back byte-identical.
32. G-milestone (rule 6) counts only direct children of the fragments folder matching `RELEASE.fragmentFile` as release files there. `CHANGELOG.md` stays in
    `workflow.sharedAppend` (default) for projects and cards that still edit it: a project with no fragments releases
    exactly as before. `docs/plan/README.md` (templates en and th, this repository and the example) and
    `docs/releasing.md` say where a card writes its changelog lines.

33. Inspect every direct fragment, including names other than card IDs. G-version reports an empty or whitespace-only file at line one, a bare `###` as a missing section name on its line, and a read failure with the file and cause. A failed read must leave the release untouched.
34. When folding fragments, use the canonical spelling of the standard headings in rule 31 regardless of input case. Preserve the first spelling of any other heading, starting with Unreleased. Explain in the dry run that sections are reordered and blank lines and comments in Unreleased may be discarded. With no fragments the existing release path stays unchanged.
35. Both plan templates and the release guide explain the file selection, custom section names and mixed-source behavior. The Thai template uses `<รหัสการ์ด>` for the suggested file stem.

## 3. Data

- `nextVersion`, `releaseGuards`, `readChangelog`, `RELEASE_LOG`, `appendReleaseLog`: `kit/tools-saf/lib/release.mjs`
- Registry wait after a publish (first delay, factor, largest delay, total), job permissions and the other workflow rules: `POLICY` (`wait`,
  `jobPermissions`) in `scripts/release-check.mjs`
- `policies.release` (with `checks`): schema `kit/tools-saf/schema/saf.config.schema.json` · defaults `config.mjs`
  (`checks` missing → `[]` in `release.mjs` `settings()`) ·
  not-asked lines `choices.mjs` (en, th) · output tail of a failed check: `RELEASE.checkTail` in `release.mjs`
- Script `task:release`: `ENGINE_SCRIPTS` in `config.mjs`
- Workflow `.github/workflows/release.yml` · checks `scripts/release-check.mjs` · guide `docs/releasing.md`

## 4. Edge cases and errors

- Network down during a guard → that guard fails with the reason; never treated as success.
- `--prepare` ran but the push was rejected (someone pushed first) → local release commit stays; dry run shows
  G-branch failing; the fix is a person's call: "reset the local commit, pull, then run --prepare again — or rebase
  it onto origin and push it yourself, then run --tag" (pulling alone does not help: the version is already bumped) —
  SAF never rewrites history.
- HEAD moved while the `--prepare` guards ran, or another commit landed under the release commit → `--prepare`
  pushes nothing and exits 1 (rule 10); the same person's call as above.
- The tag push of `--tag` failed → the annotated tag stays local; running `--tag` again pushes that existing
  annotated tag on HEAD as it is (never a second tag, never a moved one). Once the tag is on origin, a third `--tag`
  refuses at G-version: "tag v<x> exists on origin".
- CI red on the release commit → `--tag` refuses; the fix is a new card and a new release commit. The red commit's
  version is never published: the next `--prepare` bumps from the version in `package.json` (the unpublished one),
  so that version is skipped on npm. How this repository ships the unpublished 0.2.0 is [D-030](../DECISIONS.md).
  Rule 23 exists so that this happens only when a check misses what CI catches.
- A release check that changes files (a formatter) → its changes are not part of the release commit (only the release
  files are staged) and stay in the worktree; the next dry run's G-branch shows the dirty worktree.
- Tag pushed but the workflow failed before publishing → fix the cause, then re-run the workflow job (GitHub
  "Re-run jobs") — publishing is idempotent per package (rule 18); never move the tag.
- `create-saf` published but `gh release create` failed → re-run the job; both publishes are skipped, the release is
  created.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| REL-AC-01 | `policies.release.auto` off at HEAD, or on at HEAD and off on `origin/main` (git fixture with a bare remote) | `task:release M1` | G-switch ✗ with the reason, exit 1, nothing written | integration |
| REL-AC-02 | CHANGELOG `Unreleased` with Breaking / Added / only Fixed / empty, versions 0.x and 1.x | `nextVersion` | minor / minor / patch / refused at 0.x; major / minor / patch / refused at 1.x | unit |
| REL-AC-03 | milestone not done, a card open, a gate with `pass: false`, a code file changed since the gate head | the dry run | G-milestone ✗ naming each cause; with only release files changed it is ✓ | integration |
| REL-AC-04 | all guards hold (fake registry and `gh` through injected runners) | the dry run | every guard ✓, the planned actions listed, exit 0, the worktree byte-identical | integration |
| REL-AC-05 | guards hold, a bare origin | `--prepare` | versions bumped in every package, dependency and version file; CHANGELOG renamed with a new empty Unreleased; one release-log line; one commit with exactly those files; pushed without force | integration |
| REL-AC-06 | the release commit at HEAD, CI fake reports one skipped job, then all green | `--tag` | first refused (G-ci), then the annotated tag is created and only it is pushed | integration |
| REL-AC-07 | the release engine source | scanned | no force push, tag deletion, unpublish, deprecate or `npm publish` | unit |
| REL-AC-08 | `release.yml` | `release-check workflow` | passes; fails for a token reference, a missing `id-token: write`, a missing `actions: read` or any fourth job permission, a trigger other than `v*` tags, or a missing guards step | unit |
| REL-AC-09 | a tag that differs from a package version, a missing CHANGELOG section, auto off on main, a CI run without a windows job | `release-check guards <tag>` (injected runners) | each fails with the reason; a consistent fixture passes | unit |
| REL-AC-10 | the tag commit's `saf.config.json` missing, not valid JSON, or failing schema validation | `release-check guards <tag>` (injected runners) | fails naming that cause, exit 1 | unit |
| REL-AC-11 | `npm view` (injected runner) answers the version / not found (E404) / another failure; the folder not in `policies.release.packages`; `saf.config.json` unreadable | `release-check published <dir> <version>` | exit 0 / 3 / 1 / 1 / 1 with the reason (never 3 except for E404); the workflow check fails when a publish step publishes on any exit other than 3 or skips on any exit other than 0 | unit |
| REL-AC-13 | guards hold, a bare origin, `policies.release.checks` = a command that exits 1 after printing a line; then = one that exits 0 | `--prepare`; the dry run | first: exit 1 with the rule-23 line and the printed line, every release file byte-identical to before, nothing staged, HEAD and origin unchanged; second: committed and pushed as REL-AC-05; the dry run lists `run release check: <command>` | integration |
| REL-AC-14 | this repository's `saf.config.json`, `test/package/pack.test.mjs` and `test/e2e/init.test.mjs` | read | every git-tracked file named `VERSION` inside a `tools/saf/` folder is in `policies.release.versionFiles` with `kit/tools-saf/VERSION`; `checks` holds `npm run saf:refresh -- --check` and `npm test`; neither test file contains a literal `x.y.z` version | unit |
| REL-AC-12 | a fixture where the checkout is not the tag commit, the release log has no entry for the tag, HEAD's subject is not the entry's release subject, or the tagged commit is not on `origin/main` | `release-check guards <tag>` (injected runners) | G-commit fails naming each cause; a consistent fixture passes G-commit | unit |
| REL-AC-15 | an injected registry that answers "not found" until the injected clock passes 150 s, then the version; then one that never answers | `published . <v> --wait` with an injected sleep that advances the clock | exit 0 after the clock passed 150 s; then exit 1 after the sum of sleeps reached `POLICY.wait.totalMs` and not before, the sleeps growing and never above `POLICY.wait.maxDelayMs`; the `workflow` check fails for a `POLICY.wait.totalMs` whose two waits pass the job's `timeout-minutes` | unit |
| REL-AC-16 | a release check that prints `saf-check-timeout` on stderr and exits 1; one that exits 0 just as the timer fires | `task:release --prepare` check run | the first is reported as a failure with exit 1 and its line shown (not a timeout); the second passes | unit |
| REL-AC-17 | POSIX only: a release check that starts a child sleeping 60 s | `SIGINT` to the supervisor | the child process group is gone, the supervisor exits 130 | integration |
| REL-AC-18 | guards 4–7 hold, a bare origin, HEAD = `origin/main`; the injected `gh` reports for HEAD: (1) the newest run completed with a failed job named `test (windows-latest · node 22)`, (2) the newest run `in_progress`, (3) no run, (4) `gh` not found, (5) every job `success` | the dry run, then `--prepare` | (1)–(4): the dry run prints `✗ G-ci` with the reason (naming the failed job in (1), `in_progress` in (2)) and exits 1; `--prepare` exits 1, every release file byte-identical, nothing staged, HEAD and origin unchanged; (5): G-ci ✓ and `--prepare` commits and pushes as REL-AC-05 | integration |
| REL-AC-19 | `## Unreleased` empty and one fragment with `### Added`; only `### Fixed` fragments; a `### Breaking` fragment at 0.x; no fragment; a fragment with a line outside a list | G-version / `nextVersion` | minor; patch; minor; "nothing to release"; G-version ✗ naming the fragment file and line | unit |
| REL-AC-20 | Unreleased with one `### Fixed` line; fragments `T-M1-02.md` (`### Added`) and `T-M1-01.md` (`### Fixed`); then the same with a release check that exits 1 | `--prepare` | the new version section reads `### Added` (the T-M1-02 line), then `### Fixed` (the Unreleased line, then the T-M1-01 line); both fragment files are deleted in the release commit; a new empty `## Unreleased`; second run: both fragments and `CHANGELOG.md` byte-identical, nothing staged | integration |
| REL-AC-21 | a fragment file added after the gate head, nothing else changed | the dry run | G-milestone ✓ (the fragment is a release file) | integration |
| REL-AC-22 | empty, blank, bare `###` and unreadable direct fragments tested separately | preview | G-version reports the specific problem from rule 33 and no file changes | unit |
| REL-AC-23 | a new `changelog.d/sub/x.md` or `changelog.d/x.txt` after the gate, then a valid direct fragment with `### added` and a custom section alongside Unreleased | preview each case and prepare the valid one | G-milestone rejects both unrelated paths, the valid preview warns of reordering and the release uses `Added` and retains the custom section | integration |
| REL-AC-24 | a CRLF fragment and a commit that exits unsuccessfully after checks pass | prepare | fragment and changelog bytes are restored and nothing remains staged | integration |

REL-AC-18 fails on the code before T-M11-02: the prepare step evaluates no G-ci and `--prepare` commits on a red
HEAD. REL-AC-19 to REL-AC-21 fail on the code before T-M11-08: no code reads fragments. They are written now so the
owner sees the whole of D-045 option (a); T-M11-08 starts only after the owner's answer.

REL-AC-12 (rule 22) is covered today by the `REL-AC-09` tests in `test/unit/release-check.test.mjs` ("the release log entry, the commit subject, the tag commit and the branch are checked by G-commit") until a later card adds the id REL-AC-12 to their names; no card names REL-AC-12 yet, so `spec:matrix -- --check` lists it as a gap without failing.

REL-AC-24 is a regression guard for rule 31. Existing rollback can already restore a fragment but the failed-commit path with CRLF has no test.

## 6. Out of scope

- Publishing to registries other than npm, or from a machine instead of CI
- Release candidates, pre-release tags and dist-tags other than `latest`
- Generating CHANGELOG entries from commits (entries are written by the cards; T-M3-10 only moves `Unreleased`)
- Signing tags
