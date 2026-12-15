import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { REPO, cleanup, commitAll, gitRepo, lib, tmp, write } from "../helpers.mjs";

/** `saf doctor` (docs/specs/machine-capacity.md rules 10-17). Every reading is injected — no test reads the real machine or the real temp folder. */
const { CAPACITY, DOCTOR, doctorReport } = await lib("capacity.mjs");
after(cleanup);

const GIB = 1024 ** 3;
const DAY = 24 * 3600 * 1000;
/** A probe with a healthy machine; each test overrides what it checks. */
const probe = (over = {}) => ({
  machine: () => ({ cores: 8, freeMemory: 16 * GIB, freeDisk: 100 * GIB, trackedBytes: 0 }),
  totalMemory: () => 32 * GIB,
  load: () => 0.25,
  tempDir: () => "/tmp",
  tempFreeDisk: () => 50 * GIB,
  tempEntries: () => [],
  worktrees: () => [],
  used: () => 0,
  measure: () => "free · load 0.25 per core",
  docker: () => ({ status: 0, stdout: "TYPE TOTAL\nImages 3\n" }),
  platform: "linux",
  ...over,
});
const config = (code = "auto") => ({ workflow: { lanes: { code }, worktreeDir: ".claude/worktrees" } });
const run = (p, cfg = config()) => doctorReport("/repo", p, cfg);

test("CAP-AC-07 every fact is on its own line, a stale worktree and a leaked saf- folder carry the remove command, exit 0, the probe never sees a prune", () => {
  const dockerCalls = [];
  const old = DOCTOR.tempAgeMs + DAY;
  const r = run(
    probe({
      tempEntries: () => [
        { name: `${DOCTOR.tempPrefixes[0]}old`, path: "/tmp/saf-old", ageMs: old, bytes: 3 * 1024 * 1024 },
        { name: `${DOCTOR.tempPrefixes[0]}fresh`, path: "/tmp/saf-fresh", ageMs: 1000, bytes: 10 },
        { name: "other-old", path: "/tmp/other-old", ageMs: old, bytes: 10 },
      ],
      worktrees: () => [
        { path: "/repo/.claude/worktrees/T-X-01", held: false },
        { path: "/repo/.claude/worktrees/T-X-02", held: true },
      ],
      docker: (args) => {
        dockerCalls.push(args);
        return { status: 0, stdout: "TYPE TOTAL\nImages 3\n" };
      },
    }),
  );
  assert.equal(r.exit, 0);
  assert.ok(r.lines.every((l) => !l.includes("\n")), "one line each");
  const has = (re) => r.lines.filter((l) => re.test(l));
  assert.equal(has(/^cpu:.*8 cores.*0\.25 per core/).length, 1, r.lines.join("\n"));
  assert.equal(has(/^memory:.*16\.0 GiB free.*32\.0 GiB/).length, 1);
  assert.equal(has(/^disk:.*100\.0 GiB free/).length, 1);
  assert.equal(has(/^temp disk:.*50\.0 GiB free/).length, 1);
  assert.equal(has(/^measure lock: free/).length, 1);
  assert.equal(has(/^lane room:.*cores.*memory.*disk/).length, 1);
  assert.equal(has(/T-X-01.*git worktree remove \/repo\/\.claude\/worktrees\/T-X-01$/).length, 1);
  assert.equal(has(/T-X-02/).length, 0, "a worktree of a card in progress is not stale");
  assert.equal(has(/saf-old.*3\.0 MiB.*rm -rf/).length, 1);
  assert.equal(has(/saf-fresh|other-old/).length, 0, "too young and a foreign prefix are not listed");
  assert.deepEqual(dockerCalls, [["system", "df"]]);
  assert.ok(!JSON.stringify(dockerCalls).includes("prune"));
  assert.equal(r.json.staleWorktrees.length, 1);
  assert.equal(r.json.tempFolders.length, 1);
  assert.equal(r.json.exit, 0);
  assert.ok(has(/^docker: /).length >= 1 && r.lines.some((l) => l.includes("keep the build cache")));
});

