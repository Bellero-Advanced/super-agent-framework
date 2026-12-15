import { availableParallelism, freemem } from "node:os";
import { existsSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.mjs";
import { activeCards } from "./plan.mjs";
import { heldLane } from "./parallel.mjs";

/**
 * Lane room from the machine (docs/specs/machine-capacity.md rules 2-3): how many code lanes this machine has room for.
 * The readings are plain data, so a test hands `laneRoom` a made-up machine and never reads the real one.
 *
 * CAPACITY — the picked defaults (D-038), with the reason of each:
 * - coresPerLane 2: a lane builds and runs a test suite at once, so one lane keeps about two cores busy
 * - memoryReserve 2 GiB: left for the editor, the browser and the agent sessions themselves
 * - memoryPerLane 1.5 GiB: a node test run plus a dev server in one lane
 * - diskReserve 5 GiB: left free so a full disk never stops a merge half way
 * - diskPerLaneMin 1 GiB: the least a lane can take, used when the tracked size is unknown or tiny
 * - checkoutFactor 3: a lane is a checkout (the tracked size) plus its install and build output
 */
const GIB = 1024 ** 3;
export const CAPACITY = { coresPerLane: 2, memoryReserve: 2 * GIB, memoryPerLane: 1.5 * GIB, diskReserve: 5 * GIB, diskPerLaneMin: GIB, checkoutFactor: 3 };

const gib = (bytes) => `${(bytes / GIB).toFixed(1)} GiB`;
const known = (n) => Number.isFinite(n);
/** Run a reading; `undefined` when it cannot be taken (rule 3). */
const tryRead = (fn) => {
  try {
    const v = fn();
    return known(v) ? v : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Rule 3: `{ cores, freeMemory, freeDisk, trackedBytes }` — a reading that cannot be taken is `undefined`.
 * `io` swaps the readers (a test); `worktreeDir` is where the free disk is read.
 */
export function readMachine(root, { worktreeDir = ".claude/worktrees", io = {} } = {}) {
  const read = { cores: availableParallelism, memory: freemem, statfs: statfsSync, tracked: (cwd) => git(cwd, ["ls-tree", "-r", "-l", "HEAD"]), ...io };
  const dir = existsSync(join(root, worktreeDir)) ? join(root, worktreeDir) : root;
  return {
    cores: tryRead(() => read.cores()),
    freeMemory: tryRead(() => read.memory()),
    freeDisk: tryRead(() => {
      const s = read.statfs(dir);
      return Number(s.bavail) * Number(s.bsize);
    }),
    trackedBytes: tryRead(() => read.tracked(root).split("\n").reduce((sum, line) => sum + (Number(line.split(/\s+/)[3]) || 0), 0)),
  };
}

/**
 * Rule 2: `{ room, limit, unread }` — room is the smallest of the cores, memory and disk rooms (never below 0), `limit` the
 * resource that gave it with its figure in plain units (null when nothing could be read), `unread` the readings left out.
 * `used` = code-lane cards in progress, added back to memory and disk because the free figures already count them.
 */
export function laneRoom(machine, used, _config) {
  const perLaneDisk = Math.max(CAPACITY.diskPerLaneMin, (machine.trackedBytes ?? 0) * CAPACITY.checkoutFactor);
  const rooms = [
    ["cores", machine.cores, (v) => Math.floor(v / CAPACITY.coresPerLane), (v) => `${v} cores`],
    ["memory", machine.freeMemory, (v) => used + Math.floor(Math.max(0, v - CAPACITY.memoryReserve) / CAPACITY.memoryPerLane), (v) => `${gib(v)} free`],
    ["disk", machine.freeDisk, (v) => used + Math.floor(Math.max(0, v - CAPACITY.diskReserve) / perLaneDisk), (v) => `${gib(v)} free`],
  ];
  const read = rooms.filter(([, v]) => known(v)).map(([resource, v, room, say]) => ({ resource, value: say(v), room: room(v) }));
  const unread = rooms.filter(([, v]) => !known(v)).map(([resource]) => resource);
  if (!read.length) return { room: Infinity, limit: null, unread };
  const least = read.reduce((a, b) => (b.room < a.room ? b : a));
  return { room: Math.max(0, least.room), limit: { resource: least.resource, value: least.value }, unread };
}

/**
 * Rule 4: what the callers pass to `pickParallel` — the room for a plan, or `undefined` when the cap is an integer (the machine is
 * then not read) or worktree lanes are off. The machine is read once per call; `read` swaps the reader (a test).
 */
export function machineRoom(plan, root, read = (r, dir) => readMachine(r, { worktreeDir: dir })) {
  const w = plan.config.workflow;
  if (!w.worktrees || w.lanes.code !== "auto") return undefined;
  const used = activeCards(plan).filter((c) => heldLane(plan, c) === "code").length;
  return laneRoom(read(root, w.worktreeDir), used, plan.config);
}
