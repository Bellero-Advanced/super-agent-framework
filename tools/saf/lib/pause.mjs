import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { doctorProbe, doctorReport } from "./capacity.mjs";
import { currentBranch, git, gitWrite, isMainFolder, resolveCommit, samePath, showFile } from "./git.mjs";
import { MergeLockHeld, PAUSE_HOLDER, takeMergeLock } from "./mergelock.mjs";
import { globToRegExp } from "./glob.mjs";
import { MIRROR_FILE, RESUME_FILE, STATE_FILE, activeCards, activeMilestones, budgetAsk, cardStatus, doneCount, formatTime, loadPlan, sliceAsk, verifySummary } from "./plan.mjs";
import { cardHeld, heldText, readInside } from "./reviews.mjs";
import { LANE_FILE, TaskError, branchEvidence, evidencePath, laneDirProblem, refuseInLane, refuseWhileMerging, requireValid, startCard, writeGenerated } from "./task.mjs";
import { scriptCommand } from "./config.mjs";
import { textFor } from "./text.mjs";

/**
 * `task:pause` and `task:resume` — docs/specs/pause-resume.md. Pause closes the lane worktrees (branches and evidence stay), writes the
 * resume note and deletes the build outputs the project names; resume reads the note and reopens the lanes through `task:start --worktree --resume`.
 * Nothing here changes a milestone's status, stops a process or forces git: a worktree with uncommitted files is kept.
 */

/**
 * Data, not logic: the commit subject of a pause · how many names a refusal lists · the size units · `keepNames`: names that hold a repository's own data (never entered by the clean walk,
 * and a folder holding one is never deleted whole) · `installOutput`: what the lane install leaves in a lane, by package manager — an ignored file there is put back by `task:resume`, so it does not keep a lane open.
 */
export const PAUSE = {
  subject: "chore(plan): pause (task:pause)",
  listMax: 8,
  units: [["GiB", 2 ** 30], ["MiB", 2 ** 20], ["KiB", 2 ** 10]],
  keepNames: [".git"],
  installOutput: { npm: ["node_modules"], pnpm: ["node_modules"], yarn: ["node_modules", ".yarn", ".pnp.cjs", ".pnp.loader.mjs"], bun: ["node_modules"] },
};

const errText = (e) => (e instanceof Error ? e.message : String(e)).trim().split("\n")[0];
const listed = (xs) => (xs.length > PAUSE.listMax ? [...xs.slice(0, PAUSE.listMax), `… ${xs.length - PAUSE.listMax} more`] : xs).join(" · ");
const size = (bytes) => {
  const [name, unit] = PAUSE.units.find(([, u]) => bytes >= u) ?? ["B", 1];
  return unit === 1 ? `${bytes} B` : `${(bytes / unit).toFixed(1)} ${name}`;
};
const nowOf = (ctx) => (ctx.now?.() ?? new Date()).toISOString();

/** What git shows in a folder, as `{ ignored, path }` (`--no-renames`, so every `-z` entry is one path). Ignored folders are shown whole (`node_modules/`). */
function entriesOf(dir, ignored) {
  const args = ["status", "--porcelain", "-z", "--no-renames", ...(ignored ? ["--ignored"] : ["--untracked-files=all"])];
  return git(dir, args).split("\0").filter(Boolean).map((l) => ({ ignored: l.startsWith("!! "), path: l.slice(3) }));
}
const uncommitted = (dir) => entriesOf(dir, false).map((e) => e.path);

/** Is an ignored path of a lane one that `task:resume` puts back (rule 3)? The lane label, a `laneEnv.to` equal to its source, the lane install output. */
function restorable(ctx, rel, laneDir) {
  const path = rel.replace(/\/$/, "");
  if (path === LANE_FILE) return true;
  const env = ctx.config.workflow.laneEnv;
  if (env && path === env.to) {
    try {
      return lstatSync(join(laneDir, path)).isFile() && readFileSync(join(laneDir, path)).equals(readInside(ctx.root, env.from) ?? Buffer.alloc(0));
    } catch {
      return false;
    }
  }
  const names = ctx.config.workflow.laneInstall ? (PAUSE.installOutput[ctx.config.stack.packageManager] ?? []) : [];
  return names.some((n) => path === n || path.startsWith(`${n}/`));
}

