---
paths:
  - "**/*.test.*"
  - "**/*.spec.*"
  - "**/test_*.py"
  - "**/*_test.py"
  - "**/*_test.go"
  - "tests/**"
  - "test/**"
  - "e2e/**"
---

# Rules for test files

- A test that proves an acceptance scenario has the scenario id in its name (`FEAT-AC-01 …`) — `npm run spec:matrix` maps them
- Tests assert behaviour the spec describes, not implementation details; one reason to fail per test
- Deterministic: fixed seeds, fake clocks, no real network or paid APIs in unit tests, no sleeps to wait for state
- Databases in tests: a local database whose name ends in `_test`, or an in-memory one — never shared or production data
- Fake secrets in fixtures are built at runtime (string concatenation) so secret scanners never match a real-looking value
- A flaky test is a bug: fix the cause; never add retries or widen timeouts just to get green
- Never delete or weaken an assertion to make a card pass — the card's size caps include tests (M ≤ 600 · L ≤ 1200 lines)

## Lanes run at the same time

- Name machine-wide resources (containers, volumes, databases, ports, temp folders) with the lane's own name or port (`task:env`) — a Docker Compose project too (`-p`), so `workflow.cleanup` can find what an interrupted run left
- Never assert on machine-wide state (a list of every container, volume or process) — other lanes own some of it
- Clean up only what the test created
