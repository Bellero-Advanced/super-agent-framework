import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { cleanup, gitRepo, lib, planRepo, tmp, write } from "../helpers.mjs";

/** Lane room from the machine (docs/specs/machine-capacity.md rules 1-9). Every reading is injected — no test reads the real machine. */
const { loadConfig, ConfigError, LANE_CEILING } = await lib("config.mjs");
const { CAPACITY, laneRoom } = await lib("capacity.mjs");
const { loadPlan } = await lib("plan.mjs");
const { pickParallel } = await lib("parallel.mjs");
const { generate } = await lib("generate.mjs");
after(cleanup);

const GIB = 1024 ** 3;
/** A machine with room for `lanes` lanes in memory and disk (the cores are given separately). */
const machine = (cores, { memLanes = 10, diskLanes = 10 } = {}) => ({
  cores,
  freeMemory: CAPACITY.memoryReserve + memLanes * CAPACITY.memoryPerLane,
  freeDisk: CAPACITY.diskReserve + diskLanes * CAPACITY.diskPerLaneMin,
  trackedBytes: 0,
});
const wf = (w) => ({ version: 1, workflow: w });
const load = (code) => {
  const root = tmp();
  write(root, "saf.config.json", wf({ lanes: { code } }));
  return () => loadConfig(root, {});
};

test("CAP-AC-01 lanes.code accepts \"auto\"; another string and a number above the ceiling name workflow.lanes.code", () => {
  assert.equal(load("auto")().workflow.lanes.code, "auto");
  for (const bad of ["many", LANE_CEILING + 1]) {
    assert.throws(load(bad), (e) => e instanceof ConfigError && e.message.includes("workflow.lanes.code"), String(bad));
  }
});

test("CAP-AC-02 the room is the smallest of cores, memory and disk, and names the limiting resource", () => {
  const eight = laneRoom(machine(8), 0, {});
  assert.equal(eight.room, Math.floor(8 / CAPACITY.coresPerLane));
  assert.equal(eight.limit.resource, "cores");
  const wide = laneRoom(machine(64, { memLanes: 2 }), 0, {});
  assert.equal(wide.room, 2);
  assert.equal(wide.limit.resource, "memory");
  const tight = laneRoom(machine(64, { diskLanes: 1 }), 0, {});
  assert.deepEqual([tight.room, tight.limit.resource], [1, "disk"]);
  assert.equal(laneRoom({ ...machine(64), freeMemory: 0 }, 0, {}).room, 0, "less than the reserve never goes below 0");
});

test("CAP-AC-03 the lanes already in progress are added back to the memory and disk room", () => {
  const m = machine(64, { memLanes: 1 });
  assert.equal(laneRoom(m, 2, {}).room, 3);
  assert.equal(laneRoom(m, 2, {}).limit.resource, "memory");
  assert.equal(laneRoom(machine(64, { diskLanes: 1 }), 2, {}).room, 3);
});

test("CAP-AC-02 a reading that cannot be taken is left out of the minimum and named", () => {
  const r = laneRoom({ cores: 8, freeMemory: undefined, freeDisk: undefined }, 0, {});
  assert.equal(r.room, Math.floor(8 / CAPACITY.coresPerLane));
  assert.deepEqual(r.unread, ["memory", "disk"]);
  assert.equal(laneRoom({}, 0, {}).limit, null, "nothing readable: no limit named, the ceiling applies");
});

const five = [1, 2, 3, 4, 5].map((n) => ({ id: `T-M1-0${n}`, touch: [`d${n}/**`] }));
const picked = async (code, room) => {
  const r = await planRepo({ config: { workflow: { lanes: { code, main: 1 } } }, cards: five });
  return pickParallel(loadPlan(r.root, r.config), undefined, room);
};

test("CAP-AC-04 with \"auto\" a room of 2 picks two cards and the third says which resource stopped it", async () => {
  const room = laneRoom(machine(64, { memLanes: 2 }), 0, {});
  const r = await picked("auto", room);
  assert.equal(r.parallel.code.length, 2);
  const third = r.skipped.find((s) => s.id === "T-M1-03");
  assert.ok(third.reason.endsWith(`machine room: ${room.limit.resource} ${room.limit.value})`), third.reason);
  assert.match(third.reason, /^code lane is full \(2 card\(s\), counting cards in progress — machine room: memory /);
});

test("CAP-AC-04 with \"auto\" and no room given the cap is the ceiling", async () => {
  assert.equal((await picked("auto", undefined)).parallel.code.length, 5);
});

test("CAP-AC-05 an integer cap wins: three picked although the machine has room for one", async () => {
  const r = await picked(3, laneRoom(machine(2), 0, {}));
  assert.equal(r.parallel.code.length, 3);
  assert.ok(r.skipped.every((s) => !s.reason.includes("machine room")));
});

test("CAP-AC-06 generate shows the auto words, never machine numbers, and two runs are byte-equal", () => {
  const out = () => {
    const root = gitRepo();
    generate(root, { project: { name: "Demo", type: "api" }, stack: { packageManager: "none" }, workflow: { lanes: { code: "auto" } } }, { now: new Date("2026-01-02T00:00:00Z") });
    return ["CLAUDE.md", "docs/plan/README.md", "saf.config.json"].map((f) => readFileSync(join(root, f), "utf8"));
  };
  const [a, b] = [out(), out()];
  assert.deepEqual(a, b);
  assert.ok(a[1].includes("code auto — from this machine"), "the README caps line");
  assert.ok(a[1].includes("## 5. Parallel lanes"), "auto counts as lanes on");
  assert.ok(JSON.parse(a[2]).workflow.lanes.code === "auto");
});
