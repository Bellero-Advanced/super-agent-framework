# M12 cleanup after D-044

The owner authorized the cleanup under O-005 on 2026-12-20 with “ลบได้เลย และเอา backlog เข้าได้เลยและ Go”.

## GitHub Actions

The dry run scanned all 37 attempts from 34 CI runs in `Bellero-Advanced/super-agent-framework` before the history rewrite. Five attempts contained the former workflow name. The other 32 had no match. Every attempt log was available for the scan.

| CI run ID | Delete response | Run and attempt log check | Run record check |
|---|---|---|---|
| 50546345654 | HTTP 204 | HTTP 404 | Available |
| 50543931730 | HTTP 204 | HTTP 404 | Available |
| 50543863901 | HTTP 204 | HTTP 404 | Available |
| 50543792402 | HTTP 204 | HTTP 404 | Available |
| 50543522763 | HTTP 204 | HTTP 404 | Available |

Two run-level downloads needed a second check before returning HTTP 404. Their attempt log downloads returned HTTP 404 on the first check. The v0.8.0 CI run (50591619096) and release run (50592798892) still had downloadable log archives. GitHub Support and any cached commits are outside this cleanup.

## Local bundles

The dry run verified both Git bundles and their SHA256 digests. The main session rechecked the digests before removing the files. Both files were confirmed absent after deletion.

- `saf-backup-before-rewrite-2026-12-19.bundle`
- `saf-backup-before-rewrite-2026-12-20.bundle`

The deletions are irreversible. Raw logs and credentials were omitted from this note.