function listedWorktrees(root) {
  return git(root, ["worktree", "list", "--porcelain", "-z"]).split("\0")
    .filter((entry) => entry.startsWith("worktree ")).map((entry) => entry.slice(9));
}

/** Find the first linked component below the root. A missing path is fine. */
function linkedComponent(root, rel) {
  let p = root;
  for (const part of rel.split("/")) {
    p = join(p, part);
    try {
      if (lstatSync(p).isSymbolicLink()) return relative(root, p).split(sep).join("/");
    } catch {
      return null;
    }
  }
  return null;
}

function linkProblem(root, rel) {
  const link = linkedComponent(root, rel);
  return link ? `${link} is a link — ${rel} is not written` : null;
}

function pauseLaneProblem(root, config, worktree) {
  const problem = laneDirProblem(root, config, worktree);
  if (problem) return problem;
  const link = linkedComponent(root, normalize(worktree).split(sep).join("/"));
  return link ? `${link} is a link — ${worktree} is not touched` : null;
}

function safeWrite(root, rel, data) {
  const bad = linkProblem(root, rel);
  if (bad) throw new TaskError(bad);
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), data);
}

/** Problems of the `workflow.pause.clean` globs — a glob must stay inside the repository (rule 4). */
export function cleanProblems(patterns) {
  return patterns.flatMap((p) => {
    if (typeof p !== "string" || !p.trim()) return [`workflow.pause.clean: an entry is empty`];
    const parts = p.split("/");
    if (p.includes("\\")) return [`workflow.pause.clean: ${p} has a backslash — write paths with /`];
    if (isAbsolute(p) || /^[A-Za-z]:/.test(p) || p.startsWith("/")) return [`workflow.pause.clean: ${p} is not inside the repository (absolute path)`];
    if (parts.includes("..")) return [`workflow.pause.clean: ${p} is not inside the repository (.. goes up)`];
    return [];
  });
}

function folderBytes(abs) {
  let sum = 0;
  let hasGit = false;
  let unreadable = false;
  const walk = (d) => {
    let entries = [];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      unreadable = true;
      return;
    }
    for (const e of entries) {
      const f = join(d, e.name);
      if (PAUSE.keepNames.includes(e.name)) hasGit = true;
      try {
        if (e.isDirectory()) walk(f);
        else sum += lstatSync(f).size;
      } catch {
        /* gone while reading */
      }
    }
  };
  walk(abs);
  return { bytes: sum, hasGit, unreadable };
}

/**
 * Rule 4: what `workflow.pause.clean` reaches, as `{ remove: [{ path, bytes }], refused: [{ pattern, path }], unreadable: [path], problems }`. Reads only.
 * A path two globs reach is listed once, and a path inside a folder that is listed is not listed again (its size is counted once).
 * A link is never followed (a matching link is removed itself), a nested repository and the worktree folder are never entered,
 * and a path git tracks — or a folder with a tracked file in it — is refused, never deleted.
 */
