---
name: art-ledger
description: Record generated files and track the milestone image budget.
---

# Image ledger

Set `workflow.images` in `saf.config.json` with `dirs` (project-relative image globs), `ledger` (a project-relative JSON Lines file) and `budget` (the maximum number of rows per milestone). Add the ledger path to `workflow.sharedAppend` and to the `touch` of each card that records images. This lets separate worktrees append entries to the same ledger. SAF keeps both sets of appended lines when merging and checks the combined budget.

Append one JSON object on its own line for each generated image as soon as its file returns. Use these fields.

| Field | What to record |
|---|---|
| `path` | Image path relative to the project, with forward slashes |
| `sha256` | SHA-256 of the exact bytes at that path |
| `card` | SAF card ID |
| `brief` | Brief path or identifier |
| `provider` | Provider name, such as GPT image generation |
| `at` | Generation time as an ISO 8601 timestamp |

Save each revision of an approved image at a new path. Keep previous ledger rows, including for deleted files. If post-processing creates another file covered by `dirs`, record that file with its own path and hash too. Store provider names only. Never put API keys in the ledger.

Check the milestone usage in the session summary or `{{cmd.taskReport}}` before generating. Each entry counts toward the budget of the card's milestone. Verification requires a matching hash for every changed image that still exists. When the budget is exhausted, the owner can raise `workflow.images.budget` in the project config.
