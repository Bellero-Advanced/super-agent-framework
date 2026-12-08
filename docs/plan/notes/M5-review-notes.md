# M5 review notes (non-blocking, batched for the designer at milestone end)

## T-M5-01 (round 2 pass)

- low · `kit/tools-saf/lib/release.mjs:38-40` — the local secret table is a smaller copy of `run.mjs` `PATTERNS` (no database URL, webhook URLs, `authorization:` header, `?token=`/`?key=` query). Move the secret-name regex, minimum length and patterns into `config.mjs` and use one table in both modules.
- low · `release.mjs:575` — masking uses `ctx.env ?? process.env` but the check always runs with `process.env`; remove `ctx.env` or pass the same environment to the check.
- low · `release.mjs:569-574` — after a timeout Node's error message replaces stderr, so only stdout is in the printed tail.
- low · `release.mjs:570` — a timeout kills only the shell (`spawnSync`), not the process tree as `task:verify`'s `killTree` does; `npm test` children may outlive `commandTimeoutMs`.
- workflow · F-020 — mid-build plan/spec commits by the main session or designer count as the card's files outside `touch`; T-M5-01's `touch` was widened with notes as a workaround.