export function planClean(root, config, patterns) {
  let remove = [];
  let refused = [];
  const unreadable = [];
  const problems = cleanProblems(patterns);
  if (problems.length) return { remove, refused, unreadable, problems };
  const tracked = new Set(git(root, ["ls-files", "-z"]).split("\0").filter(Boolean));
  const trackedDirs = new Set([...tracked].flatMap((f) => f.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))));
  const wtDir = config.workflow.worktreeDir.replace(/\\/g, "/").replace(/\/+$/, "");
  const skip = new Set([...PAUSE.keepNames, wtDir]);
  const seen = new Set();
  for (const pattern of patterns) {
    const glob = pattern.replace(/^(\.\/)+/, "");
    const re = globToRegExp(glob);
    const lead = glob.slice(0, glob.search(/[*?{]|$/));
    const deep = lead.includes("/") ? lead.slice(0, lead.lastIndexOf("/")) : "";
    const start = deep.includes("/") ? deep.slice(0, deep.lastIndexOf("/")) : ""; // the parent of the first folder the glob names, so that folder itself is looked at
    let abs = root;
    let rel = "";
    let reachable = true;
    for (const part of start ? start.split("/") : []) {
      rel = rel ? `${rel}/${part}` : part;
      abs = join(root, rel);
      let st = null;
      try {
        st = lstatSync(abs);
      } catch {
        reachable = false;
        break;
      }
      if (st.isSymbolicLink() || !st.isDirectory()) {
        if (st.isSymbolicLink() && re.test(rel)) addUnit(rel, abs, true);
        reachable = false;
        break;
      }
    }
    if (!reachable) continue;
    const walk = (relDir) => {
      let entries = [];
      try {
        entries = readdirSync(join(root, relDir), { withFileTypes: true });
      } catch {
        unreadable.push(relDir || ".");
        return;
      }
      for (const e of entries) {
        const path = relDir ? `${relDir}/${e.name}` : e.name;
        if (skip.has(path) || skip.has(e.name)) continue;
        const abs2 = join(root, path);
        if (e.isDirectory()) {
          if (existsSync(join(abs2, ".git"))) continue; // another repository
          const hit = re.test(path) || re.test(`${path}/`);
          const holdsWorktrees = wtDir === path || wtDir.startsWith(`${path}/`);
          const inside = hit ? folderBytes(abs2) : null; // a folder with a part git cannot read is looked at piece by piece, so that part is named
          if (hit && !holdsWorktrees && !trackedDirs.has(path) && !tracked.has(path) && !inside.hasGit && !inside.unreadable) addUnit(path, abs2, false);
          else walk(path);
        } else if (re.test(path)) {
          if (tracked.has(path)) refused.push({ pattern, path });
          else addUnit(path, abs2, e.isSymbolicLink());
        }
      }
    };
    function addUnit(path, abs2, link) {
      if (seen.has(path)) return;
      seen.add(path);
      let bytes = 0;
      try {
        bytes = link ? 0 : lstatSync(abs2).isDirectory() ? folderBytes(abs2).bytes : lstatSync(abs2).size;
      } catch {
        /* gone */
      }
      remove.push({ path: lstatSafeDir(abs2) ? `${path}/` : path, abs: abs2, bytes });
    }
    walk(start);
  }
  const dirs = remove.filter((u) => u.path.endsWith("/")).map((u) => u.path);
  remove = remove.filter((u) => !dirs.some((d) => d !== u.path && u.path.startsWith(d)));
  refused = refused.filter((f, i) => refused.findIndex((g) => g.path === f.path) === i);
  return { remove, refused, unreadable, problems };
}

