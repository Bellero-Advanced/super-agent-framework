# Releasing

How SAF can release a project by itself — and how to set up the one part it cannot do for you: publishing from a tag.
Automatic release is **off by default**. Nothing here runs until you turn it on in `saf.config.json`.

A release cannot be undone: a published npm version is permanent. So SAF releases only when every guard holds, writes down
what it did before it does it, and stops at once when the kill switch is off.

## The setting and the kill switch

```json
"policies": { "release": { "auto": "on", "packages": [".", "packages/app"], "versionFiles": ["VERSION"], "ciWorkflow": "ci.yml" } }
```

| Key | Default | Meaning |
|---|---|---|
| `auto` | `off` | `on` lets SAF push the release commit and the tag. Anything else: SAF never releases |
| `packages` | `["."]` | folders whose `package.json` are released together, at one version |
| `versionFiles` | `[]` | text files that hold only the version number |
| `ciWorkflow` | `ci.yml` | the CI workflow file that must be green on the release commit |
| `checks` | `[]` | commands `--prepare` runs on the bumped files before it commits (see below) |

**Release checks.** After `--prepare` has written the release files and before it stages anything, it runs each command of
`checks` in the project root, in order, and prints `$ <command>` before each. Each command has the time limit
`workflow.commandTimeoutMs`. The first command that exits non-zero or times out stops the release: the last lines of its
output are printed, every release file is put back to its bytes before, and nothing is staged, committed or pushed. List
the commands your CI runs (for example `npm test`) so a release commit that would turn CI red is never made. The dry run
lists each one as `run release check: <command>`. `checks` must be a list of non-empty strings.

**Kill switch:** `auto` must be `on` in `saf.config.json` at your checkout **and** on `origin/<release branch>` (the first
entry of `policies.protectedBranches`, `main` when empty). To stop every release that has not published yet, set `auto` to
`off` on `main` — the tag workflow reads it again right before each publish.

## Before a repository goes public

