import { spawnSync } from "node:child_process";
import { availableParallelism, freemem, tmpdir, totalmem } from "node:os";
import { existsSync, lstatSync, readdirSync, statfsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { commonGitDir, git } from "./git.mjs";
import { loadPerCore, measureStatus, lockPathFor } from "./measure.mjs";
import { activeCards, loadPlan } from "./plan.mjs";
import { textFor } from "./text.mjs";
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
  if (!read.length) return { room: Infinity, limit: null, unread, rooms: [] };
  const least = read.reduce((a, b) => (b.room < a.room ? b : a));
  return { room: Math.max(0, least.room), limit: { resource: least.resource, value: least.value }, unread, rooms: read };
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

/**
 * DOCTOR — what `saf doctor` judges (docs/specs/machine-capacity.md rules 10-14), with the reason of each:
 * - tempPrefixes: the names this engine and its tests give the temp folders they leave behind
 * - tempAgeMs 24 h: a folder younger than a day may belong to a run that is still going
 * - dockerTimeoutMs 10 s: `docker system df` answers at once when the daemon is up; longer means it is not
 * - diskFloor 2 GiB: below it the machine stops being able to write; under `CAPACITY.diskReserve`, which is the comfortable margin
 */
export const DOCTOR = { tempPrefixes: ["saf-"], tempAgeMs: 24 * 3600 * 1000, dockerTimeoutMs: 10_000, diskFloor: 2 * GIB };

/** A name with a control character could forge a line or a command: such a folder is counted, never printed. */
const CONTROL = /[\u0000-\u001f\u007f]/;
const mib = (bytes) => (bytes >= GIB ? gib(bytes) : `${(bytes / 1024 ** 2).toFixed(1)} MiB`);
const days = (ms) => `${Math.floor(ms / (24 * 3600 * 1000))} d`;
const quote = (p, win) => (win ? `"${p}"` : /^[\w./:@+-]+$/.test(p) ? p : `'${p.replaceAll("'", "'\\''")}'`);
/** A reading that may throw: `[value, null]`, or `[undefined, what]` when it cannot be taken (rule 17). */
const attempt = (fn) => {
  try {
    const v = fn();
    return known(v) || typeof v !== "number" ? [v, null] : [undefined, "unreadable"];
  } catch {
    return [undefined, "unreadable"];
  }
};

/**
 * Rules 10-15: the doctor's facts as `{ lines, json, exit }`. Read only — every reading comes from `probe` (a test hands a
 * made-up one; `doctorProbe` reads this machine), and nothing here removes, writes or prunes: a command is printed, never run.
 * probe: machine() totalMemory() load() tempDir() tempFreeDisk() tempEntries() worktrees() used() measure() docker(args) platform
 */
export function doctorReport(root, probe, config) {
  const lines = [];
  const problems = [];
  const win = probe.platform === "win32";
  const cannot = (label, what) => lines.push(`${label}: could not read ${what}`);
  const json = { problems };

  const [machine] = attempt(() => probe.machine());
  const m = machine ?? {};
  const [load, loadErr] = attempt(() => probe.load());
  if (loadErr) cannot("cpu", "load");
  else lines.push(`cpu: ${known(m.cores) ? `${m.cores} cores` : "cores unknown"} · load ${load.toFixed(2)} per core`);
  json.cores = m.cores ?? null;
  json.loadPerCore = load ?? null;

  const [total] = attempt(() => probe.totalMemory());
  if (known(m.freeMemory)) lines.push(`memory: ${gib(m.freeMemory)} free${known(total) ? ` of ${gib(total)}` : ""}`);
  else cannot("memory", "free memory");
  json.memory = { free: m.freeMemory ?? null, total: total ?? null };

  const [tempFree, tempErr] = attempt(() => probe.tempFreeDisk());
  if (known(m.freeDisk)) lines.push(`disk: ${gib(m.freeDisk)} free (repository file system)`);
  else cannot("disk", "free disk");
  if (tempErr) cannot("temp disk", "free disk");
  else lines.push(`temp disk: ${gib(tempFree)} free (${(attempt(() => probe.tempDir())[0] ?? "temp folder")})`);
  json.disk = { repo: m.freeDisk ?? null, temp: tempFree ?? null };

  const [lock, lockErr] = attempt(() => probe.measure());
  lines.push(lockErr ? "measure lock: could not read measure lock" : `measure lock: ${lock}`);
  json.measureLock = lock ?? null;

  const [used, usedErr] = attempt(() => probe.used());
  if (usedErr) cannot("lane room", "lanes in use");
  const cap = config.workflow.lanes.code;
  const r = laneRoom(m, used ?? 0, config);
  const figures = r.rooms.map((x) => `${x.resource} ${x.room} (${x.value})`).concat(r.unread.map((u) => `${u} unread`)).join(" · ");
  const roomText = r.limit ? String(r.room) : "no limit read";
  lines.push(`lane room: ${cap === "auto" ? `${roomText} lane(s) — ${figures}` : `${roomText} lane(s) from this machine — ${figures} · the integer ${cap} is used, the machine is not read for the cap`}`);
  json.laneRoom = { cap, room: r.limit ? r.room : null, limit: r.limit, rooms: r.rooms, unread: r.unread };

  const [trees, treesErr] = attempt(() => probe.worktrees());
  json.staleWorktrees = [];
  if (treesErr) cannot("worktrees", "worktrees");
  for (const t of (trees ?? []).filter((x) => !x.held)) {
    const command = `git worktree remove ${quote(t.path, win)}`;
    json.staleWorktrees.push({ path: t.path, command });
    lines.push(`stale worktree: ${basename(t.path)} — no card in progress names it · ${command}`);
  }

  const [entries, entriesErr] = attempt(() => probe.tempEntries());
  json.tempFolders = [];
  if (entriesErr) cannot("temp folders", "temp folders");
  const leaked = (entries ?? []).filter((x) => DOCTOR.tempPrefixes.some((p) => x.name.startsWith(p)) && x.ageMs > DOCTOR.tempAgeMs);
  const clean = leaked.filter((x) => !CONTROL.test(x.name) && !CONTROL.test(x.path));
  if (clean.length < leaked.length) lines.push(`skipped ${leaked.length - clean.length} temp folder(s) whose name has a control character — look at the temp folder by hand`);
  for (const e of clean) {
    const command = win ? `rmdir /s /q ${quote(e.path, true)}` : `rm -rf ${quote(e.path, false)}`;
    json.tempFolders.push({ path: e.path, bytes: e.bytes, ageMs: e.ageMs, command });
    lines.push(`leaked temp folder: ${e.name} — ${mib(e.bytes)} · ${days(e.ageMs)} old · ${command}`);
  }

  json.docker = { found: false };
  try {
    const d = probe.docker(["system", "df"]);
    if (d.status === 0) {
      const advice = textFor(config.people?.docLanguage).doctor.dockerAdvice;
      json.docker = { found: true, summary: d.stdout.trim(), advice };
      lines.push(`docker: ${d.stdout.trim().split(/\r?\n/).join(" | ")}`, `docker advice: ${advice}`);
    } else {
      json.docker = { found: true, answers: false };
      lines.push("docker: not answering (docker system df failed or timed out)");
    }
  } catch {
    lines.push("docker: not found");
  }

  if (known(m.freeDisk) && m.freeDisk < DOCTOR.diskFloor) problems.push(`free disk is ${gib(m.freeDisk)}, below ${gib(DOCTOR.diskFloor)} — free disk space (remove the leaked folders and stale worktrees above) before a heavy run`);
  if (cap === "auto" && r.limit && r.room === 0) problems.push(`lane room is 0 (${r.limit.resource}: ${r.limit.value}) — wait for a lane to finish or free ${r.limit.resource} before starting a code card`);
  lines.push(...problems.map((p) => `✗ ${p}`));
  if (!problems.length) lines.push("ok: within limits");
  const exit = problems.length ? 1 : 0;
  json.exit = exit;
  return { lines, json, exit };
}

/** Size of a folder in bytes: the sum of its files, links not followed; a file that vanishes counts 0. */
function folderBytes(p) {
  let sum = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      try {
        if (e.isDirectory()) walk(f);
        else if (e.isFile()) sum += lstatSync(f).size;
      } catch {
        /* gone while reading */
      }
    }
  };
  try {
    walk(p);
  } catch {
    /* unreadable folder */
  }
  return sum;
}

