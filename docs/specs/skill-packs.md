# Spec — skill packs from other repositories (local folder, pinned content)

Decision: [D-013](../DECISIONS.md) (decided — deferred to M3). Cards: T-M3-13 (rules 1–7) · T-M4-01 (rules 8–12,
14–17) · T-M4-02 (rule 13) — were T-M2-03 · T-M2-23 · T-M2-24; T-M4-01 and T-M4-02 were T-M3-14 and T-M3-15, moved to M4
by owner order 2026-11-25 (0.2.0 ships the format and `pack show` only) · T-M7-28 (rules 18–22) and T-M7-29 (the "owns" part of
rule 11, D-040 decided). **Security-relevant:** every card of this spec is built and reviewed with the `security-review` skill.

## 1. Purpose

Teams have their own skills and want to share them across projects. Today the only packs are the six in the kit. With
this spec a pack is a folder in a documented format that can live in its own repository; the project brings it in with
its own git (a submodule or a clone), names it in `skills.external` with a content hash, and setup and upgrade install
its skills like kit packs. SAF itself never downloads anything.

## 2. Trust model

A skill is text that every agent session may load and follow. Installing a pack means trusting its text the way you
trust code: it can ask for tools (`allowed-tools`) and tell an agent to run commands (Claude Code's own permission
prompts still apply). So:

- **Explicit opt-in:** a pack is installed only when a `skills.external` entry names it; nothing is discovered.
- **Show first:** `saf pack show <path>` lists every file that would be installed, the tools each skill asks for and
  the files that are refused, before anyone adds the entry; the interview always runs it and asks.
- **Pinned content:** each entry carries the pack's sha256 content hash. Changed content is never installed until a
  person reviews it and updates the hash. The source version is pinned by the project's git (a submodule commit).
- **No network, no code:** SAF never fetches, never runs anything from a pack, and copies only Markdown files into the
  pack's own skill folders. Packs cannot ship hooks, settings, agents, commands or scripts.
- **Not covered:** signatures, a registry, sandboxing what a skill tells an agent to do.

## 3. Rules

### Format

1. A pack is a folder with `saf-pack.json` — `name`, `version` (non-empty text), `description`, `skills` (a non-empty
   list of unique skill names) — and `skills/<skill>/SKILL.md` for each listed skill, plus any other `.md` files in
   that skill's folder (sub-folders allowed). Names match the name pattern in `kit/tools-saf/lib/packs.mjs`.
2. Each `SKILL.md` has frontmatter with `name` equal to its folder and a non-empty `description`.
3. Installed files are the regular `.md` files under the listed skill folders. Any other file (other extensions, files
   outside `skills/<listed skill>/`, unlisted skill folders) is **refused**: never copied, listed by `pack show`.
4. A symbolic link anywhere in the pack, a path that leaves the pack folder, or more files or bytes than `PACK_LIMITS`
   (`packs.mjs`) → the pack is invalid.
5. A pack skill whose name equals a core skill, a kit pack, `saf-setup`, or a skill of another `skills.external` pack
   → the pack is invalid, naming the clash.

### Hash and inspection

6. The content hash is sha256 over the installed files plus `saf-pack.json`, sorted by POSIX path relative to the pack
   folder, each as path, a zero byte, its text with line endings normalised to LF, a zero byte. The same commit hashes
   the same on every OS; refused files do not count.
7. `saf pack show <path>` is read-only: it prints name, version, description, each skill with its description and the
   tools its `allowed-tools` asks for, every installed file with its size, every refused file, the hash, and the exact
   `skills.external` entry to add. Exit 0 valid · 1 invalid (problems listed) · 2 usage.

### Install (setup and upgrade)

8. `skills.external` in `saf.config.json` is a list of `{ "path", "sha256" }` (default empty). `path` is relative to
   the project root or absolute; the docs recommend a git submodule inside the repository so teammates and CI see the
   same files.
9. Setup (`generate`) and `saf upgrade` (`refreshKitFiles`) install each entry whose pack is valid and whose hash
   matches: files are rendered with the project's template data (like kit skills) into `.claude/skills/<skill>/` and
   recorded in `.saf/manifest.json`, which also records the pack's name, path, version, hash and skills.
10. Hash mismatch, missing folder or invalid pack → that pack is not installed or updated; files already installed stay
    byte-identical (never removed for this reason); the run still succeeds and warns with the reason — for a mismatch
    the new hash and the names of the files that would change.
11. A pack whose entry was removed: its unedited installed files are removed, edited ones kept (as for a dropped kit
    pack). Edited installed files are kept on upgrade and re-run like kit skills.
    When a pack's record in the manifest cannot be read (`packs` is not an object, or its `skills` is not a list), rule 10
    wins over this rule: every installed skill folder that no other entry or valid record owns stays, is recorded under
    that pack again and the run warns that the record was rebuilt; such a folder is retired by this rule only after the
    pack installs again or its entry is removed.
    An entry or record **owns** a skill folder in a run only when, in that run, it writes the folder's files, keeps them
    under its own valid record, or is another pack's valid record that lists the folder. An entry that only lists the
    skill in its `saf-pack.json` but fails (hash mismatch, missing folder, invalid pack) owns nothing, so it never takes
    a folder away from an unreadable record; the unreadable records are carried after every entry was handled (review
    backlog B-192, T-M7-29).
