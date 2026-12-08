# Spec — companion tools (impeccable, graphify): detected, never installed or run by SAF

Decision: [D-029](../DECISIONS.md) (proposed — owner order 2026-12-08 "เพิ่มพวก skill impeccable, graphify ไปด้วย";
the recommended option (a) is what the card builds unless the owner says otherwise). Card: T-M5-02. Related:
[skill-packs.md](skill-packs.md) (D-013 — the trust model this spec must not break).

## 1. Purpose

Two third-party tools help the work SAF organises: **impeccable** (a frontend design skill with audit, polish and
critique commands — useful for taste-judged UI work) and **graphify** (builds a knowledge graph of a repository into
`graphify-out/`, whose `GRAPH_REPORT.md` lets an agent orient itself without reading every file). Neither fits the
skill-pack trust model of D-013: impeccable ships a script it asks to run, graphify is a Python program that sends
documents and images to the Claude API. So SAF treats them as **companions**: the person installs them with the tools'
own installers; SAF only detects whether they are present, tells each agent when to use them, and explains install,
privacy and conflicts in one document. SAF never fetches, installs, pins or runs a companion.

## 2. Rules

### The table

1. `COMPANIONS` in `kit/tools-saf/lib/companions.mjs` is the only list of companions. Each entry has: `id`
   (`impeccable` · `graphify`), `name`, `home` (the project's public page), `purpose` (one line), `roles` (the SAF
   roles whose agent files mention it), `install` (the command a person runs — text only), `privacy` (one line),
   `writes` (project paths the tool writes) and `detect` (what rule 3 or 4 looks for). `GUIDE_URL` in the same file is
   the full GitHub address of the guide in the SAF repository —
   `https://github.com/Bellero-Advanced/super-agent-framework/blob/main/docs/companions.md`, the same form as
   `DOCS_URL` in `kit/tools-saf/lib/choices.mjs` — because `docs/*.md` is not in the npm package (`files` in
   `package.json`) and so does not exist in a user's project. Agent templates and the setup skill name a companion by
   its id and point to that URL, never to a local `docs/companions.md`; none copies the install command or the paths.
2. Limits that bound detection (`COMPANION_LIMITS` in the same file): the folder depth searched under the user's
   plugin folder and the number of folders read before the search stops.

### Detection (`saf companions`)

3. **impeccable** is installed when a folder named `impeccable` holding a `SKILL.md` is found, checked in this order:
   the project's `.claude/skills/`, the user's `~/.claude/skills/` (home from `os.homedir()`), and under the user's
   `~/.claude/plugins/` up to `COMPANION_LIMITS.depth` folders deep. Symbolic links are not followed; an unreadable
   folder is skipped. The first hit is reported with its path (the home folder written as `~`).
4. **graphify**: (a) report — `graphify-out/GRAPH_REPORT.md` in the project: present or not, its modified time, and
   whether the newest commit (`git log -1 --format=%ct`) is newer than the report (`stale`); (b) program — whether a
   file named `graphify` (on Windows also `graphify.exe`, `graphify.cmd`) exists in a folder of `PATH`. The program
   is looked up as a file and **never executed**. graphify is **installed** only when (b) finds the program; a report
   without the program gives `installed: no` and the `report:` line still shows the report.
5. `node tools/saf/bin/saf.mjs companions` prints one block per companion: name and purpose; `installed: yes (<where>)`
   or `installed: no — install it yourself: <install> (<GUIDE_URL>)` or `installed: unknown (search stopped)` (section
   4); for graphify also
   `report: <path> · <age> · fresh|stale (older than the last commit)` or `report: none`. Every block ends with the
   privacy line. Exit 0 whatever is found (the command informs, it never gates). `--json` prints the same facts as a
   JSON array (`id`, `installed`, `where`, `report: { path, modified, stale } | null`, `program: bool`). `installed`
   is `true`, `false`, or `null` when the plugin search stopped at `COMPANION_LIMITS` before a hit (unknown, never
   `false`); `where` is `null` unless `installed` is `true`.
