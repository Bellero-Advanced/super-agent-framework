---
name: migration-rehearsal-checklist
description: Rehearse and verify a database migration and its rollback.
---

# Database migration runbook

Use this checklist for teams changing a database schema or data. Record the migration and evidence paths in the card's `touch`. Use the project's own pinned tooling for database work. A live database change needs a `live: true` card and an active allow order in `orders`.

1. **Target guard.** Verify the expected database identity, environment, and pre-migration baseline before any write. Use the project's target fingerprint where it has one. Stop on any mismatch. Identify money and privilege tables in the scope.
2. **Self-check.** Confirm the migration's prerequisites, backup or recovery point, expected starting state, and acceptance checks. Verify the migration can detect a starting state outside its assumptions.
3. **Red then green.** Show the acceptance checks fail against the unchanged state and pass against the migrated state on an isolated database.
4. **Rehearsal in a rolled-back transaction.** Rehearse the migration on a representative test database and roll back the transaction. Verify that the rehearsal leaves the baseline intact. Stop if the migration cannot be safely rehearsed this way.
5. **Rollback script.** Prepare and test the script that restores the exact live state. Capture the original definitions, values, privileges, and comments that the migration touches. Compare the restored state with that baseline.
6. **Post-check.** Run the post-migration checks against the rehearsed migrated state. Record expected definitions, data invariants, and service checks for the live verification.
7. **Apply.** Check the active order and target guard again. Use the approved project procedure in the agreed window, then rerun the post-check on the live result. Reconcile the migration history through the project's authorized repair procedure if needed.
