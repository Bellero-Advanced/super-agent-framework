# Moving a project from another tool onto SAF

For a project that already runs its own workflow tool with the same `task:*` script names (for example a folder like
`tools/workflow/` behind `npm run task:verify`). SAF will not convert that tool's cards or evidence; this guide says what
it does with them and how to check the result. For a project with no such tool, [install.md](install.md) is enough.

## 1. Put SAF in, look before anything is written

```bash
npx github:Bellero-Advanced/super-agent-framework init            # copies tools/saf/ and the /saf-setup skill, adds a saf.config.json stub and .gitignore lines
node tools/saf/bin/saf.mjs setup --answers answers.json --dry-run --diff
```

`init` without `--answers` writes four things: the engine (`tools/saf/`), the setup skill, a `saf.config.json` stub
(only when the file is missing; setup fills it) and the SAF lines it adds to `.gitignore`. It touches nothing else.
`saf upgrade` does not work yet: it needs `tools/saf/` first. The dry run writes nothing and lists, one line per path, what setup would do and why:

| Line | What it means |
|---|---|
| `create` · `update` · `same` | a file SAF writes, rewrites (SAF wrote it, nobody edited it) or already has |
| `adopt` | a file SAF did not write moves to `docs/archive/pre-saf/`: in `.claude/agents`, `.claude/commands` and `.claude/rules`, all of `docs/plan/` when it holds no milestone file, and, when it does, the evidence files not in SAF's shape (step 3) |
| `replace-edited` | a file SAF would write, edited or not written by SAF: it moves to the archive and SAF's file replaces it |
| `move CLAUDE.md → docs/project-rules.md` | your own `CLAUDE.md` stays binding: the new `CLAUDE.md` imports it |
| `keep docs/DECISIONS.md` | your own decisions stay; SAF's rows are appended under their own heading |
| `kept — runs another tool: <command>` | a `package.json` script named like a SAF script that runs something else (step 2) |

`--diff` adds the change of each file that would be rewritten (not `package.json`: its script lines are listed above).
Run it with `--adopt` (the default for a project SAF detects as existing). With `--no-adopt` nothing of the lists
above under `adopt` moves and your `CLAUDE.md` and `docs/DECISIONS.md` are left alone, but other files SAF rewrites
(`replace-edited`) are still archived first.

## 2. Point the scripts at SAF

Setup never changes a script you already have (D-010): `task:verify` keeps running the old tool, and the last lines of
setup name every such script and the flag below. To switch them:

```bash
node tools/saf/bin/saf.mjs setup --answers answers.json --repoint-scripts
```

`--repoint-scripts` replaces exactly the scripts whose name SAF uses and whose command does not run
`tools/saf/bin/saf.mjs`; each becomes SAF's command for that name (`node tools/saf/bin/saf.mjs <sub-command>`; the table is `ENGINE_SCRIPTS` in
`tools/saf/lib/config.mjs`, and not every name maps to `task …`). Every other script (`build`, `test`,
…) stays byte for byte. The flag also works with `--dry-run`: the lines then read `repointed to SAF's command — was: …`.

## 3. What happens to the old plan

- **Cards and milestones.** A `docs/plan/` that holds at least one milestone file stays where it is. Setup does not
  convert it. (Without a milestone file, adopt moves all of `docs/plan/`, evidence included, to the archive.) Run `npm run task:state -- --check` and `npm run task:lint`: a card or milestone file SAF cannot read is
  reported with the file name and the missing field. Fix those files by hand (or have the designer rewrite them).
- **Evidence.** Evidence another tool wrote is never converted: SAF evidence records a real SAF run. With adopt on and
  a milestone file in `docs/plan/`, every `docs/plan/evidence/*.json` that is not in SAF's shape (a JSON object whose `id`
  is the file name and that is a milestone's, `"kind": "milestone"`, or has a text `status`) moves to `docs/archive/pre-saf/evidence/` and is listed. Evidence in SAF's shape stays.
- **Work done before SAF.** Record it in the milestone file as `done_before_cards`, one entry per card with its commits
  and title (the legacy form). Those cards then count as done without evidence. See the plan README (`docs/plan/README.md`
  of the project).

## 4. Finish

1. `npm run task:state -- --check` passes (no plan issue).
2. `npm run task:lint` shows no error for the cards you will start next.
3. Delete the old tool's folder once step 1 passes and no script of yours still runs it (`--repoint-scripts` moved the
   ones that used SAF's names). Nothing in SAF reads it.

## Undo

Nothing is deleted by setup: moved files are under `docs/archive/pre-saf/`, and git has the rest.