Run `npm run task:privacy` first. It reads the tracked files (never git history) and lists personal data — e-mail addresses,
phone numbers, Thai national ids, payment card numbers, public IPv4 addresses, and in images the GPS tags and text chunks —
as `file:line`, the kind and a masked value (a finding in an image has `file` and no line). It exits 1 while a finding is open or a file could not be read. Remove the data, or list a known test value
in `workflow.privacy.allow` or a file in `workflow.privacy.skip` ([config-reference.md](config-reference.md#workflow)).
A milestone can run it as an exit gate (`run: npm run task:privacy`).

## The steps

1. Close the milestone (`status: done`) and run `npm run task:verify -- <M>`.
2. Wait until every CI job of HEAD — the commit you release from — has finished green. Then `npm run task:release -- <M>` — a **dry run**: prints every guard with ✓ or ✗, the next version and what the next step
   would do. It writes nothing, and it refuses (G-ci) while CI of HEAD is red, still running or missing.
3. `npm run task:release -- <M> --prepare` — sets the version everywhere, moves `## Unreleased` to the new version in
   `CHANGELOG.md` (folding in the card fragments, see below), appends one line to `docs/plan/releases.md`, commits as `chore(release): v<version> (<M>)` and pushes only
   that commit to the release branch: `git push --no-follow-tags origin <release commit>:refs/heads/<branch>` (never `--force`).
4. Wait for CI on the release commit.
5. `npm run task:release -- <M> --tag` — creates the annotated tag `v<version>` and pushes only that tag
   (`git push --no-follow-tags origin refs/tags/v<version>`).
6. Your tag workflow publishes (next section). SAF never runs `npm publish` itself.

The version comes from `CHANGELOG.md` and the card fragments together: a `### Breaking` section under `## Unreleased` or in
a fragment is a major bump (minor while the major is 0), any other filled section except `### Fixed` is minor, only
`### Fixed` is patch.

### Where the release notes come from

A card that changes what users see writes its lines in its own file `changelog.d/<card id>.md`. A fragment contains one
or more `### <Section>` headings, each followed by `- ` lines. Use one of the standard names, such as `Fixed`, or give
a section a custom name.

`--prepare` reads every Markdown file directly inside `changelog.d/`. It writes a new version section that combines
its `## Unreleased` lines first with the fragment lines in file-name order. The headings appear as Breaking, Added,
Changed, Fixed, then other names alphabetically. The preview explains that folding reorders sections and that blank
lines and comments in `## Unreleased` may be discarded. The release commit deletes the files it folded. With no
fragments, the release uses the existing `## Unreleased` content as before.

G-version rejects a malformed fragment and identifies the file and line. For a file it cannot read, it reports the
file and cause. A failed release check or commit restores every fragment file byte for byte.

## After the release: gates that need time

A milestone can keep gates open until days after its tag: seven clean days, a scheduled job that really ran, a screenshot of live
data, the owner's answer on whether the outcome moved. Give such a gate `after: release` (with `days`, `expect` or `outcome`) in
the milestone file; `task:verify <M>` records it as `pending: after release` and `task:release` does not wait for it. After the
tag, run `npm run task:watch -- <M>` every day (from CI or by hand): it counts the days, asks `gh` whether the scheduled run
happened (it never starts one) and runs the after-release items of the cards. SAF runs nothing in the background. The fields and
exit codes are in [card-lifecycle.md](card-lifecycle.md#time-gates-after-a-release).

## The guards

- **G-switch** — the kill switch is on, at your checkout and on `origin/<release branch>`
- **G-branch** — you are on the release branch, the worktree is clean, no card is in progress, HEAD equals the remote branch
- **G-milestone** — the milestone is done, every card is done, no exit gate failed, and since the gate evidence only release
  files changed (`CHANGELOG.md`, the Markdown files directly inside `changelog.d/`, the released `package.json` files, version files, `docs/plan/`, `.saf/plan.md`)
- **G-version** — `Unreleased` or a fragment has content, all packages share one version, the next version is above everything on the npm
  registry, and the tag `v<version>` exists nowhere yet
- **G-ci** (prepare step and tag step) — the newest CI run of HEAD succeeded, every job: checked before the bump, on the commit you release from, and again on the release commit
- **G-log** (tag step) — the release log has the entry `--prepare` wrote

A guard that cannot read what it needs (no network, `gh` not logged in) fails — it never counts as a pass.

## What your tag workflow must do

SAF does not publish; a workflow in your repository does, on the tag. This repository's
[`.github/workflows/release.yml`](../.github/workflows/release.yml) is the example. A workflow that is safe to copy:

1. Runs only on `push` of tags `v*` — no branch, pull-request or manual trigger.
2. Asks for `contents: read` at the top, and in its one job `contents: write` (the GitHub release), `id-token: write`
   (how npm recognises the run) and `actions: read` (to read the CI run of the commit). No stored npm token anywhere, and the GitHub token is given only to the steps that call `gh`, never to the publish steps.
3. Runs in a GitHub environment (here `npm`) that only tags can deploy to.
4. Checks the tag name first, passes it to scripts as an environment variable — never inside the script text.
5. Uses Node 22.14.0 or newer and npm 11.5.1 or newer on a GitHub-hosted runner. Source: npm's page [Trusted publishing](https://docs.npmjs.com/trusted-publishers) says "Trusted publishing requires npm CLI version 11.5.1 or later and Node version 22.14.0 or higher." It says self-hosted runners are not supported; check that page again before a release, the numbers may move.
6. Runs a guards step before anything is published and stops if it fails. Here: `node scripts/release-check.mjs workflow` (the workflow checks its own rules) and then `node scripts/release-check.mjs guards "$TAG"` — the tag equals
   `v` + every package version and version file, the commit is the release commit and is on the release branch, `CHANGELOG.md`
   has the section, CI was green on the commit with a job for every operating system of its matrix, and `auto` is `on` on
   the release branch of `origin`.
7. Publishes each package with `npm publish … --provenance`, in order, checks the kill switch right before each one, publishes only
   when `release-check published` answers with exit code 3 (the registry definitely has no such version; 0 means it is already
   there and is skipped, so a re-run after a partial failure is safe; any other code, an error or a crash, stops the job), and waits until the first package is visible
   before the next.
   The wait is bounded and the delay between asks grows; when the package is still not there it gives up with exit 1 and says how long it waited (the registry can take a few minutes to show a new version). Re-run the job: the publish step skips a version that is already on npm. The numbers are `POLICY.wait` in `scripts/release-check.mjs`, and `release-check workflow` refuses a wait that does not fit the job's `timeout-minutes`.
8. Creates the GitHub release with the CHANGELOG section as notes, skipped when it exists.

`node scripts/release-check.mjs workflow` checks this repository's file against these rules without any network.
Actions are the first-party `actions/checkout` and `actions/setup-node` by major version tag, as in `ci.yml`; pin them to full
commit ids if your policy asks for it (`release-check workflow` accepts both).

## Set up npm trusted publishing (once, in a browser)

Names must match exactly; npm says all fields are case-sensitive. Source: [npm trusted publishing](https://docs.npmjs.com/trusted-publishers) — "npm does not verify your trusted publisher configuration when you save it" and "errors will only appear when you attempt to publish"; "A newly created trusted publisher configuration must complete its first successful publish within 2 days" and, if not, "it expires and can no longer be used or edited". So do this shortly before the first release tag.

1. npmjs.com → your package → **Settings** → **Trusted Publisher** → **GitHub Actions**. Fill in: organization or user, the
   repository name, workflow filename `release.yml` (the file name only, with `.yml`), environment name `npm`. Save.
   Do it for **every** released package. This repository: `Bellero-Advanced` · `super-agent-framework` · `release.yml` · `npm`,
   for both `super-agent-framework` and `create-saf`.
2. Each `package.json` needs a `repository.url` that equals the GitHub repository: npm says it "must exactly match your GitHub repository" (same page).
3. GitHub → repository → **Settings** → **Environments** → New environment `npm` → **Deployment branches and tags** →
   *Selected branches and tags* → add a **tag** rule `v*`. Create the environment **before** the first tag: GitHub says a workflow that references an environment that does not exist "will create an environment with the referenced name" without protection rules or secrets ([GitHub: managing environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)), so the tag rule would be missing. Add *required reviewers* only if you want a person to approve every
   release (it breaks full automation).
4. GitHub → **Settings** → **Rules** → **Rulesets** → two new **tag** rulesets for `v*`, both with enforcement *Active*
   (owner check: the exact wording in the GitHub screen; a bypass list belongs to a whole ruleset, which is why there are two):
   - ruleset one: *restrict creations*, with a bypass **only** for the role, team or app that runs `task:release --tag`
     (owner check: which kinds of actor the bypass list accepts depends on your GitHub plan);
   - ruleset two: *restrict updates* and *restrict deletions*, **no** bypass — SAF never moves or deletes a tag, and then
     nobody can.

   This step is what makes the guards mean something: without it anyone who can push a tag can publish (see "What SAF cannot do").
5. After the first automatic release works: each package → **Settings** → **Publishing access** → *Require two-factor
   authentication and disallow tokens*. Delete old publish tokens you no longer need (npmjs.com → Account → Access Tokens).
6. The machine that runs `task:release`: `gh auth login` done, `git push` to origin works, Node 20 or newer.

## Branch protection: decide before the first release

`--prepare` pushes the release commit straight to the release branch with the credentials of the machine that runs it. If that
branch requires pull requests, the push is rejected (SAF keeps the local commit and stops; it never forces). Either give that
account a bypass for this one push, or keep `auto` at `off` and release by hand. SAF has no pull-request release path.

## What SAF cannot do

- Set up the trusted publisher or the GitHub environment — that is you, in the npm and GitHub web pages
- Push or tag without the git and `gh` credentials of the machine that runs it
- Tell that a change is breaking when nobody wrote it under `### Breaking`
- Undo a publish — a bad release is fixed by the next patch version
- Release while CI is red, or while GitHub or npm is down
- Protect the workflow from a changed copy of itself. GitHub runs the `release.yml` of the **tagged commit**, and that commit's
  own `scripts/release-check.mjs`; npm trusted publishing trusts the repository, the workflow file name and the environment, not
  the branch or the tag (the fields of [npm's setup page](https://docs.npmjs.com/trusted-publishers)); and the environment rule `v*` accepts any `v*` tag. So the guards stop a hand-made tag on the real
  release code, but not a tag on a commit whose workflow or script was changed to skip them. Only the tag ruleset of step 4
  (nobody but the releasing account can create a `v*` tag) and, if you want a person in the loop, *required reviewers* on the
  environment `npm` stop that

## When a run fails

- **The workflow failed before it published:** fix the cause, then use GitHub's **Re-run jobs**. Never move or delete the tag.
- **One package published, the other did not:** re-run the job. The published one is skipped, the other is published.
- **Everything published but the GitHub release failed:** re-run the job. Both publishes are skipped, the release is created.
- **The guards step fails:** the message names the guard. A tag pushed by hand on the real release code, a missing CHANGELOG
  section or a switch turned off after tagging all stop here, before anything is published. (A tag on a commit whose workflow was
  changed does not stop here: see "What SAF cannot do".)
