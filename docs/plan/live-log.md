# Live-action log

What a live action did: the dry run, the result and how to roll back. One row per action, with the standing orders it ran under. Record one with `npm run task:log -- live <card> --order <O-id>[,…] --dry-run <text> --result <text> --rollback <text>`. Lines below the marker are append-only: never edit or remove one — a mistake is corrected with a new row.

<!-- live log: append only -->
- L-001 · 2026-12-20 · T-M12-01 · orders: O-005 · dry run: Scanned 37 attempts across 34 old CI runs and found 5 matches. Verified the two named local bundles and their SHA256 digests. · result: Five CI log archives deleted (204, subsequent run and attempt logs 404). Workflow records retained. Current release and CI logs available. Both local bundles absent. · rollback: No rollback for deleted GitHub logs or local bundles.