12. SAF writes pack files only inside `.claude/skills/<pack skill>/` and never executes, imports or fetches anything.

### Packs SAF ships (T-M7-28, [D-040](../DECISIONS.md) decided)

18. SAF's own packs live in `kit/tools-saf/packs/<name>/` (shipped in the npm package; the engine copy carries them to
    `tools/saf/packs/` on init, upgrade and `saf:refresh` — this refines D-040's `kit/packs/` path, the choice is unchanged) in the format of rules 1–5; `PACKS_SHIPPED`
    (`packs.mjs`) lists their names. They are never installed by themselves.
19. `saf pack add <name>` (the CLI, like `saf pack show`: `node tools/saf/bin/saf.mjs pack add <name>`; no npm script) prints
    the `pack show` output of that pack first, then — only with `--yes` — copies the pack folder to `packs/<name>/` in
    the project (refused when that folder exists and differs) and appends the `skills.external` entry with its hash to
    `saf.config.json`; without `--yes` it writes nothing and ends with the `--yes` command. The install itself is the
    next setup or upgrade (rule 9), unchanged.
20. `saf pack list` prints every shipped pack with its description and whether this project has an entry for it.
21. The copied folder is the project's from then on (its own git pins it, as with a submodule); a newer SAF never
    changes it. `saf pack add <name> --update` shows the difference and, with `--yes`, replaces the folder and the hash.
22. The setup skill offers shipped packs in group 5 (no recommended answer, as rule 13) through `pack list` and
    `pack add`.

### Interview

13. Group 5 asks "Skill packs from a folder?" (key `skills.external`, a `value` question with one explanation in
    `choices.mjs`). For each path the person gives, the skill runs `pack show`, shows its output as printed, says in one
    line that a skill is instructions agents will follow, and asks "Install this pack?" — Yes · No, with **no**
    recommended marker. Yes → the entry with the printed hash; No → nothing.
    On a re-run where `skills.external` already holds entries, the skill lists them, says they stay as they are
    (upgrade checks their hashes on every run), and asks only for new folders; to remove a pack the person deletes its
    entry (T-M6-12, review backlog B-126).

### Install safety (from the T-M3-13 review)

The install is the first step that writes pack content into a project, so it trusts nothing it read earlier.

14. Every install (setup, dry run, upgrade) runs `readPack` again for each entry — an earlier `pack show` is never
    trusted — and passes the names already taken (core skills, kit packs, `saf-setup`, the skills of earlier entries,
    and every skill folder in `.claude/skills/` that SAF did not write — no manifest entry) so a clash (rule 5) is
    found at install time: a pack never replaces a hand-written skill. A clash with an earlier pack's **name** and a
    clash with an earlier skill's name have different messages (T-M6-12, B-119 · B-120).
15. Each installed file and `saf-pack.json` is opened once without following a symbolic link (`O_NOFOLLOW` where the
    OS has it; elsewhere the `lstat` before and the `fstat` after the open agree on device, inode and type) and the open
    handle is checked with `fstat`: a regular file within `PACK_LIMITS`. Anything else → the pack is invalid.
16. The hash is computed over the bytes read in rule 15, and the text that is rendered and written is that same decoded
    text (LF line endings, a leading BOM dropped, as rule 6 reads it). No file is read a second time between hashing
    and copying.
17. The "inside `.claude/skills/`" check (edge cases) compares the real paths (`realpath`) of the pack folder and of the
    project's `.claude/skills/`, so a symbolic link in a parent folder cannot hide a pack that would install over itself;
    the real parent folder of every destination stays inside the project's real `.claude/skills/<skill>/`.
    A pack whose real folder is the project's real `.claude` folder, or lies inside it, is refused the same way. A
    destination file that is itself a symbolic link is never written through: the pack is not installed for that
    file and the warning names the link (T-M6-12, B-118 · B-121).

## 4. Data

- `PACK_LIMITS`, the name pattern, `readPack`, `packHash`: `kit/tools-saf/lib/packs.mjs`
- `skills.external`: schema `kit/tools-saf/schema/saf.config.schema.json` · defaults `kit/tools-saf/lib/config.mjs`
- Core skills and kit packs: `CORE_SKILLS` · `SKILL_PACKS` in `config.mjs`
- Packs SAF ships: `kit/tools-saf/packs/<name>/` · `PACKS_SHIPPED` (read only): `kit/tools-saf/lib/packs.mjs` · `pack add`,
  `pack list` (they write, and `packs.mjs` never writes — PACK-AC-01): `kit/tools-saf/lib/generate.mjs` and `kit/tools-saf/bin/saf.mjs`