6. Detection reads files and runs only `git` (rule 4a). `companions.mjs` imports no `child_process` function other
   than through the existing git helper, opens no network connection and has no install or fetch code path — a unit
   test scans the source.

### Agents and setup use them

7. The designer agent template ("Read first") says: when `graphify-out/GRAPH_REPORT.md` exists, read it before opening
   code to find where things live; it is a map, not the truth — check every claim it makes in the code; when
   `saf companions` says it is stale, say so in the report instead of trusting it.
8. The implementer agent template says the same for orientation as rule 7 — read the report first when it exists, a
   map not the truth, and say so in the report when `saf companions` calls it stale — and: for UI look work, when the `impeccable` skill is
   available in the session, run its audit before the change and its polish or critique after, and put its findings
   in the report. The `ui-frontend` skill template says the same in one line.
9. The designer agent template, for taste-judged work (art, scenes, game feel, UI look), says: when the `impeccable`
   skill is available, the sample card shows 2–3 options produced or critiqued with it (see
   [review-stop.md](review-stop.md) rule 9).
10. `/saf-setup` (`kit/claude/skills/saf-setup/SKILL.md`), right after `detect`, runs
    `node tools/saf/bin/saf.mjs companions` and shows its output with one sentence: optional tools, never installed by
    SAF, how to add them is in the guide at `GUIDE_URL` (the full GitHub address, rule 1). It asks no question and
    writes nothing for companions.

### The document

11. `docs/companions.md` (in the SAF repository; users reach it through `GUIDE_URL`) explains, for each companion: what it is for in SAF terms (which role, which kind of card);
    how to install it (the `install` text of the table, run by the person, with "follow the project's README for the
    current command"); what it writes; the privacy note; and the
    conflicts below. It also has a short table "companion vs skill pack" (who installs · pinned hash · may run code ·
    SAF checks content) that links D-013.
12. Privacy and conflicts the document must state:
    - graphify parses code locally but sends documents and images to the Claude API under the person's own key;
      `graphify-out/` holds summaries of the code and documents — add it to `.gitignore` unless the team chooses to
      share it (then `check-secrets` scans it like any tracked file)
    - graphify can write a section into `CLAUDE.md` and a `PreToolUse` hook into `.claude/settings.json`. SAF
      generates `CLAUDE.md`: `saf upgrade` never touches it, but a `/saf-setup` re-run treats an edited `CLAUDE.md`
      as an edited generated file (it is not one of the living files, `LIVING_FILES` in
      `kit/tools-saf/lib/generate.mjs`) — it archives the edited copy to `docs/archive/pre-saf/` and writes a fresh
      one, so graphify's section is lost unless the person keeps the file with `--keep CLAUDE.md` (and then that file
      gets no template updates). So decline that step (the agents already read the report, rule 7); a hook must not
      add an `env` block (`docs:check` refuses `env` in the tracked settings)
    - impeccable asks to run `scripts/context.mjs` each session: it runs on the person's machine with their
      permissions; read it before allowing it; SAF never runs it
    - neither tool is vetted by SAF; their instructions can tell an agent to run commands, as any skill can
13. `docs/skills.md` links `docs/companions.md` in one sentence; `docs/INDEX.md` has a row for companions.

## 3. Data