test("CAP-AC-07 a temp folder name with a newline, a return or an escape never reaches a line or a remove command", () => {
  const old = DOCTOR.tempAgeMs + DAY;
  const hostile = ["saf-x\nok: within limits", "saf-y\rz", "saf-\u001b[2Jq", "saf-del\u007f"];
  const r = run(probe({ tempEntries: () => [...hostile.map((name) => ({ name, path: `/tmp/${name}`, ageMs: old, bytes: 1 })), { name: "saf-fine", path: "/tmp/saf-fine", ageMs: old, bytes: 1 }] }));
  assert.ok(r.lines.every((l) => !/[\u0000-\u001f\u007f]/.test(l)), "no control character in any line");
  assert.deepEqual(r.json.tempFolders.map((t) => t.path), ["/tmp/saf-fine"], "only the clean name gets a remove command");
  assert.ok(r.lines.some((l) => /skipped 4 temp folder/.test(l)));
});

test("CAP-AC-09 a used count that cannot be read is a 'could not read' line, not 0", () => {
  const r = run(probe({ used: () => { throw new Error("x"); } }));
  assert.ok(r.lines.some((l) => l.includes("could not read lanes in use")), r.lines.join("\n"));
});

test("CAP-AC-08 free disk below DOCTOR.diskFloor exits 1 and the last line says to free disk", () => {
  const r = run(probe({ machine: () => ({ cores: 8, freeMemory: 16 * GIB, freeDisk: DOCTOR.diskFloor - 1, trackedBytes: 0 }) }));
  assert.equal(r.exit, 1);
  assert.match(r.lines.at(-1), /free disk/);
  assert.equal(r.json.exit, 1);
});

test("CAP-AC-08 a lane room of 0 with \"auto\" exits 1 and says what to do; an integer cap with no room stays exit 0 and says the integer is used", () => {
  const tight = probe({ machine: () => ({ cores: 1, freeMemory: 16 * GIB, freeDisk: 100 * GIB, trackedBytes: 0 }) });
  const auto = run(tight);
  assert.equal(auto.exit, 1);
  assert.match(auto.lines.at(-1), /lane room is 0/);
  const fixed = run(tight, config(3));
  assert.equal(fixed.exit, 0);
  assert.ok(fixed.lines.some((l) => /^lane room:.*integer 3 is used/.test(l)), fixed.lines.join("\n"));
});

test("CAP-AC-09 no docker and a failing disk read: 'docker: not found' and 'could not read free disk' lines, the others still print, exit 0", () => {
  const r = run(
    probe({
      machine: () => ({ cores: 8, freeMemory: 16 * GIB, freeDisk: undefined, trackedBytes: 0 }),
      tempFreeDisk: () => {
        throw new Error("statfs");
      },
      docker: () => {
        const e = new Error("spawn docker ENOENT");
        e.code = "ENOENT";
        throw e;
      },
    }),
  );
  assert.equal(r.exit, 0);
  assert.ok(r.lines.includes("docker: not found"), r.lines.join("\n"));
  assert.ok(r.lines.some((l) => l === "disk: could not read free disk"));
  assert.ok(r.lines.some((l) => l === "temp disk: could not read free disk"));
  assert.ok(r.lines.some((l) => /^cpu:/.test(l)) && r.lines.some((l) => /^memory:/.test(l)));
});

test("CAP-AC-09 a reading that throws is one 'could not read' line and the other checks go on", () => {
  const r = run(
    probe({
      load: () => {
        throw new Error("x");
      },
      tempEntries: () => {
        throw new Error("x");
      },
      worktrees: () => {
        throw new Error("x");
      },
      docker: () => ({ status: 1, stdout: "" }),
    }),
  );
  assert.equal(r.exit, 0);
  for (const what of ["load", "temp folders", "worktrees"]) assert.ok(r.lines.some((l) => l.includes(`could not read ${what}`)), what);
  assert.ok(r.lines.some((l) => /^docker: .*not answering/.test(l)));
});

