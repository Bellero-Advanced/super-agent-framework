# Packs SAF ships

Use `node tools/saf/bin/saf.mjs pack list` to see the shipped packs. Preview a pack with `node tools/saf/bin/saf.mjs pack add <name>`, then add `--yes` to copy it into the project and record its content hash. Setup or upgrade installs the pack's skills. See [Skills](skills.md#packs-saf-ships--saf-pack-add) for installation and updates.

For Codex, run `node tools/saf/bin/codex.mjs sync` after setup or upgrade to make installed skills and enabled roles available. Claude Code reads the skills installed in `.claude/skills/`.

- `node tools/saf/bin/saf.mjs pack add creative` — For teams commissioning generated images who need briefs, budget tracking, and art review.
- `node tools/saf/bin/saf.mjs pack add mobile-release` — For teams preparing App Store or Google Play releases.
- `node tools/saf/bin/saf.mjs pack add hardware` — For teams integrating devices, drivers, and external protocols.
- `node tools/saf/bin/saf.mjs pack add owner-switches` — For teams with owner-only switches for regulated integrations.
- `node tools/saf/bin/saf.mjs pack add ops-runbooks` — For teams planning maintenance, backups, and recovery drills.
- `node tools/saf/bin/saf.mjs pack add submodule-deploy` — For teams whose submodule pushes deploy production.
- `node tools/saf/bin/saf.mjs pack add db-migration` — For teams rehearsing database migrations and their rollback.
- `node tools/saf/bin/saf.mjs pack add security-scanners` — For teams reviewing scanner versions and checksums in their own tooling.

## Creative

The creative pack contains `art-brief`, `art-ledger` and `art-review`. Enable the `art-producer` and `art-reviewer` roles in `roles.enabled` and rerun SAF setup to render their files.

Configure the image ledger and budget before generating. Include the ledger, image outputs, review `.md` and generated `.html` paths in the card's `touch`. This example allows 12 ledger entries per milestone and keeps the default shared changelog.

```json
{
  "workflow": {
    "images": {
      "dirs": ["art/**"],
      "ledger": "docs/design/image-ledger.jsonl",
      "budget": 12
    },
    "sharedAppend": ["CHANGELOG.md", "docs/design/image-ledger.jsonl"]
  }
}
```

1. Write a brief with reference images first. Specify each output's purpose, format, dimensions and states.
2. In Codex, prefer native GPT image generation when available, including in the main session when the art role cannot access it. In Claude Code or Codex without native generation, hand the approved brief, reference files, card ID and expected paths to a GPT session with image generation. This workflow requires no API key.
3. After the actual image file returns, resume the same card and shared ledger. Record each generated file with its path, SHA-256, card, brief, provider name and timestamp.
4. Ask a fresh, independent `art-reviewer` to review the candidate files. In Codex, the reviewer is read-only and must return the complete review Markdown, including front matter. The main session saves it unchanged and renders it with `task:page <file>`. In Claude Code, when writes are allowed, the reviewer writes the single review file for the main session to render. The reviewer returns the complete Markdown when read-only. Show the owner the page after the review passes. Record the owner's approval with `task:approve … --files` to pin the bytes. Give revisions to approved images new paths.

The session summary and `task:report <M>` show milestone image usage. `task:verify` checks the SHA-256 of every changed image still present against the ledger and enforces the budget. If parallel lanes would exceed the budget when combined, the second merge is rolled back. The owner can increase the budget in `saf.config.json`. See [workflow settings](config-reference.md#workflow).
