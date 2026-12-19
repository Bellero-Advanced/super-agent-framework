---
name: art-brief
description: Write and review image briefs and hand generation to a GPT session when needed.
---

# Image briefs

Put reference images first. List their paths, the elements each defines and any usage restrictions. Raise conflicts with the owner before finalizing the brief.

Record the card ID, purpose, audience, placement, pixel dimensions, aspect ratios, formats and required states. Specify the visual style, crop and clear space, important details, exclusions and each expected project-relative output path. Get a review of the brief and check the image budget before generating.

In Codex, prefer native GPT image generation when available. If only the main Codex session exposes the tool, give that session the brief and references. From Claude Code or Codex without native generation, hand the approved brief and reference files to a GPT session with image generation. Include the card ID and expected paths. Never request, read, store, write or print API keys. Use the session's image tool and return the actual files to the card's worktree.

After the actual image file returns, resume the same card and shared ledger. Prepare the requested output formats, then follow the image ledger and art review skills.
