# Spec — lane room from the machine, and `saf doctor`

Decisions: [D-037](../DECISIONS.md) (decided, owner order 2026-12-15: how many lanes run follows the machine that runs
them, not a fixed count) and [D-038](../DECISIONS.md) (decided 2026-12-15 — the defaults below). Cards: T-M7-05 (rules 1–9) ·
T-M7-06 (rules 10–17) · T-M7-07 (rule 18). Source: the old M8 scope "`saf doctor` and machine hygiene" (brief idea 9),
the AEGIZOR comparison "a heavy-run queue gated by load per core vs `measure.mjs`". Builds on
[lane-caps.md](lane-caps.md) (whose §6 "detecting the machine's CPU, memory or disk" this spec now covers) and
[multi-milestone.md](multi-milestone.md) rule 6.

## 1. Purpose

With several milestones active, the code-lane cap decides how much work runs at once. A fixed number is wrong on most
machines: too high on a laptop (each lane is a full checkout, an install and a test run), too low on a workstation.
After this spec a project can say `workflow.lanes.code: "auto"` and the engine counts the lanes the machine has room
for, from its CPU cores, free memory and free disk, every time it decides. `saf doctor` shows the same numbers, plus
leaked temp folders, stale worktrees, the measure lock and Docker advice, before a heavy run — and never deletes
anything.

## 2. Rules

### `lanes.code: "auto"`

1. `workflow.lanes.code` is an integer from 0 to `LANE_CEILING` (unchanged) **or** the string `"auto"`. The schema
   accepts both; `saf.config.local.json` may set either ([lane-caps.md](lane-caps.md) rule 4). The setup skill
   recommends `"auto"`, so new setups write it; the engine default for a config without the key stays the integer in
   `DEFAULTS` (so tests and old configs never read the machine); `saf upgrade` never changes an existing value. Every
   engine reader that compared the cap with a number (for example `lanesOn` in `generate.mjs`) treats `"auto"` as
   lanes on.
2. With an integer, the cap is that integer (today; the machine is not read). With `"auto"`, the cap is
   `min(LANE_CEILING, room)`, where `room` is computed by `laneRoom(machine, used, config)` in `capacity.mjs` from the
   `CAPACITY` table (same file):
   - cores: `floor(cores ÷ CAPACITY.coresPerLane)`
   - memory: `used + floor(max(0, freeMemory − CAPACITY.memoryReserve) ÷ CAPACITY.memoryPerLane)`
   - disk: `used + floor(max(0, freeDisk − CAPACITY.diskReserve) ÷ diskPerLane)`, where `diskPerLane` is the larger of
     `CAPACITY.diskPerLaneMin` and the size of the tracked files at HEAD times `CAPACITY.checkoutFactor`
   - `room` is the smallest of the three, never below 0; `used` is the number of code-lane cards in progress
     (counting every milestone).
3. `machine` is read by `readMachine(root)` (`capacity.mjs`): cores from `os.availableParallelism()`, free memory from
   `os.freemem()`, free disk of the file system that holds `workflow.worktreeDir` from `fs.statfsSync`, tracked size
   from `git ls-tree -r -l HEAD`. A value that cannot be read is left out of the minimum and named in the reason.
4. `pickParallel` stays pure: the caller (`task:next`, `task:start`, the next proposal of `task:merge`) reads the
   machine once and passes the room in. No environment variable sets or overrides the room (lane-caps rule 5).
5. When the machine room stops a card, the reason is `code lane is full (<n> card(s), counting cards in progress —
   machine room: <resource> <value>)`, naming the resource that gave the smallest room (cores, memory or disk) and its
   value in plain units.
6. The lane-port check (lane-caps rule 3) treats `"auto"` as `LANE_CEILING`.
7. `workflow.lanes.main` stays exactly 1 and `workflow.sideLanes.max` is unchanged; side cards still use only room the
   active milestones leave.
8. Generated files show `"auto"` as words from the text table (`auto — from this machine`), never machine numbers
   (lane-caps rule 8).
9. `setup` asks for the lanes with `auto` as the recommended answer; `choices.mjs` explains `auto` in en and th (what
   it reads, that the number changes with free memory and disk, that an integer turns it off).

### `saf doctor`

10. `node tools/saf/bin/saf.mjs doctor` (script `task:doctor` in `ENGINE_SCRIPTS`) is read-only. It prints, one line
    each: CPU cores and load per core (`loadPerCore` in `measure.mjs`), free and total memory, free disk of the
    repository's file system and of the temp folder, the measure lock (`measureStatus`), and the lane room of rule 2
    with each resource's figure (also when `lanes.code` is an integer: then it says the integer is used).
11. Stale worktrees: every folder under `workflow.worktreeDir` with no card in progress whose evidence names it; each
    line ends with the exact command to remove it (`git worktree remove <path>`) — the doctor never runs it.
12. Leaked temp folders: entries of `os.tmpdir()` whose name starts with one of `DOCTOR.tempPrefixes` and that are
    older than `DOCTOR.tempAgeMs`, with their size; the line gives the command to remove them and never runs it.
