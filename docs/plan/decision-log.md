# AI decision log

A choice the spec did not settle that an agent took on its own: what it chose, why, and how to undo it. Record one with `npm run task:log -- decision <card> --what <text> --why <text> [--undo <text>]`. Lines below the marker are append-only: never edit or remove one — a mistake is corrected with a new row. Decisions of the owner stay in docs/DECISIONS.md.

<!-- decision log: append only -->
- A-001 · 2026-12-19 · T-M7-22 · what: Keep candidate folders in pending for each unresolved pack path. Refuse replacement if local comparison is incomplete or finds Git metadata. · why: A mismatched source cannot prove exclusive ownership. Retaining extra files avoids deleting active skills or local history. · undo: Restore sources and rerun setup to resolve ownership. Manage Git-backed copies with Git.
- A-002 · 2026-12-19 · T-M7-29 · what: Keep the source path of each installed skill in manifest.skillOwners. · why: Two packs can ship identical bytes. Preserve independent evidence when packs is unreadable and keep ambiguous legacy folders until recovery. · undo: -
- A-003 · 2026-12-19 · T-M7-23 · what: Recheck the image ledger and milestone budget after a lane merge combines ledger entries · why: Lanes verify separate snapshots and can jointly exceed the milestone budget even when both verifications pass · undo: Remove the image check from mergeLocked and retain card verification.
- A-004 · 2026-12-19 · T-M8-03 · what: Use the existing release-log signal for the report release state · why: Keep it consistent with the plan summary while watch independently enforces the tag. · undo: -
