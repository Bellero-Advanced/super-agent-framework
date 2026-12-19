---
name: art-review
description: Review candidate art before owner approval and render the review page.
---

# Art review

Give the producer's brief, reference images, candidate files and ledger entries to a fresh, independent `art-reviewer`. Include the review `.md` and generated `.html` paths in the card's `touch`. The review must pass before showing the images to the owner.

Score all five axes in order.

| Axis | Pass example | Fail example |
|---|---|---|
| `brief` | Every requested size and state is present | Missing the mobile crop |
| `reference` | Shape and palette match the references | Silhouette differs from the reference |
| `quality` | Clean edges and legible details at display size | Warped lettering in the final export |
| `consistency` | Lighting and perspective fit the rest of the set | One icon uses a different perspective |
| `rights` | Sources and permitted uses are documented | A reference has no recorded usage rights |

Use one review file with `kind: art` and the card ID in its front matter. Set `subject` to `mock` or `build` and include a `verdict`. Put the five rows in `## Axes` with an axis name, `pass` or `fail`, and short evidence. In `## Images`, list each local path as `- <path> — <caption>`. In `## Findings`, list `- severity <0–3> · <text>`. Write `none` in empty sections. Use a fail verdict if any axis fails or any finding reaches severity 3.

In Codex, the reviewer is read-only. Have them return the complete review Markdown, including front matter. The main session saves it unchanged and renders it with `{{cmd.taskPage}}`. In Claude Code, when writes are allowed, the reviewer writes the single review file and returns the path for the main session to render. When read-only, the reviewer returns the complete Markdown.

Return failures to the producer for another review. After a pass, show the page to the owner and record approved files with `task:approve … --files`. Approval pins the files' contents.