const lstatSafeDir = (abs) => {
  try {
    const st = lstatSync(abs);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
};

/** The first step of the card without a commit whose subject has `<id> step <k>/<n>` (card-sizes rule 19), as the note's words. */
function nextStep(ctx, card, ev, rev) {
  const t = textFor(ctx.config.people.docLanguage).pause;
  const steps = card?.steps ?? [];
  if (!steps.length) return t.nextNoSteps;
  let subjects = [];
  try {
    const base = ev.started?.base;
    if (typeof base === "string" && resolveCommit(ctx.root, base) && resolveCommit(ctx.root, rev)) subjects = git(ctx.root, ["log", "--format=%s", `${base}..${rev}`, "--"]).split("\n");
  } catch {
    subjects = [];
  }
  const id = card.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (let k = 1; k <= steps.length; k++) if (!subjects.some((s) => new RegExp(`${id} step ${k}/${steps.length}(?!\\d)`).test(s))) return t.nextStep(k, steps.length, steps[k - 1]);
  return t.nextAllSteps(scriptCommand(ctx.config.stack.packageManager, "task:verify", card.id));
}

/** Rule 2: the note, as text. `rows` = one object per card in progress. */
function noteText(ctx, plan, rows, whenText, doctorLines) {
  const t = textFor(ctx.config.people.docLanguage).pause;
  const out = [t.title, "", t.paused(whenText, scriptCommand(ctx.config.stack.packageManager, "task:pause")), "", t.milestonesHeader, ""];
  const ms = activeMilestones(plan);
  if (!ms.length) out.push(t.noMilestone);
  for (const m of ms) out.push(t.milestone(m.id, m.title, doneCount(plan, m), m.cards.length));
  out.push("", t.cardsHeader, "");
  if (!rows.length) out.push(t.noCards);
  for (const r of rows) out.push(r.ev.lane ? t.laneCard(r.card.id, r.card.title, r.ev.lane, r.ev.branch ?? "-", r.ev.worktree ?? "-", r.stateText, r.verify, r.next) : t.mainCard(r.card.id, r.card.title, r.verify, r.next));
  out.push("", t.asksHeader, "");
  const asks = [];
  for (const m of ms) {
    const b = budgetAsk(plan, m.id);
    if (b) asks.push(t.held(b));
    const s = sliceAsk(plan, m.id);
    if (s) asks.push(t.held(s));
  }
  for (const id of plan.cards.keys()) {
    if (cardHeld(plan, id)) asks.push(t.held(heldText(ctx.config, id, plan.reviews.get(id) ?? [])));
    const open = plan.cards.get(id)?.openQuestions ?? 0; // a count (plan.mjs openQuestions)
    if (cardStatus(plan, id) === "todo" && open > 0) asks.push(t.question(id, open));
  }
  out.push(...(asks.length ? asks : [t.noAsks]));
  out.push("", t.machineHeader(scriptCommand(ctx.config.stack.packageManager, "task:doctor")), "", ...doctorLines.map((l) => `- ${l}`), "", t.resumeHeader, "", t.resumeText(scriptCommand(ctx.config.stack.packageManager, "task:resume")), "");
  return out.join("\n");
}

const OWNER_LINE = "the milestone status is not changed: if the project rests for long, the owner may set `status: paused` in the milestone file";

/**
 * Rules 1-5. Returns `{ lines, exit }` (exit 1: something was kept or refused, the rest went on); a refusal before anything changes throws a TaskError.
 * `opts.dryRun`: every action is listed, nothing is changed.
 */
export function pause(ctx, opts = {}) {
  const { root, config } = ctx;
  const dry = !!opts.dryRun;
  refuseInLane(ctx, "task:pause");
  if (!isMainFolder(root)) throw new TaskError("task:pause runs in the main folder only");
  refuseWhileMerging(ctx);
  const dirtyMain = uncommitted(root);
  if (dirtyMain.length) throw new TaskError(`the main folder has uncommitted files — commit or remove them first, nothing was changed: ${listed(dirtyMain)}`);
  const plan = loadPlan(root, config);
  requireValid(plan);
  const patterns = config.workflow.pause?.clean ?? [];
  const bad = cleanProblems(patterns);
  if (bad.length) throw new TaskError(`${bad.join(" · ")} — nothing was changed`);
  const links = [RESUME_FILE, STATE_FILE, MIRROR_FILE, ...activeCards(plan).map((c) => evidencePath(c.id))].map((f) => linkProblem(root, f)).find(Boolean);
  if (links) throw new TaskError(`${links} — nothing was changed`);
  let lock = null; // the main folder's branch is ours until the commit is done (a merge or a second pause waits)
  if (!dry) {
    try {
      lock = takeMergeLock(root, PAUSE_HOLDER);
    } catch (e) {
      throw e instanceof MergeLockHeld ? new TaskError(e.message) : e;
    }
  }
  try {
    const r = applyPause(ctx, plan, patterns, dry);
    const was = lock?.tookOver;
    if (was) r.lines.unshift(`stale merge lock of ${was.card} (started ${was.at}, process ${was.pid} is not running) — taken over`); // the same line a merge or a release prints
    return r;
  } finally {
    lock?.release();
  }
}

function applyPause(ctx, plan, patterns, dry) {
  const { root, config } = ctx;
  const t = textFor(config.people.docLanguage).pause;
  const lines = [];
  let exit = 0;
  const say = (l) => lines.push(l);

  const rows = [];
  for (const card of activeCards(plan)) {
    const ev = plan.evidence.get(card.id);
    const row = { card, ev, action: "none", stateText: "", verify: "", next: "" };
    rows.push(row);
    if (!ev?.lane) {
      row.verify = verifySummary(plan, ev);
      row.next = nextStep(ctx, card, ev, "HEAD");
      continue;
    }
    const worktree = ev.worktree ?? `${config.workflow.worktreeDir}/${card.id}`;
    row.worktree = worktree;
    row.verify = verifySummary(plan, ev.branch ? (branchEvidence(root, ev.branch, card.id) ?? ev) : ev);
    row.next = ev.branch && resolveCommit(root, `refs/heads/${ev.branch}`) ? nextStep(ctx, card, ev, `refs/heads/${ev.branch}`) : t.nextNoSteps;
    const problem = pauseLaneProblem(root, config, worktree);
    if (problem) {
      row.action = "keep";
      row.why = problem;
      continue;
    }
    const dir = join(root, worktree);
    if (!existsSync(dir)) {
      row.action = typeof ev.paused === "string" ? "already" : "gone";
      continue;
    }
    if (!listedWorktrees(root).some((path) => samePath(path, dir))) {
      row.action = "keep";
      row.why = `${worktree} is not a worktree of this repository`;
      continue;
    }
    const onBranch = currentBranch(dir);
    if (onBranch !== ev.branch) {
      row.action = "keep";
      row.why = `${worktree} is ${onBranch ? `on branch ${onBranch}` : "on a detached HEAD"}, not on its card branch ${ev.branch}`;
      continue;
    }
    let found = [];
    try {
      found = entriesOf(dir, true).filter((e) => !(e.ignored && restorable(ctx, e.path, dir)));
    } catch (e) {
      row.action = "keep";
      row.why = `git could not read ${worktree}: ${errText(e)}`;
      continue;
    }
    if (found.length) {
      row.action = "keep";
      const names = (ignored) => listed(found.filter((e) => e.ignored === ignored).map((e) => e.path));
      row.why = [found.some((e) => !e.ignored) && `uncommitted files in ${worktree}: ${names(false)}`, found.some((e) => e.ignored) && `git-ignored files in ${worktree} that resume does not put back: ${names(true)}`].filter(Boolean).join(" · ");
      continue;
    }
    row.action = "close";
  }

  const clean = planClean(root, config, patterns);
  for (const r of rows.filter((x) => x.ev?.lane)) {
    const where = r.worktree;
    if (r.action === "close") {
      if (dry) say(`would close ${where} (git worktree remove, no --force) — keeps branch ${r.ev.branch} and the evidence, which gets paused`);
    } else if (r.action === "gone") say(`${r.card.id}: worktree ${where} already gone — ${dry ? "would be recorded" : "recorded"} as paused`);
    else if (r.action === "already") say(`${r.card.id}: worktree ${where} already closed by an earlier pause — listed as closed`);
    else say(`${r.card.id}: ✗ ${r.why} — worktree kept${dry ? " (would be kept)" : ""}`);
    if (r.action === "keep") exit = 1;
  }
  const outside = rows.filter((x) => !x.ev?.lane);
  for (const r of outside) say(`${r.card.id}: main folder card — nothing to close, listed in the note`);

  if (dry && rows.some((x) => ["gone", "already"].includes(x.action))) say("would run git worktree prune (a worktree folder deleted by hand is dropped from git's list)");
  if (!dry) {
    if (rows.some((x) => ["gone", "already"].includes(x.action))) {
      try {
        gitWrite(root, ["worktree", "prune"]);
      } catch (e) {
        say(`✗ git worktree prune: ${errText(e)}`);
        exit = 1;
      }
    }
    for (const r of rows.filter((x) => x.action === "close")) {
      try {
        gitWrite(root, ["worktree", "remove", join(root, r.worktree)]);
        r.removed = true;
        say(`closed ${r.worktree} — branch ${r.ev.branch} and the evidence kept`);
      } catch (e) {
        r.action = "keep";
        r.why = errText(e);
        say(`${r.card.id}: ✗ ${r.why} — worktree kept`);
        exit = 1;
      }
    }
  }
  const noteRows = rows.map((r) => ({ ...r, stateText: r.ev?.lane ? stateWords(ctx, t, r) : "" }));

  for (const p of clean.problems) say(`✗ ${p}`);
  for (const p of clean.unreadable) {
    say(`✗ ${p} is not readable — skipped`);
    exit = 1;
  }
  let freed = 0;
  for (const u of clean.remove) {
    if (!dry) {
      try {
        rmSync(u.abs, { recursive: true, force: true });
      } catch (e) {
        say(`✗ ${u.path}: ${errText(e)} — not removed`);
        exit = 1;
        continue;
      }
    }
    freed += u.bytes;
    say(`${dry ? "would remove" : "removed"} ${u.path} — ${size(u.bytes)}`);
  }
  for (const f of clean.refused) {
    say(`✗ ${f.path} matches "${f.pattern}" but git tracks it — not deleted`);
    exit = 1;
  }
  if (patterns.length) say(`${dry ? "would free" : "freed"} ${size(freed)} from workflow.pause.clean`);

  if (dry) {
    say(`would write ${RESUME_FILE} and commit it with the evidence of ${noteRows.filter((r) => ["close", "gone"].includes(r.action)).map((r) => r.card.id).join(", ") || "no card"} (${PAUSE.subject})`);
    say(OWNER_LINE);
    return { lines, exit };
  }

  // the note, the evidence and the generated files go into one commit
  const when = nowOf(ctx);
  const probe = ctx.probe ?? doctorProbe(root, config);
  let doctorLines = [];
  try {
    doctorLines = doctorReport(root, probe, config).lines;
  } catch (e) {
    doctorLines = [`could not read the machine: ${errText(e)}`];
  }
  const marked = noteRows.filter((r) => ["close", "gone"].includes(r.action));
  const files = [RESUME_FILE, ...marked.map((r) => evidencePath(r.card.id)), STATE_FILE, MIRROR_FILE];
  const saved = files.map((f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : null));
  try {
    safeWrite(root, RESUME_FILE, noteText(ctx, plan, noteRows, formatTime(when, config.people.timeZone), doctorLines));
    for (const r of marked) {
      const raw = plan.evidenceRaw?.get(r.card.id) ?? r.ev;
      safeWrite(root, evidencePath(r.card.id), `${JSON.stringify({ ...raw, paused: when }, null, 2)}\n`);
    }
    writeGenerated(root, loadPlan(root, config));
    gitWrite(root, ["add", "--", ...files.filter((f) => existsSync(join(root, f)) || showFile(root, "HEAD", f) !== null)]);
    if (git(root, ["status", "--porcelain", "--", ...files]).trim()) gitWrite(root, ["commit", "--only", "-m", PAUSE.subject, "--", ...files]);
  } catch (e) {
    const notRestored = [];
    files.forEach((f, i) => {
      try {
        if (saved[i] === null) {
          const bad = linkProblem(root, f);
          if (bad) notRestored.push(`${f}: ${bad}`);
          else rmSync(join(root, f), { force: true });
        } else safeWrite(root, f, saved[i]);
      } catch (w) {
        notRestored.push(`${f}: ${errText(w)}`);
      }
    });
    try {
      gitWrite(root, ["reset", "-q", "--", ...files]);
    } catch {
      /* never indexed */
    }
    // the evidence is back to "not paused", so the lanes closed above are opened again from their branches: one state, not half of each
    const reopened = [];
    for (const r of noteRows.filter((x) => x.removed)) {
      try {
        gitWrite(root, ["worktree", "add", join(root, r.worktree), r.ev.branch]);
        reopened.push(r.card.id);
      } catch (w) {
        notRestored.push(`${r.card.id}: ${errText(w)} (reopen it with git worktree add ${r.worktree} ${r.ev.branch})`);
      }
    }
    const cmdStart = (id) => scriptCommand(config.stack.packageManager, "task:start", `${id} --worktree --resume`);
    throw new TaskError(`writing the note failed (${errText(e)}) — files restored${reopened.length ? `; worktrees reopened from their branches: ${reopened.join(", ")} (lane label and install: ${reopened.map(cmdStart).join(" · ")})` : ""}${notRestored.length ? `; not restored: ${notRestored.join(" · ")}` : ""}`);
  }
  say(`wrote ${RESUME_FILE} and committed it with the evidence (${PAUSE.subject})`);
  say(OWNER_LINE);
  return { lines, exit };
}

function stateWords(ctx, t, r) {
  if (r.action === "close") return t.stateClosed(scriptCommand(ctx.config.stack.packageManager, "task:resume"));
  if (r.action === "already") return t.stateAlreadyClosed;
  if (r.action === "gone") return t.stateGone;
  return t.stateKept(r.why ?? "");
}

/**
 * Rule 6. Prints the note, then reopens each paused lane through `task:start <id> --worktree --resume` (the worktree comes back from the card branch;
 * nothing in it is overwritten). A card that cannot be reopened is listed with the reason and left as it is (exit 1).
 */
export function resume(ctx) {
  const { root, config } = ctx;
  refuseInLane(ctx, "task:resume");
  if (!isMainFolder(root)) throw new TaskError("task:resume runs in the main folder only");
  refuseWhileMerging(ctx);
  const plan = loadPlan(root, config);
  requireValid(plan);
  const lines = [];
  const note = join(root, RESUME_FILE);
  try {
    const st = lstatSync(note);
    if (st.isSymbolicLink() || !st.isFile()) lines.push(`${RESUME_FILE} is a link or not a file — not read`);
    else lines.push(...readFileSync(note, "utf8").replace(/\r\n/g, "\n").trimEnd().split("\n"), "");
  } catch {
    lines.push(`no resume note at ${RESUME_FILE}`, "");
  }
  const paused = [...plan.evidence.values()].filter((e) => typeof e.paused === "string" && e.status !== "done").sort((a, b) => a.id.localeCompare(b.id));
  if (!paused.length) {
    lines.push("no paused card — nothing to reopen");
    return { lines, exit: 0 };
  }
  let exit = 0;
  for (const ev of paused) {
    try {
      const problem = pauseLaneProblem(root, config, ev.worktree);
      if (problem) throw new TaskError(`${problem} — nothing reopened`);
      startCard(ctx, ev.id, { worktree: true, resume: true });
      lines.push(`reopened ${ev.id}: ${ev.worktree} on branch ${ev.branch} · paused cleared`);
    } catch (e) {
      lines.push(`✗ ${ev.id} not reopened: ${errText(e)}`);
      exit = 1;
    }
  }
  return { lines, exit };
}
