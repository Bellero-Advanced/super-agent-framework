---
name: scanner-pin-policy
description: Review version and checksum pins for project-managed scanners.
---

# Scanner pin policy

Use this checklist when a project uses external security scanners such as gitleaks or osv-scanner. The project team owns scanner execution.

1. Record an exact version and the expected sha256 for each approved artifact in the project's own tooling. Record the artifact identity and platform alongside each pin.
2. Review pin changes with the tool owner. Treat a version change and its new checksum as one change. Resolve missing or inconsistent pins before approving the change.
3. Keep the pin record and approval evidence in the card's `touch`. Record the owner's approval of the reviewed pin files with `task:approve … --files`.
