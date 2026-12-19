# Skills

Skills live in `.claude/skills/<name>/SKILL.md` in your project. Claude loads one by itself when the work matches its
description, so there is nothing to type — `/saf` routes a request and the right skill comes with it. Descriptions are kept
short because every description sits in the context of every session.

Skills are rendered from templates with your settings, so they show your real commands (for example `test-runner` lists
the project's own test, lint and typecheck commands).

## Core — always installed

| Skill | Loads when |
|---|---|
| `debug-protocol` | a bug, error, crash or flaky test — root cause with evidence before any edit, then a fix with a proving test |
| `tdd` | building a feature or fixing a bug test-first |
| `code-review` | reviewing a card, branch or work in progress against the spec and the repo rules |
| `security-review` | anything security — quick pass while building, full audit before a gate or release |
| `writing-for-agents` | editing CLAUDE.md, agents, rules, commands, skills, cards or specs |
| `handoff` | delegating or ending a session mid-card |
| `evidence-before-done` | before any "done", "fixed" or "passes" — real run output or it did not happen |
| `test-runner` | "run the tests", "is it working", gates — the project's real checks, in order, with real numbers |

## Optional packs — chosen in `/saf-setup`

Key: `skills.packs` in `saf.config.json`. Leaving it out uses the recommendation from your answers.

| Pack | Recommended when | Covers |
|---|---|---|
| `ui-frontend` | web app · mobile · game · ERP | every state (loading · empty · error), keyboard and focus, design tokens, overflow, screenshot evidence |
| `db-migrations` | a database is set | forward-only expand → migrate → contract, rehearsal on a `_test` database, backfills, production only on order |
| `performance` | game | budgets, measure-before-change, one change per measurement, before/after numbers |
| `i18n` | more than one UI language | keys not strings, whole sentences, plurals and formats by locale, overflow checks |
| `mobile` | mobile | touch targets, offline and lifecycle, permissions, device matrix, store builds on order |
| `game` | game | balance in data tables, server authority, deterministic simulation, frame and asset budgets, playtest evidence |

Change packs by re-running `/saf-setup` (or `node tools/saf/bin/saf.mjs setup --answers …`). A pack you drop is removed
if you did not edit it; edited skill files are kept. Your own skills in `.claude/skills/` are never touched, and a pack
from another repository never replaces one: a pack that lists a skill you wrote by hand is not installed (the run says so).

## Packs SAF ships — `saf pack add`

SAF can carry packs of its own. They sit in `tools/saf/packs/<name>/` (the engine copy brings them with every init and
upgrade) and are never installed by themselves: you choose one, and the normal pack install above does the rest.

```bash
node tools/saf/bin/saf.mjs pack list                    # every shipped pack, its description, and whether this project has an entry for it
node tools/saf/bin/saf.mjs pack add <name>              # shows the pack the way `pack show` does; writes nothing, ends with the --yes command
node tools/saf/bin/saf.mjs pack add <name> --yes        # copies it to packs/<name>/ and adds its entry (path and hash) to saf.config.json
node tools/saf/bin/saf.mjs pack add <name> --update     # shows how packs/<name>/ differs from the shipped pack; writes nothing
node tools/saf/bin/saf.mjs pack add <name> --update --yes   # replaces the folder and the hash
```

Run them from the project root. `pack add` never fetches or runs anything; it copies SAF's own files. It writes nothing
and exits 1, naming the reason, whenever something is not as it expects: a name that is not one of the shipped names (the
refusal lists them), a `packs/<name>/` that exists and differs (use `--update`), a `packs` folder, pack folder or
`saf.config.json` that is a symbolic link or not what it should be, a config that cannot be read as a JSON object or that
the entry would make invalid, and a shipped pack that cannot be read. A wrong flag, a repeated flag or a wrong number of
names is a usage error (exit 2). SAF refuses to replace a folder containing Git metadata (a `.git` directory or file)
or files that cannot be compared safely. If a write is interrupted, retry the same command with `--yes` to recover.
If recovery stops, keep the backup at the reported path until you have checked the folder and config. Running `--yes` again after success changes
nothing. The skills themselves are installed by the next setup or `upgrade`, like any `skills.external` entry. The copy is
your project's from then on: put it in your git, and a newer SAF never changes it; `--update` is how you take a newer
shipped version, after reading the difference. `/saf-setup` offers these packs in group 5 with `pack list` and
`pack add`, and installs one only after you answer yes.

## Packs from other repositories

A team can keep its own skills in one folder, share it across projects and look at it before it is trusted. This page
describes the format, `saf pack show` and how a project installs a pack with a `skills.external` entry.

**A skill is instructions.** Every agent session may load it and follow it, so a pack deserves the trust you give code.
SAF never downloads a pack and never runs anything from one. Bring the folder in with your own git — a git submodule inside
your repository is best, because it pins the exact version and your teammates and CI see the same files — and pin the
content with the hash that `saf pack show` prints.

### The format

```text
my-pack/
  saf-pack.json
  skills/
    my-skill/
      SKILL.md
      checklist.md        any other .md files, sub-folders allowed
```

`saf-pack.json` has four fields:

```json
{ "name": "team-pack", "version": "1.2.0", "description": "Our team skills", "skills": ["my-skill"] }
```

- `name` and every skill name match the name pattern, `PACK.namePattern` in `tools/saf/lib/packs.mjs`; `saf pack show` names a name that does not fit. A skill may not be named like
  a core skill, an optional pack or `saf-setup`
- `version` and `description`: non-empty text
- `skills`: a non-empty list of different names; each needs `skills/<name>/SKILL.md`

Each `SKILL.md` starts with frontmatter: `name` (the same as its folder) and a non-empty `description`. Allowed keys:
`name`, `description`, `when_to_use`, `argument-hint`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `license`, `metadata`, `version`.
Any other key (for example `hooks`, `model` or `context`) makes the pack invalid. `allowed-tools` is text or a list of text;
any other shape, or a tool name longer than the limit below, makes the pack invalid, so `saf pack show` always lists every tool a
skill asks for.

Only regular `.md` files inside a listed skill folder are ever copied. Everything else — a README, a script, a file in an
unlisted folder, a name with odd characters — is **refused**: never copied, and listed by `saf pack show`. A symbolic link
anywhere, an installed file or `saf-pack.json` that is not plain UTF-8 text, or a pack over a limit makes the pack invalid.

| Limit | Value |
|---|---|
| Files to install | 200 |
| Bytes of all files to install | 1048576 |
| Bytes of one installed file | 262144 |
| Bytes of `saf-pack.json` | 65536 |
| Files and folders looked at | 2000 |
| Folder levels | 8 |
| Skills | 50 |
| Asked tools per skill | 50 |
| Characters of one asked tool | 100 |

Two third-party tools, impeccable and graphify, are not skill packs: SAF only detects them and never installs or runs them — see [companions.md](companions.md).

### Look before you trust: `saf pack show`

```bash
node tools/saf/bin/saf.mjs pack show path/to/my-pack
```

Run it from the project root: the `path` in the entry it prints is the path you typed, and `skills.external` reads a
relative path from the project root. It only reads. It prints the name, version and description, each skill with its description and the tools its
`allowed-tools` asks for, every file that would be installed with its size, every refused file, the content hash and the exact
`skills.external` entry to add. Nothing from the pack is run, nothing is written and nothing is fetched. Exit code 0: the pack
is valid · 1: it is invalid and the problems are listed · 2: wrong arguments.

The hash covers the installed files and `saf-pack.json` (line endings are read as LF, so a Windows checkout gives the same
hash). Refused files do not count. Read the listed files before you use the hash: it proves the content did not change, not
that the content is good.

### Install a pack: the `skills.external` entry

1. Bring the folder in with your own git, best as a submodule: `git submodule add <url> vendor/team-pack`.
2. Run `saf pack show vendor/team-pack` and read every file it lists.
3. Add the entry it prints to `saf.config.json`, then run setup (or `upgrade`):

```json
{ "skills": { "external": [{ "path": "vendor/team-pack", "sha256": "<the hash pack show printed>" }] } }
```

`path` is relative to the project root, or absolute. Setup and `upgrade` read the pack again at that moment and install it
only while the pack is valid and its hash equals the entry. The pack's skill files are rendered with your project's
commands and written to `.claude/skills/<skill>/`, nowhere else, and `.saf/manifest.json` records the pack (name, path,
version, hash, skills) and each file. A pack folder inside `.claude/` is refused, also when a symbolic
link leads to it. A pack never replaces a skill folder in `.claude/skills/` that SAF did not write, and never writes through
a symbolic link: the run warns and names the reason.

When the content changed (a new submodule commit), the pack is **not** installed or updated: what was installed stays
byte-identical and the run warns with the pack, the new hash and the files that would change. Read the change again with
`saf pack show`, then put the new hash in the entry. The same happens when the folder is missing or the pack is invalid;
the run still succeeds. Remove the entry and run setup again to drop a pack: files you did not edit are removed, edited ones
are kept and listed.

If several damaged records could refer to the same installed folders, SAF lists those folders in each candidate
record's `pending` field. A failed pack's current skill list alone cannot establish ownership. Setup and upgrade
keep the files and check again as each pack is restored or removed. This can keep an extra folder until the last
possible owner is resolved.

A missing `packs` field also triggers recovery. A skipped edit or link cannot claim a folder. When SAF rebuilds
a single record, it repeats the warning on setup and upgrade until the pack installs again or you remove its entry.

The manifest also stores each installed skill folder’s source path in `skillOwners`. Setup and upgrade use it
to confirm an unchanged folder belongs to the same path if `packs` is damaged. Identical files in another pack
do not transfer ownership. Older manifests can lack this history, so recovery may keep extra folders until the
unavailable pack returns or you remove its entry.