## 5. Edge cases and errors

- Two entries with the same path or the same pack name → the second is invalid (clash)
- A pack folder inside `.claude/skills/` itself → refused (it would install over itself)
- Windows checkouts with CRLF → same hash (rule 6)
- `stack.packageManager: "none"` changes nothing here

## 6. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PACK-AC-01 | a valid fixture pack with two skills, a README and a `run.sh` | `saf pack show <path>` | exit 0; prints name, version, both skills with descriptions and asked tools, the installed files with sizes, README and `run.sh` as refused, the hash and the entry; no file written anywhere | unit |
| PACK-AC-02 | packs with: no `saf-pack.json` · a listed skill without `SKILL.md` · frontmatter name ≠ folder · a symlink · a skill named `tdd` · more files than `PACK_LIMITS` | `pack show` | exit 1 for each, naming the problem | unit |
| PACK-AC-03 | the valid pack; the same pack with CRLF line endings; one byte changed in a `SKILL.md`; a refused file changed | `packHash` | LF and CRLF hash the same; the byte change changes the hash; the refused file does not | unit |
| PACK-AC-04 | a project with a `skills.external` entry and the right hash, a `SKILL.md` holding `{{cmd.taskVerify}}` | setup | `.claude/skills/<skill>/SKILL.md` holds the project's verify command; `run.sh` is not copied; the manifest records the files and the pack | unit |
| PACK-AC-05 | the installed pack; then its content changes; then its folder is removed | `upgrade` | installed files byte-identical in both cases; warnings name the pack, the new hash and the changed file, and the missing folder; nothing written outside `.claude/skills/` | unit |
| PACK-AC-06 | the installed pack with one file edited by hand | the entry is removed, setup runs again | unedited pack files are removed, the edited one is kept and listed | unit |
| PACK-AC-07 | `choices.mjs`, `questions.md`, `SKILL.md` | the docs test runs | `skills.external` is a group-5 value question with one explanation in en and th and a Key-column row; the skill runs `pack show` before asking and the install question has no "(recommended)" | unit |
| PACK-AC-08 | (a) a `skills.external` path reached through a symlinked folder whose real path is inside the project's `.claude/skills/`; (b) two entries whose packs both list a skill `team-review`; (c) an installed pack whose `skills/<skill>/SKILL.md` is then replaced by a symbolic link to a file with the same text | setup, then `upgrade` for (c) | (a) and the second entry of (b) install nothing and warn naming the reason (inside `.claude/skills/` · the clash); the first entry of (b) installs; (c) installed files byte-identical and the warning names the link | unit |
| PACK-AC-09 | (a) a `skills.external` path whose real folder is the project's `.claude`; (b) a hand-written `.claude/skills/team-review/SKILL.md` with no manifest entry and a pack that lists `team-review`; (c) an installed pack whose destination `SKILL.md` was replaced by a symbolic link to a file outside the project with the **same** text (so its hash still equals the manifest), then the pack's `SKILL.md` changes and its entry gets the new hash | setup; upgrade for (c) | (a) and (b) install nothing and warn naming the reason (inside `.claude` · the hand-written skill); the hand-written file is byte-identical; (c) the outside file is byte-identical (today upgrade writes the new text through the link), the warning names the link | unit |
| PACK-AC-10 | a pack named `alpha` after an earlier pack that has a skill named `alpha`; a pack named like an earlier pack | setup | the first warning says the name is used by a skill of the earlier pack; the second says it is used by another pack | unit |
| PACK-AC-11 | pack A installed with its manifest record broken (`skills` not a list); entry B (hash mismatch) lists the same skill folder as A | setup, setup again, then `upgrade` | every run keeps the folder's files byte-equal, records them under A again and warns that the record was rebuilt; B installs nothing and owns nothing | unit |
| PACK-AC-12 | `kit/tools-saf/packs/creative/` shipped | `saf pack add creative` without `--yes`; then with `--yes` | the first prints the `pack show` output and the `--yes` line, nothing written; the second writes `packs/creative/` byte-equal and one `skills.external` entry whose hash equals `packHash` | unit |
| PACK-AC-13 | `packs/creative/` exists and differs; an unknown pack name | `saf pack add creative --yes`; `saf pack add nope` | refused naming the folder / listing the shipped names; nothing written | unit |
| PACK-AC-14 | a project with an entry for `creative` only | `saf pack list` | every shipped pack with its description; `creative` marked as added | unit |
| PACK-AC-15 | `packs/creative/` added, then the shipped pack changes | `saf pack add creative --update`; then with `--yes` | the difference listed, nothing written; then the folder and the hash replaced | unit |

## 7. Out of scope

- Fetching a pack by URL, a registry, signatures or version ranges — the project's git does the fetching and pinning
- Packs that ship agents, commands, rules, hooks or settings
