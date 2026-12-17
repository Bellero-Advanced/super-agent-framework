# Spec — privacy lint: personal data in tracked files is found before a repository goes public

Decision: [D-036](../DECISIONS.md) (decided; brief idea 16, GPS GD-82 · 86 · 87 · 91 · 93, old M8 scope). Card:
T-M7-15. Builds on `check-secrets` (`secrets.mjs`) and the mocks of [ux-loop.md](ux-loop.md) (screenshots are a new
input).

## 1. Purpose

`check-secrets` finds keys and tokens. Personal data is another leak: real e-mail addresses and phone numbers in test
fixtures, a national id in a seed file, GPS coordinates in a screenshot's metadata, a customer name in a log committed by
accident. After this spec `task:privacy` scans tracked files for it, a project can allow known test values, and a gate
can refuse to go public while a finding is open.

## 2. Rules

1. `task:privacy` is read-only and scans the tracked files (`git ls-files`) of the folder, skipping files above
   `PRIVACY_LIMITS.maxBytes` and paths in `workflow.privacy.skip` (globs).
2. Text files: the patterns of `PRIVACY_PATTERNS` (`privacy.mjs`) — e-mail addresses, phone numbers (international and
   Thai forms), Thai national id numbers with a valid check digit, payment card numbers passing the Luhn check, IPv4
   addresses outside private and documentation ranges. Each finding prints `file:line kind <masked value>` — never the
   whole value.
3. Images (`.png`, `.jpg`, `.jpeg`, `.webp`): metadata only, no pixels — EXIF GPS tags and text chunks (`tEXt`,
   `iTXt`) matching the patterns of rule 2. A PNG mock written by `task:mocks` carries no such chunk.
4. Allowed values: `workflow.privacy.allow` (list of exact values or `/regex/`) and the documentation ranges built into
   `PRIVACY_PATTERNS` (`example.com`, `example.org`, `555-01xx`-style test numbers, `192.0.2.0/24`) never count.
5. Exit 0 with no finding, 1 with findings or a tracked file that was not read (too large, unreadable, gone — each named) (count per kind on the last line), 2 on a usage error. `--json` prints the
   findings with masked values.
6. Before going public: the setup skill and `docs/releasing.md` say to run `npm run task:privacy` before a repository
   is made public, and the plan README template (en, th) says a milestone
   may list it as an exit gate command (next to the `task:log --check` line).
7. The `qa-runner` template says screenshots for evidence use test data only and are checked with `task:privacy`.

## 3. Data

- `PRIVACY_PATTERNS`, `PRIVACY_LIMITS`, `scanPrivacy`: `kit/tools-saf/lib/privacy.mjs` (new) · `workflow.privacy` in the
  schema and `config.mjs` · script `task:privacy` in `ENGINE_SCRIPTS`

## 4. Edge cases and errors

- A binary file that is not an image → skipped. A broken image header → one line "could not read metadata", no crash.
- A value in the allow list that is also a real person's → the project's choice; the lint cannot tell.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| PRIV-AC-01 | a tracked fixture with `somchai@gmail.com`, `+66 81 234 5678`, a Thai id with a valid check digit, `4111 1111 1111 1111` | `task:privacy` | four findings with masked values and kinds; exit 1 | unit |
| PRIV-AC-02 | `user@example.com`, a Thai id with a wrong check digit, `192.0.2.10`, `10.0.0.5` | `task:privacy` | no finding; exit 0 | unit |
| PRIV-AC-03 | a JPEG with EXIF GPS tags; a PNG with a `tEXt` chunk holding an e-mail; a clean PNG | `task:privacy` | two findings (gps, email); the clean PNG none | unit |
| PRIV-AC-04 | `workflow.privacy.allow: ["somchai@gmail.com"]` | `task:privacy` on AC-01's fixture | three findings | unit |
| PRIV-AC-05 | an untracked file with an e-mail | `task:privacy` | not scanned | unit |
| PRIV-AC-06 | the setup skill, `docs/releasing.md`, the qa-runner template | the docs test runs | each names `task:privacy` | unit |

Every row fails on today's code: `task:privacy` does not exist.

## 6. Out of scope

- OCR of image pixels · names of people (no reliable pattern) · scanning git history (only the tracked tree)