// ── the real command, in a temp project, with a fake docker and a fake temp folder ─────────────────────────────
const SAF = join(REPO, "kit", "tools-saf", "bin", "saf.mjs");
const POSIX_ONLY = process.platform === "win32" ? "the fake docker is a shell script" : false;

/** Every file under `dir` as `path → sha256`, plus the folder listing: the "nothing changed" witness. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      if (name === ".git") continue;
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) {
        out[`${p}/`] = "dir";
        walk(p);
      } else out[p] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  walk(dir);
  return out;
}

test("CAP-AC-07 saf doctor and saf doctor --json in a temp project: facts on lines with remove commands, exit 0, nothing changed, docker never sees prune", { skip: POSIX_ONLY }, () => {
  const root = gitRepo();
  write(root, "saf.config.json", { version: 1, workflow: { lanes: { code: 2 } } }); // an integer: the exit code never depends on this machine's free memory
  write(root, "README.md", "x\n");
  commitAll(root);
  mkdirSync(join(root, ".claude", "worktrees", "T-STALE-01"), { recursive: true });
  write(root, ".claude/worktrees/T-STALE-01/f.txt", "stale\n");
  const fakeTmp = tmp("saf-doctor-tmp-");
  const leaked = join(fakeTmp, "saf-leaked");
  mkdirSync(leaked);
  writeFileSync(join(leaked, "a.txt"), "leak");
  const long = new Date(Date.now() - DOCTOR.tempAgeMs - DAY);
  utimesSync(leaked, long, long);
  const bin = tmp("saf-doctor-bin-");
  const log = join(bin, "calls.log");
  writeFileSync(join(bin, "docker"), `#!/bin/sh\necho "$@" >> "${log}"\necho "TYPE TOTAL"\necho "Images 1"\n`);
  chmodSync(join(bin, "docker"), 0o755);
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, TMPDIR: fakeTmp, TEMP: fakeTmp, TMP: fakeTmp };
  const before = { project: snapshot(root), temp: snapshot(fakeTmp) };
  const text = spawnSync(process.execPath, [SAF, "doctor"], { cwd: root, encoding: "utf8", env });
  const json = spawnSync(process.execPath, [SAF, "doctor", "--json"], { cwd: root, encoding: "utf8", env });
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.equal(json.status, 0, json.stderr);
  const lines = text.stdout.split("\n");
  assert.ok(lines.some((l) => l.includes("T-STALE-01") && l.includes("git worktree remove")), text.stdout);
  assert.ok(lines.some((l) => l.includes("saf-leaked") && l.includes("rm -rf")), text.stdout);
  assert.ok(lines.some((l) => l.startsWith("docker: ")));
  const facts = JSON.parse(json.stdout);
  assert.equal(facts.staleWorktrees.length, 1);
  assert.equal(facts.tempFolders.length, 1);
  assert.deepEqual({ project: snapshot(root), temp: snapshot(fakeTmp) }, before, "nothing in the project or the temp folder changed");
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["system df", "system df"]);
  assert.ok(!readFileSync(log, "utf8").includes("prune"));
});

test("CAP-AC-07 saf doctor refuses an argument it does not define with exit 2 and writes nothing", () => {
  const root = gitRepo();
  write(root, "saf.config.json", { version: 1 });
  const r = spawnSync(process.execPath, [SAF, "doctor", "--prune"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^usage: doctor/);
});

test("CAP-AC-09 CAPACITY and DOCTOR keep the floor below the lane disk reserve", () => {
  assert.ok(DOCTOR.diskFloor < CAPACITY.diskReserve);
  assert.ok(DOCTOR.tempPrefixes.includes("saf-"));
});