13. Docker: when `docker` is on the `PATH`, the doctor runs `docker system df` (read-only, timeout
    `DOCTOR.dockerTimeoutMs`) and prints its summary and the advice line from the text table (prune images and stopped
    containers, keep the build cache); when Docker is missing or does not answer, one line says so. The doctor never
    runs a prune.
14. Exit 0 when everything is within `DOCTOR` limits; exit 1 when free disk is below `DOCTOR.diskFloor` or the lane
    room is 0 with `"auto"` — the last line says what to do. `--json` prints the same facts as one object.
15. The doctor writes nothing: no file in the repository, no evidence, no lock.
16. It works in the main folder and in a lane worktree (it reads the common git folder for the measure lock).
17. Windows: `fs.statfsSync` and `os.availableParallelism()` exist on every supported Node; a check that throws is one
    line "could not read <what>" and the other checks go on.

### Docs

18. `docs/config-reference.md` (`lanes`), `docs/card-lifecycle.md` (Parallel lanes), the plan README templates and the
    setup skill say what `"auto"` reads and that `npm run task:doctor` shows it; `docs/INDEX.md` lists the spec.

## 3. Data

- `CAPACITY`, `DOCTOR`, `laneRoom`, `readMachine`, `doctorReport`: `kit/tools-saf/lib/capacity.mjs` (new)
- schema: `kit/tools-saf/schema/saf.config.schema.json` (`workflow.lanes.code`) · `LANE_CEILING`, `loadConfig`:
  `kit/tools-saf/lib/config.mjs`
- cap reasons: `pickParallel` in `kit/tools-saf/lib/parallel.mjs` · `startCard` in `kit/tools-saf/lib/task.mjs`
- explanations: `CHOICES` in `kit/tools-saf/lib/choices.mjs` · words: `kit/tools-saf/lib/text.mjs`

## 4. Edge cases and errors

- Several sessions on one machine read free memory at different moments and may see different rooms; each one counts
  the cards in progress from tracked evidence, so the worst case is one lane more than the room for a moment. Free
  memory already accounts for the lanes that run, which is why `used` is added back in rule 2.
- `lanes.code: 0` → every card works in the main folder (unchanged); `"auto"` with no room → code cards wait for
  room (they are not moved to the main folder) and the reason says why; main-folder cards still run.
- A machine with one core: the cores room may be 0 → code cards wait; main-folder cards still run.
- The tracked size cannot be read (no commit yet) → `CAPACITY.diskPerLaneMin` is used.

## 5. Acceptance

| id | given | when | then | test layer |
|---|---|---|---|---|
| CAP-AC-01 | `lanes.code: "auto"`, then `"many"`, then `LANE_CEILING + 1` | `loadConfig` | `"auto"` loads; the other two are errors naming `workflow.lanes.code` | unit |
| CAP-AC-02 | a machine of 8 cores, memory and disk with room for 10 lanes, no card in progress; `CAPACITY.coresPerLane` from the table | `laneRoom` | the room equals `floor(8 ÷ coresPerLane)` and the limiting resource is cores; with 64 cores and memory for 2 lanes it is 2 and memory | unit |
| CAP-AC-03 | the machine of CAP-AC-02 with 2 code cards in progress and memory free for 1 more | `laneRoom` | memory room = 3 (`used` added back) | unit |
| CAP-AC-04 | `"auto"`, a machine with room 2, five non-overlapping todo code cards | `pickParallel` | two picked; the third's reason ends `machine room: <resource> <value>` | unit |
| CAP-AC-05 | `lanes.code: 3` (integer) and a machine with room 1 | `pickParallel` | three picked (the integer wins; the machine is not read) | unit |
| CAP-AC-06 | a project with `"auto"` | `generate` on two machines with different rooms | byte-equal generated files showing the `auto` words | unit |
| CAP-AC-07 | a temp project with a stale worktree folder, a leaked `saf-` temp folder older than the age limit, a fake `docker` on PATH | `saf doctor`; `saf doctor --json` | each fact on its own line with the remove command for the folders; exit 0; nothing in the project or the temp folder changed (hashes and listing equal before and after); Docker prune never called | integration |
| CAP-AC-08 | free disk below `DOCTOR.diskFloor` (injected) | `saf doctor` | exit 1 and the last line says to free disk | unit |
| CAP-AC-09 | no `docker` on PATH; `fs.statfsSync` throwing | `saf doctor` | "docker: not found" and "could not read free disk" lines; other lines printed; exit 0 | unit |
| CAP-AC-10 | the config reference, card lifecycle, plan README templates, setup skill and `choices.mjs` | the docs test runs | each names `"auto"`, what it reads, and `task:doctor`; `choices.mjs` explains `auto` in en and th | unit |

Every row fails on today's code: the schema refuses `"auto"`, `capacity.mjs` and the doctor do not exist.

## 6. Out of scope

- A background watcher or a daemon (SAF runs no background process, D-017)
- Deleting temp folders, worktrees or Docker data (the doctor only prints the command)
- GPU, network or per-process memory accounting
- A room for the main-folder lane (it stays one card)