/** The probe of this machine for `doctorReport` — read only. `root` is the folder the command runs in (main folder or a lane). */
export function doctorProbe(root, config, now = Date.now()) {
  const worktreeDir = config.workflow.worktreeDir;
  const main = dirname(resolve(root, commonGitDir(root)));
  const statfs = (dir) => {
    const s = statfsSync(dir);
    return Number(s.bavail) * Number(s.bsize);
  };
  const planOf = () => loadPlan(main, config);
  return {
    machine: () => readMachine(main, { worktreeDir }),
    totalMemory: () => totalmem(),
    load: () => loadPerCore(),
    tempDir: () => tmpdir(),
    tempFreeDisk: () => statfs(tmpdir()),
    tempEntries: () =>
      readdirSync(tmpdir())
        .filter((n) => DOCTOR.tempPrefixes.some((p) => n.startsWith(p)))
        .flatMap((name) => {
          const path = join(tmpdir(), name);
          try {
            const s = lstatSync(path);
            return s.isDirectory() ? [{ name, path, ageMs: now - s.mtimeMs, bytes: folderBytes(path) }] : [];
          } catch {
            return [];
          }
        }),
    worktrees: () => {
      const dir = join(main, worktreeDir);
      if (!existsSync(dir)) return [];
      const plan = planOf();
      const held = new Set(activeCards(plan).map((c) => plan.evidence.get(c.id)?.worktree).filter(Boolean).map((w) => resolve(main, w)));
      return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => ({ path: join(dir, e.name), held: held.has(resolve(dir, e.name)) }));
    },
    used: () => {
      const plan = planOf();
      return activeCards(plan).filter((c) => heldLane(plan, c) === "code").length;
    },
    measure: () => measureStatus(lockPathFor(root)),
    docker: (args) => {
      const r = spawnSync("docker", args, { encoding: "utf8", timeout: DOCTOR.dockerTimeoutMs, killSignal: "SIGKILL" });
      if (r.error?.code === "ENOENT") throw r.error;
      return { status: r.status ?? 1, stdout: r.stdout ?? "" };
    },
    platform: process.platform,
  };
}
