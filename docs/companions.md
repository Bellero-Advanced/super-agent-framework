# Companion tools

Two third-party tools help the work SAF organises: **impeccable** and **graphify**. They are optional. You install them
with their own installers; SAF only looks for them, tells the agents to use them when present, and never fetches,
installs, pins or runs them. Neither is vetted by SAF, and their instructions can tell an agent to run commands, as any
skill can.

```bash
node tools/saf/bin/saf.mjs companions          # which are installed, and how to add the missing ones
node tools/saf/bin/saf.mjs companions --json   # the same facts as JSON
```

The command only reads files (and runs `git log` to date the graphify report). It exits 0 whatever it finds.

## Companion vs skill pack

| | Companion | Skill pack ([skills.md](skills.md)) |
|---|---|---|
| Who installs it | you, with the tool's own installer | you, from a folder you reviewed |
| Pinned hash | no | yes |
| May run code | yes — the tool decides | no — SAF refuses scripts |
| SAF checks the content | no | yes ([D-013](DECISIONS.md)) |

## impeccable

- **For:** UI look work. The designer shows 2–3 options produced or critiqued with it on a taste-judged sample card; the
  implementer runs its audit before a UI change and its polish or critique after, and puts the findings in the report.
- **Install (you run it):** `/plugin marketplace add pbakaus/impeccable`, then `/plugin install` it as the project's README
  names it — follow the README for the current command: <https://github.com/pbakaus/impeccable>.
- **Writes:** a skill folder, `.claude/skills/impeccable/` for a project install.
- **Privacy:** its instructions can ask your agent to run a script on your machine (`scripts/context.mjs`, each session)
  with your permissions — read it before you allow it. SAF never runs it.

## graphify

- **For:** orientation. It builds a knowledge graph of the repository; `graphify-out/GRAPH_REPORT.md` is a map. The
  designer and implementer read the report before opening code, treat it as a map and not the truth, and the designer says
  so in the report when `saf companions` shows it stale (older than the last commit).
- **Install (you run it):** `pipx install graphifyy` (or `uv tool install graphifyy`; a plain `pip install` fails on an
  externally-managed Python), then the setup step in the project's README, then `/graphify .` (Python 3.10+). Follow the
  README for the current commands: <https://github.com/safishamsi/graphify>. SAF calls graphify installed when a file
  named `graphify` is in a `PATH` folder; a report alone shows as `installed: no` with its `report:` line.
- **Writes:** `graphify-out/`.
- **Privacy:** documents and images are sent to the Claude API under your own key (code is parsed locally).
  `graphify-out/` holds summaries of your code and documents: add it to `.gitignore` unless your team chooses to share it
  (then `npm run check-secrets` scans it like any tracked file).

## Image models (optional)

- **For:** the `uxui-producer` can use an image model to make a picture that a mock shows. A mock
  never depends on one: the HTML page is the mock, and it works without any key.
- **Your key:** you keep it in an env file that git does not track (for example `.env.local`). SAF never asks for,
  reads, stores or prints it, and no SAF command calls a model; you or the tool you choose make the call.
- **Not a companion tool:** SAF does not detect it, and `saf companions` does not list it.

## Playwright (the project's own)

- **For:** screenshots of mock options. `task:mocks <card> --shots` writes one full-page PNG per option and width when the
  project itself has `playwright` or `@playwright/test` installed; the module is looked up from the project's own
  `package.json` and must sit inside the project folder. Without it the command prints "HTML only" and exits 0.
- **Install (you run it):** add it as a dependency of your project and install a browser with its own command, for example
  `npx playwright install chromium`. SAF never installs, fetches or pins it, and exits 1 with that hint when the browser does not start.
- **Network:** the shots run in an offline browser context with service workers blocked; every request that is not a
  `file:` URL of a visible file of the project (no path part starting with `.`, so not `.env` or `.git/…`) is aborted,
  every WebSocket is closed, and the run fails when a mock asks for any other `file:` URL. A mock that loads a font or
  image from the internet renders without it (`task:mocks` warns about each such file).
- **Files:** each shot is written to a hidden temporary name and moved to `<option>/<width>.png` only when all shots
  succeeded, so a failed run never replaces or deletes an earlier PNG; a target that is a link or a folder is refused.
- **Not a companion tool:** it is your project's dependency, so `saf companions` does not detect it.

## Conflicts with SAF

- graphify can offer to write a section into `CLAUDE.md` and a `PreToolUse` hook into `.claude/settings.json`.
  SAF generates `CLAUDE.md`. `saf upgrade` never touches it, but a `/saf-setup` re-run treats an edited `CLAUDE.md` as an
  edited generated file: it archives your copy to `docs/archive/pre-saf/` and writes a fresh one, so graphify's section is
  lost unless you keep the file with `--keep CLAUDE.md` (and then it gets no template updates). Decline that step — the
  agents already read the report. A hook must not add an `env` block: `docs:check` refuses `env` in the tracked settings.
- impeccable's `scripts/context.mjs`: see above — read it before allowing it.