- Install texts (the `install` field, text only — confirm each against the project's README when building):
  impeccable `/plugin marketplace add pbakaus/impeccable` then `/plugin install …` as that README names it;
  graphify `pipx install graphifyy` or `uv tool install graphifyy` (a plain `pip install` fails on an
  externally-managed Python), then the project's own setup step, then `/graphify .`
- `COMPANIONS`, `COMPANION_LIMITS`, `GUIDE_URL`, `detectCompanions(root, { home, path, platform })`: `kit/tools-saf/lib/companions.mjs`
- CLI `companions`: `kit/tools-saf/bin/saf.mjs`
- Agent text: `kit/tools-saf/templates/agents/designer.md` · `implementer.md` · skill `templates/skills/ui-frontend/SKILL.md`
- Setup: `kit/claude/skills/saf-setup/SKILL.md` · guide `docs/companions.md`

## 4. Edge cases and errors

- No home folder (CI, a container without `HOME`) → the home checks are skipped; the project checks still run.
- `graphify-out/GRAPH_REPORT.md` is a symbolic link or a folder → `report: none` (not followed).
- Not a git repository, or no commit yet → `stale` is unknown and printed as `freshness unknown (no commit)`.
- A plugin folder with thousands of entries → the search stops at `COMPANION_LIMITS` and prints
  `installed: unknown (search stopped)` rather than `no`; `--json` gives `installed: null`.
- `PATH` empty or unset → `program: no`.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| COMP-AC-01 | a temp project and a temp home: impeccable `SKILL.md` in (a) the project's `.claude/skills/impeccable/`, (b) only the home `~/.claude/skills/impeccable/`, (c) only `~/.claude/plugins/x/y/impeccable/`, (d) nowhere, (e) only behind a symbolic link | `detectCompanions` | (a) yes, project path · (b) yes, `~/.claude/skills/impeccable` · (c) yes, the plugin path · (d) no · (e) no (link not followed) | unit |
| COMP-AC-02 | a temp git repo with `graphify-out/GRAPH_REPORT.md` (a) older than the last commit, (b) newer than it, (c) absent, (d) a symbolic link to a real report, (e) a folder; a `PATH` folder holding an executable `graphify` script that would create a marker file; (f) a report but an empty `PATH` | `detectCompanions` | (a) stale · (b) fresh · (c), (d), (e) `report: null`; `program: true`, `installed: true`; (f) `installed: false`, `program: false`, `report` not null; the marker file never exists | unit |
| COMP-AC-07 | a temp home whose `~/.claude/plugins/` holds more folders than `COMPANION_LIMITS` allows, impeccable nowhere before the limit | `detectCompanions`, `saf companions`, `saf companions --json` | impeccable `installed: null`, `where: null`; the text says `installed: unknown (search stopped)`, never `installed: no` | unit |
| COMP-AC-03 | nothing installed | `saf companions` and `saf companions --json` | exit 0; each block says `installed: no` with the table's install text and the full `GUIDE_URL` (`https://github.com/…/docs/companions.md`); no line names a bare local `docs/companions.md`; the JSON array has both ids with the fields of rule 5 | integration |
| COMP-AC-04 | the source of `companions.mjs` | scanned | no `child_process` import, no `spawn`/`exec` of anything but the shared git helper, no `fetch`/`http`/`https` | unit |
| COMP-AC-05 | the rendered designer and implementer agents and the `ui-frontend` skill (planSetup on a temp project) | read | the designer and the implementer each name `graphify-out/GRAPH_REPORT.md`, "not the truth" and `stale`; the implementer names `impeccable`; `ui-frontend` names `impeccable`; none contains an install command | unit |
| COMP-AC-06 | `docs/companions.md` and `kit/claude/skills/saf-setup/SKILL.md` | read | the guide names the Claude API, `graphify-out/`, `CLAUDE.md`, `/saf-setup`, `docs/archive/pre-saf/`, `--keep`, `PreToolUse`, `scripts/context.mjs`, `pipx install graphifyy` and D-013, and does not say `saf upgrade` changes `CLAUDE.md`; the setup skill runs `companions`, names the full `GUIDE_URL`, and asks no companion question | unit |

Every row fails on the code before T-M5-02: `companions.mjs`, the `companions` command, `docs/companions.md` and the
agent sentences do not exist.

## 6. Out of scope

- Installing, updating, pinning or running a companion; a setup question about companions
- Reading graphify's graph data other than the report's presence and age; parsing `GRAPH_REPORT.md`
- Other companions — a later card adds a row to `COMPANIONS` and a section to the guide
- A check that impeccable's version or content is safe (SAF does not vet third-party instructions)
