#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { GROUPS, LANGS, groupText, languageFor, notAskedText } from "../lib/choices.mjs";
import { CONFIG_FILE, ConfigError, findRoot, laneEnvProblem, legacySizeLine, loadConfig, resolveConfig, scriptCommand, validateConfig } from "../lib/config.mjs";
import { culpritLines, findCulprit } from "../lib/culprit.mjs";
import { companionsJson, detectCompanions, formatCompanions } from "../lib/companions.mjs";
import { MockRequestError, checkMocks, findPlaywright, parseReviewFile, renderReviewPage, shellQuote, shootMocks, shotTargetProblems, visible } from "../lib/design.mjs";
import { detectProject } from "../lib/detect.mjs";
import { docsInputFor, runDocsCheck } from "../lib/docs.mjs";
import { IDEAS_FILE, IDEAS_MARKER, IDEA_FIELDS, IdeaError, PROMOTED_HEADINGS, addIdea, countByStatus as ideaCounts, ideaLine, promoteIdea, rejectIdea } from "../lib/ideas.mjs";
import { AuditLogError, LOG_FIELDS, LOG_FILES, LOG_KINDS, LOG_LIMITS, LOG_MARKERS, appendDecision, appendLive, cardsWithoutLiveRow, logLine } from "../lib/auditlog.mjs";
import { ORDERS_FILE, ORDERS_MARKER, OrderError, activeOrders, appendOrder, orderLine, revokeOrder } from "../lib/orders.mjs";
import { BACKLOG_FILE, BACKLOG_MARKER, BacklogError, appendRow, closeRow, countByStatus as backlogCounts, rowLine, rowsForCard } from "../lib/backlog.mjs";
import { CLOSE_STATUSES, FRICTION_FILE, FRICTION_MARKER, FrictionError, appendClose, appendEntry, countByStatus, entryLine, renderDrafts } from "../lib/friction.mjs";
import { listRepoFiles } from "../lib/git.mjs";
import { lintIo, lintLine, lintPlan } from "../lib/lint.mjs";
import { preEdit } from "../lib/editguard.mjs";
import { lockedWhy, preBash } from "../lib/mergelock.mjs";
import { NEW_CARD_LIMITS, NewCardError, newCard } from "../lib/newcard.mjs";
import { blockingGaps, buildMatrix, completeGaps, countsHere, renderMatrix, summarize } from "../lib/matrix.mjs";
import { EXIT_REFUSED, lockPathFor, measureStatus, runMeasured } from "../lib/measure.mjs";
import { doctorProbe, doctorReport, machineRoom } from "../lib/capacity.mjs";
import { LANE_NAME, heldLane, ownerWaiting, pickParallel, sideIds, startableCards } from "../lib/parallel.mjs";
import { diskIo, BRIEF_DIR, CARD_ID, MILESTONE_ID, activeCards, activeMilestones, alwaysAllowed, cardStatus, formatTime, isSideCard, loadPlan, titleOf } from "../lib/plan.mjs";
import { packShowLines, readPack, safe } from "../lib/packs.mjs";
import { pause, resume } from "../lib/pause.mjs";
import { privacyExit, privacyLines, scanPrivacy, trackedFiles } from "../lib/privacy.mjs";
import { prerunCard } from "../lib/prerun.mjs";
import { TIME_GATE, watchMilestone } from "../lib/timegates.mjs";
import { commandRunner, prepareRelease, runRelease, tagRelease } from "../lib/release.mjs";
import { productSummary } from "../lib/product.mjs";
import { renderReport, reportPath } from "../lib/report.mjs";
import { RetroError, writeRetro } from "../lib/retro.mjs";
import { writeReviewDiff } from "../lib/reviewdiff.mjs";
import { APPROVAL_KINDS, ApprovalError, approvalLines, approvalsPath, checkApprovals, readApprovals, recordApproval } from "../lib/approvals.mjs";
import { REVIEW_AXES, kindList, listRounds, recordReview, reviewsPath } from "../lib/reviews.mjs";
import { htmlPath, renderEvidencePage } from "../lib/viewer.mjs";
import { taskRunner } from "../lib/run.mjs";
import { textFor } from "../lib/text.mjs";
import { scanSecrets } from "../lib/secrets.mjs";
import {
  MergeStop,
  StartIncomplete,
  TaskError,
  abandonCard,
  armInterrupt,
  checkStop,
  effortLines,
  sizeStopLine,
  evidencePath,
  fixRoundReport,
  laneEnvLines,
  laneFolder,
  mergeCard,
  refuseInLane,
  runProbe,
  sessionStartText,
  startCard,
  stateCheck,
  syncPlan,
  verifyCard,
  verifyMilestone,
  writeGenerated,
} from "../lib/task.mjs";

/**
 * SAF engine CLI (vendored in the project at tools/saf/, no dependencies, Node ≥ 20).
 * Usually called through package scripts (task:start …) — see docs/plan/README.md.
 *
 *   task start <id> [--base <commit>] [--restart] [--worktree [--resume]]
 *   task verify <id|M>  [--verbose]        card: the only way to "done" · milestone: exit gates (card exit 0 passed · 1 not passed · 75 the machine failed, nothing measured · 130/143/129 interrupted)
 *   task verify <id> --quick               a quick round: the full suite becomes a targeted run, never a pass (same exit codes, 0 = the round's commands passed)
 *   task abandon <id> · task merge <id>    (merge exit 3 refused · 4 conflict · 5 merge checks failed)
 *   task new <M> --title "<text>" [--size M|L] [--role <role>] [--added <reason>]   write the next card file of a milestone (the id is taken by an exclusive create — two sessions never get the same id) · prints the line to add to cards: · main folder only
 *   task state [--check] · task next [--parallel] [--json] · task probe [--bin <claude>] · task env · task report <M> [--html]
 *     (task next lists the active milestone's cards first, then side cards of planned milestones — --json has a `side` list)
 *   task retro <M>   write docs/plan/retros/<M>.md: friction · held cards · failed review kinds · backlog · budget · flow between two marker lines, and the owner's Start · Stop · Continue lines below them (a re-run keeps everything outside the markers · exit 0 written · 1 refused: lane, unknown milestone or broken markers)
 *   task backlog [add --card <id> --file <path> [--lintable] <note…> | close <B-id> folded <card id> | dropped <reason…>]
 *     (the review backlog docs/plan/review-backlog.md: no sub-command lists the open rows · add/close are refused in a lane)
 *   task order [add --allow|--forbid --action <text> --except <text|none> --said <words> | revoke <O-id> --said <words>]
 *     (the standing orders docs/plan/orders.md: no sub-command lists the active orders · add/revoke are refused in a lane)
 *   task idea [add --title <text> --problem <text> --who <text> --signal <text> [--source <text>] | reject <I-id> --why <text> | promote <I-id> <M> --said <owner words>]
 *     (the idea bank docs/plan/ideas.md: no sub-command lists open ideas, rejected ones with reasons and the counts · add/reject/promote are refused in a lane · promote also adds one line to the brief of the milestone)
 *   task log [live <card> --order <O-id>[,…] --dry-run <text> --result <text> --rollback <text> | decision <card> --what <text> --why <text> [--undo <text>] | --check [<M>]]
 *     (the live-action log docs/plan/live-log.md and the AI decision log docs/plan/decision-log.md: no sub-command lists the last rows of each · live/decision are refused in a lane · --check is read only and exits 1 naming each passed live card without a live row)
 *   task privacy [--json]   read only: scan the tracked files for personal data (workflow.privacy.skip · .allow) and print file:line, the kind and a masked value (exit 0 no finding · 1 findings, a file not read, or git cannot list the files · 2 usage or a bad workflow.privacy)
 *   task pause [--dry-run]   stop the work cleanly: write docs/plan/notes/resume.md, close the lane worktrees (branches and evidence stay), delete the build outputs named in workflow.pause.clean (exit 0 done · 1 something was kept or refused, the rest went on · 2 usage)
 *   task resume   print the resume note and reopen each paused lane with task start <id> --worktree --resume (exit 0 · 1 a card could not be reopened · 2 usage)
 *     (main folder only · refused while a merge holds the lock · pause refuses while the main folder has uncommitted files · never sets a milestone's status)
 *   task friction [add --kind <kind> --area <area> --evidence <text> [--card <id>] <summary…> | close <F-id> carded|fixed|dropped <card id or reason…> | draft]
 *     (the friction log docs/plan/friction.md: no sub-command lists open and carded entries · add/close are refused in a lane · draft prints card drafts and writes nothing)
 *   task review <id> [pass|fail] [--kind <k>[,<k>…]] [--note <text>] [--area <area>] [--axis <spec|ux>] [--page <file>]   record one review round (no result lists the rounds · --page: the review file of task:page, its verdict must equal the result)
 *     (docs/plan/evidence/reviews/<id>.json · fail reopens the card for verify · main folder only · exit 0 recorded · 1 refused · 2 usage)
 *   task approve <target> --said <owner words> (--files <p>[,<p>…] [--pick <t>] | --slice <gate> | --budget <continue|cut|split> | --stop <more|accept|defer|cut> | --outcome <moved|not-moved|unclear>)   record one owner approval
 *   task approve <target> lists its records · task approve --check compares every approved file (exit 1 changed or missing)
 *     (docs/plan/evidence/approvals/<target>.json · main folder only · exit 0 · 1 refused · 2 usage)
 *   task watch <M>   the gates that need time after a release (docs/specs/time-gates.md): run each time gate's commands once, check the scheduled run with gh, run the after-release items of the cards, append the day to docs/plan/evidence/<M>.watch.json
 *     (main folder only · never starts a workflow · exit 0 ran and nothing failed · 1 refused, a day failed or a check could not be made · 2 usage)
 *   task culprit <M> [--cmd "<command>"]   which card broke the full suite (exit 0 found · 2 fails before the first card · 3 passes at HEAD)
 *   task lint [<id>…]   static checks of cards before they start (no id: cards without evidence of the active and planned milestones and card files no milestone lists yet) (exit 0 no error · 1 an error · 2 usage or refused)
 *     (reads the card, the files it names and the plan; runs no command and writes nothing · task start runs it first and refuses a card with an error)
 *   task prerun <id>   which "Done when" commands of a card that has not started already pass (exit 0 none unmarked · 1 some do · 2 usage or refused)
 *     (runs those commands like task:verify does — same runner, folder and time limit, guards are not run — and writes no evidence, STATE.md or mirror (the commands themselves may write, as at task:verify) · main folder or lane)
 *   task page <file>   write a review file (docs/design/reviews/<card>.md) as one page <name>.html next to the .md: verdict · axes · images · findings (exit 0 written · 1 refused · 2 usage)
 *     (a refused file prints one line per problem and writes nothing · no script, no network · same file = same bytes)
 *   task mocks <card> [--shots]   check the mock options of a card (docs/design/mocks/<card>/): 2–3 option folders with an index.html, one brief.md; prints the owner's pick command (exit 0 valid · 1 a problem or the browser failed · 2 usage)
 *     (--shots: with the project's own Playwright, one full-page PNG per option and width, every request that is not a file of the project aborted; without it "HTML only" · reads, and writes only those PNG files)
 *   task diff <id>   write the reviewer's diff of a started card to .saf/memory/review/<id>.diff (exit 0 written · 1 git failed · 2 usage or refused)
 *     (exactly the files task:verify counts as the card's · a lane card is read and written in its worktree · prints the absolute path)
 *   task sync-plan <id>   copy the card, its specs and milestone file from the main folder into its lane and commit them alone (exit 0 done or already equal · 1 refused · 2 usage)
 *     (main folder only · refused when the lane has uncommitted changes in them · never touches workflow.laneEnv.to)
 *   task release <M>   the release dry run: every release guard and the plan, nothing is changed (exit 0 every guard holds · 1 one fails · 2 usage)
 *   task release <M> --prepare | --tag   commit + push the version bump, or tag + push the tag when CI is green on that commit (exit 0 pushed · 1 a guard refused, a step failed and was undone, or a push did not go through · 2 usage: a bad milestone id, both flags together, or a lane worktree)
 *   internal allowed --json   print the always-allowed globs of this folder as a JSON array (read only · task:merge asks the incoming engine · no npm script)
 *   hook session-start · hook check-stop · hook pre-bash · hook pre-edit    (Claude Code hooks · pre-bash: exit 2 for a git sub-command that would write the main folder while task:merge runs, or for a command a rule of tools/saf-local/bash-rules.json refuses)
 *   docs-check · spec-matrix [--check] [--complete=a,b] · check-secrets
 *   measure <name> -- <command…> · measure --status
 *   doctor [--json]   read only: CPU load · memory · disk · measure lock · lane room · stale worktrees · leaked temp folders · Docker advice (exit 0 within limits · 1 free disk below the floor or no lane room with "auto" · 2 usage) — prints remove commands, never runs one
 *   setup --answers <file.json> [--adopt|--no-adopt] [--dry-run] [--diff] [--keep <path>[,<path>…]] [--repoint-scripts] · detect · companions [--json] · config --check · version
 *   choices --group <1-8|flow> [--lang en|th]   what each option of an interview group means (exit 2 usage)
 *   choices --not-asked [--lang en|th]          settings the setup interview does not ask, and where to change them (exit 2 usage)
 *   pack add <name> [--yes] [--update]   a pack SAF ships: shows it, and only with --yes copies it to packs/<name>/ and adds its skills.external entry (--update: show the difference, with --yes replace the folder and the hash)
 *   pack list          the packs SAF ships with their description and whether this project has an entry for each
 *   pack show <path>   read-only: everything the skill pack in that folder would install, the tools its skills ask for, the files it refuses and the content hash (exit 0 valid · 1 invalid, problems listed · 2 usage)
 *     (reads files, runs and fetches nothing from the pack, writes nothing)
 *
 * A lone `--` (npm passes arguments after it) is ignored everywhere except `measure`, where it separates the command.
 */

const rawArgv = process.argv.slice(2);
const argv = rawArgv.filter((a) => a !== "--");
const out = (s) => process.stdout.write(`${s}\n`);
const err = (s) => process.stderr.write(`${s}\n`);

/** `choices` arguments: only `--group <g>`, `--not-asked`, `--lang <l>`, each at most once; `ok` is false for anything else. */
function parseChoicesArgs(args) {
  const found = { ok: true, notAsked: false };
  for (let i = 0; i < args.length; i++) {
    const key = { "--group": "group", "--lang": "lang" }[args[i]];
    if (key && found[key] === undefined && i + 1 < args.length) found[key] = args[++i];
    else if (args[i] === "--not-asked" && !found.notAsked) found.notAsked = true;
    else found.ok = false;
  }
  return found;
}

function ctxFor(root, config, verbose = false) {
  return {
    root,
    config,
    run: taskRunner(root, { onOutput: verbose ? (s) => process.stderr.write(s) : undefined, timeoutMs: config.workflow.commandTimeoutMs }),
    // workflow.laneInstall comes from the project's own saf.config.json (same trust as package.json scripts)
    runSync: (command, cwd) => spawnSync(command, { cwd, shell: true, stdio: ["ignore", "inherit", "inherit"] }).status ?? 1,
    log: err,
  };
}

function cardReport(ev, inLane) {
  const v = ev.verified;
  if (!v) return [];
  const lines = [
    v.pass
      ? `✓ ${ev.id} passed — ${v.commands.length} command(s) · ${v.files.changed.length} file(s) changed (all inside touch)${v.scenarios.required.length ? ` · scenarios ${v.scenarios.required.join(", ")} have tests` : ""}`
      : `✗ ${ev.id} did not pass (attempt ${ev.attempts}) — not recorded as done`,
  ];
  const failed = v.commands.filter((c) => c.exit !== 0);
  if (failed.length) lines.push(`  failed commands: ${failed.map((c) => `${c.cmd} (exit ${c.exit})`).join(" · ")}`);
  if (v.files.outside.length) lines.push(`  files outside touch: ${v.files.outside.join(" · ")}`);
  if (v.files.forbidden.length) lines.push(`  files in dont_touch: ${v.files.forbidden.join(" · ")}`);
  if (v.size?.stopped?.length) lines.push(sizeStopLine(ev.id, v.size, v.commands.length > 0));
  if (v.scenarios.missing.length) lines.push(`  scenarios without a test that has the id in its name: ${v.scenarios.missing.join(", ")}`);
  lines.push(`  evidence: ${evidencePath(ev.id)} · ${inLane ? "written on the lane branch only (STATE.md + .saf/plan.md are rebuilt in the main folder)" : "STATE.md + .saf/plan.md updated"}`);
  return lines;
}

const readStdin = () => {
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
};

async function task(sub, rest) {
  const root = findRoot();
  const config = loadConfig(root);
  const flag = (n) => rest.includes(n);
  const option = (n) => {
    const i = rest.indexOf(n);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const positional = () => rest.find((a, i) => !a.startsWith("--") && !["--base", "--bin", "--cmd"].includes(rest[i - 1] ?? ""));
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const requireId = () => {
    const id = positional();
    if (!id) throw new TaskError(`give an id, e.g. ${c(`task:${sub}`, ["report", "culprit", "retro"].includes(sub) ? "M1" : "T-M1-01")}`);
    return id;
  };
  const ctx = ctxFor(root, config, flag("--verbose"));
  switch (sub) {
    case "start": {
      const id = requireId();
      const ev = startCard(ctx, id, { base: option("--base"), restart: flag("--restart"), worktree: flag("--worktree"), resume: flag("--resume") });
      const card = loadPlan(root, config).cards.get(id);
      out(`▶ started ${id} ${card?.title ?? ""}`);
      if (ev.lane) out(`  lane ${ev.lane} · branch ${ev.branch} · worktree ${ev.worktree} (evidence committed in the main folder)`);
      const dirty = Object.keys(ev.started.dirty).length;
      for (const l of effortLines(config, card ?? {}, ev)) out(l);
      out(`  files are compared with commit ${ev.started.base.slice(0, 7)}${dirty ? ` · ${dirty} file(s) already changed before do not count (unless edited again)` : ""}`);
      out(`  may touch: ${card?.touch.join(" · ")}`);
      out(`  criteria: ${card?.criteria.join(" · ")}`);
      const folds = card ? rowsForCard(card, loadPlan(root, config).backlog.rows) : [];
      if (folds.length) {
        const bt = textFor(config.people.docLanguage).backlog;
        out(bt.startRows(folds.map((r) => `${r.id} ${r.file}: ${r.note}`).join(" · ")));
        out(bt.startClose(c("task:backlog", `close <B-id> folded ${id}`)));
      }
      out(`  when done run: ${c("task:verify", id)}`);
      return 0;
    }
    case "verify": {
      const id = requireId();
      if (!CARD_ID.test(id) && /^M\d+$/.test(id)) {
        if (flag("--quick")) throw new TaskError(`--quick is for one card — ${c("task:verify", id)} runs the exit gates in full`);
        const r = await verifyMilestone(ctx, id);
        out(r.pass ? `✓ exit gates of ${id}: every machine-checked gate passed · all cards done` : `✗ exit gates of ${id} not passed`);
        for (const g of r.evidence.verified.gates) out(`  ${g.pass === null ? "·" : g.pass ? "✓" : "✗"} ${g.id}${g.pass === null ? (g.pending ? ` pending: ${g.pending}` : " manual check") : ""}`);
        if (r.openCards.length) out(`  cards not done: ${r.openCards.join(", ")}`);
        out(`  evidence: ${evidencePath(id)}`);
        return r.pass ? 0 : 1;
      }
      const stopArming = armInterrupt(ctx, id); // rule 5 of fix-rounds: an interrupt stops the commands, runs workflow.cleanup, exits with the signal's code
      let ev;
      try {
        ev = await verifyCard(ctx, id, { quick: flag("--quick") });
      } finally {
        stopArming();
      }
      const round = fixRoundReport(ctx, ev);
      if (round) {
        for (const l of round.lines) out(l);
        return round.code;
      }
      for (const l of cardReport(ev, laneFolder(root, loadPlan(root, config)) !== null)) out(l);
      return ev.status === "done" ? 0 : 1;
    }
    case "abandon": {
      const id = requireId();
      const l = abandonCard(ctx, id);
      out(`${id} is "not started" again${l ? ` (abandon of lane ${l.lane} committed in the main folder)` : ""}`);
      if (l) out(`  not deleted — decide yourself: worktree ${l.worktree}${l.worktreeExists ? "" : " (gone)"} · branch ${l.branch}${l.unmerged === null ? " (gone)" : ` · ${l.unmerged} unmerged commit(s)`}`);
      return 0;
    }
    case "merge": {
      const id = requireId();
      const r = await mergeCard(ctx, id);
      out(`✓ merged ${id} — commit ${r.commit.slice(0, 7)} (not pushed)`);
      out(`  merge checks passed: ${r.checks.join(" · ") || "(none configured)"} · STATE.md + .saf/plan.md rebuilt in the same commit`);
      for (const w of r.warnings) err(`  ⚠ ${w}`);
      if (r.next) out(`  can start next (task:next --parallel): code lane ${r.next.parallel.code.join(", ") || "none"} · main-folder lane ${r.next.parallel.main.join(", ") || "none"}`);
      return 0;
    }
    case "new": {
      const usage = `usage: ${c("task:new", `<M> --title "<text>" [--size ${NEW_CARD_LIMITS.sizes.join("|")}] [--role <role>] [--added <reason>]`)}`;
      const fields = {};
      const words = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        const key = { "--title": "title", "--size": "size", "--role": "role", "--added": "added" }[a];
        if (key && fields[key] === undefined && rest[i + 1] !== undefined && !rest[i + 1].startsWith("--")) fields[key] = rest[++i];
        else if (a.startsWith("--")) {
          err(`✗ ${key ? (fields[key] === undefined ? `${a} needs a value` : `${a} is given twice`) : `unknown option ${a} (write --option value, not --option=value)`} — ${usage}`);
          return 2;
        } else words.push(a);
      }
      if (words.length !== 1 || !MILESTONE_ID.test(words[0])) {
        err(`✗ ${words.length ? `"${words[0]}" is not a milestone id` : "give a milestone id"} — ${usage}`);
        return 2;
      }
      refuseInLane(ctx, "task:new");
      let made;
      try {
        made = newCard(root, config, words[0], fields);
      } catch (e) {
        if (e instanceof NewCardError) throw new TaskError(`${e.message} — nothing written · ${usage}`);
        throw e;
      }
      out(`✓ wrote ${made.file}`);
      out(`  add this line under cards: in ${made.milestoneFile}: ${made.line}   (task:new never edits the milestone file — until then ${c("task:start", "<id>")} and ${c("task:lint", "<id>")} refuse the card)`);
      return 0;
    }
    case "state": {
      if (flag("--check")) {
        const r = stateCheck(ctx);
        for (const i of r.issues) err(`✗ ${i}`);
        for (const f of r.stale) err(`✗ ${f} does not match plan + evidence — run ${c("task:state")} and commit`);
        if (r.issues.length || r.stale.length) return 1;
        out(laneFolder(root, loadPlan(root, config)) ? "✓ plan is valid (lane worktree — state files are not compared here)" : "✓ plan is valid · STATE.md and .saf/plan.md match plan + evidence");
        return 0;
      }
      const plan = loadPlan(root, config);
      const lane = laneFolder(root, plan);
      if (lane) {
        out(`nothing written — this folder is the worktree of lane ${lane.lane}, card ${lane.card} · state files are built in the main folder`);
        return 0;
      }
      for (const i of plan.issues) err(`✗ ${i}`);
      const changed = writeGenerated(root, plan);
      out(changed.length ? `rewritten: ${changed.join(" · ")}` : "STATE.md and .saf/plan.md are up to date");
      return plan.issues.length ? 1 : 0;
    }
    case "next": {
      const plan = loadPlan(root, config);
      const actives = activeMilestones(plan);
      if (!actives.length) {
        err("✗ no milestone is status: active — no card to pick");
        return 1;
      }
      if (plan.issues.length) throw new TaskError(["the plan has problems — no proposal until fixed:", ...plan.issues.map((i) => `  ✗ ${i}`)].join("\n"));
      const several = actives.length > 1;
      // side cards carry a tag; a plan without side_cards prints exactly what it did before
      const label = (id) => `${id} ${titleOf(plan, id)}${isSideCard(plan, id) ? ` [side lane ${plan.cards.get(id)?.milestone ?? ""}]` : ""}`;
      if (!flag("--parallel")) {
        const startable = startableCards(plan);
        const active = activeCards(plan).map((x) => x.id);
        const waiting = ownerWaiting(plan);
        const side = sideIds(plan, [...startable, ...active]);
        if (!several) {
          const [m] = actives;
          if (flag("--json")) out(JSON.stringify({ milestone: m.id, startable, active, ...(waiting.length ? { waiting } : {}), side }, null, 2));
          else {
            out(`${m.id} — ${startable.length} card(s) can start:`);
            for (const id of startable) out(`  ${label(id)}`);
            for (const w of waiting) out(`  · ${w.id} — ${w.reason}`);
            out(`in progress: ${active.length ? active.map(label).join(" · ") : "none"}`);
          }
          return 0;
        }
        // several active milestones: one section per milestone (its own cards), the side cards after them
        const own = actives.map((m) => ({ m, startable: startable.filter((id) => m.cards.includes(id) && !isSideCard(plan, id)), waiting: waiting.filter((w) => m.cards.includes(w.id) && !isSideCard(plan, w.id)) }));
        const sideStartable = startable.filter((id) => isSideCard(plan, id));
        const sideWaiting = waiting.filter((w) => isSideCard(plan, w.id));
        if (flag("--json")) {
          out(JSON.stringify({ milestones: own.map((x) => ({ milestone: x.m.id, startable: x.startable, ...(x.waiting.length ? { waiting: x.waiting } : {}) })), active, ...(sideWaiting.length ? { waiting: sideWaiting } : {}), side }, null, 2));
          return 0;
        }
        for (const x of own) {
          out(`${x.m.id} — ${x.startable.length} card(s) can start:`);
          for (const id of x.startable) out(`  ${label(id)}`);
          for (const w of x.waiting) out(`  · ${w.id} — ${w.reason}`);
        }
        if (sideStartable.length || sideWaiting.length) {
          out(`side lanes — ${sideStartable.length} card(s) can start:`);
          for (const id of sideStartable) out(`  ${label(id)}`);
          for (const w of sideWaiting) out(`  · ${w.id} — ${w.reason}`);
        }
        out(`in progress: ${active.length ? active.map(label).join(" · ") : "none"}`);
        return 0;
      }
      const r = pickParallel(plan, undefined, machineRoom(plan, root));
      const names = actives.map((x) => x.id);
      if (flag("--json")) {
        out(JSON.stringify(several ? { milestones: names, ...r } : { milestone: names[0], ...r }, null, 2));
        return 0;
      }
      out(`${names.join(", ")} — set that can start together (read only · starts nothing)`);
      // the lane a card in progress really holds (its evidence lane), not its role's lane
      out(`in progress: ${r.active.length ? r.active.map((id) => `${label(id)} [${plan.cards.get(id)?.watch ? "watch · no lane" : LANE_NAME[heldLane(plan, plan.cards.get(id))]}]`).join(" · ") : "none"}`);
      for (const lane of ["code", "main"]) {
        out(`${LANE_NAME[lane]}:${r.parallel[lane].length ? "" : " none"}`);
        for (const id of r.parallel[lane]) out(`  ✓ ${label(id)}`);
      }
      out(`free lanes: code ${r.free.code} · main ${r.free.main}`);
      if (r.watch.length) {
        out("watch:");
        for (const id of r.watch) out(`  ${r.active.includes(id) ? "·" : "✓"} ${label(id)}${r.active.includes(id) ? " (in progress)" : ""}`);
      }
      if (r.blocked) out(`blocked: ${r.blocked}`);
      for (const s of r.skipped.filter((x) => !r.capHeld.includes(x.id))) out(`  · ${s.id} — ${s.reason}`);
      if (r.capHeld.length) {
        out("held by a cap:");
        for (const s of r.skipped.filter((x) => r.capHeld.includes(x.id))) out(`  · ${s.id} — ${s.reason}`);
      }
      return 0;
    }
    case "probe": {
      const r = await runProbe(ctx, { bin: option("--bin") });
      const short = (s) => s.split("\n").slice(0, 3).join(" ⏎ ").slice(0, 300);
      out(`${r.pass ? "✓" : "✗"} probe: fresh session without tools — expected ${r.expected} · ${(r.ms / 1000).toFixed(1)}s`);
      out(`  ${r.main.knows ? "✓" : "✗"} with hooks: ${r.main.knows ? "correct" : `wrong (exit ${r.main.exit})`} — ${short(r.main.out)}`);
      out(`  ${r.control.blind ? "✓" : "✗"} all hooks off: ${r.control.blind ? "cannot answer (as expected) → the answer above came from the SessionStart hook" : r.control.exit ? `did not run (exit ${r.control.exit})` : "still answers → the information leaks from elsewhere (e.g. CLAUDE.md), so the hook is not proven"} — ${short(r.control.out)}`);
      return r.pass ? 0 : 1;
    }
    case "env": {
      for (const line of laneEnvLines(config, laneFolder(root, loadPlan(root, config))?.lane ?? null)) out(line);
      return 0;
    }
    case "report": {
      refuseInLane(ctx, "task:report");
      const id = requireId();
      const plan = loadPlan(root, config);
      const milestone = plan.milestones.find((m) => m.id === id);
      if (!milestone) throw new TaskError(`no milestone ${id}`);
      const { read, isRegularFile } = diskIo(root);
      const input = { plan, files: listRepoFiles(root), read, isRegularFile };
      input.product = productSummary(plan, milestone, input);
      const text = renderReport(input, id);
      const file = join(root, reportPath(id));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      out(`wrote ${reportPath(id)}`);
      if (flag("--html")) {
        writeFileSync(join(root, htmlPath(id)), renderEvidencePage(plan, id, input));
        out(`wrote ${htmlPath(id)}`);
      }
      return 0;
    }
    case "retro": {
      refuseInLane(ctx, "task:retro");
      const id = requireId();
      const plan = loadPlan(root, config);
      if (!plan.milestones.some((m) => m.id === id)) throw new TaskError(textFor(config.people.docLanguage).retro.noMilestone(id));
      try {
        const { file, created } = writeRetro(root, plan, id, ctx.now?.() ?? new Date());
        const rt = textFor(config.people.docLanguage).retro;
        out(rt.wrote(file));
        if (!created) out(rt.kept(file));
      } catch (e) {
        if (!(e instanceof RetroError)) throw e;
        throw new TaskError(`${e.message} — ${textFor(config.people.docLanguage).retro.nothingWritten}`);
      }
      return 0;
    }
    case "friction":
      return friction(ctx, rest);
    case "backlog":
      return backlog(ctx, rest);
    case "order":
      return order(ctx, rest);
    case "idea":
      return idea(ctx, rest);
    case "log":
      return auditLog(ctx, rest);
    case "pause":
    case "resume": {
      const allowed = sub === "pause" ? ["--dry-run"] : [];
      const usage = c(`task:${sub}`, sub === "pause" ? "[--dry-run]" : "");
      if (rest.some((a) => !allowed.includes(a)) || rest.length > allowed.length) {
        err(`usage: ${usage} — nothing was done (${sub === "pause" ? "--dry-run is the only option, give it once" : "it takes no argument or option"})`);
        return 2;
      }
      const r = sub === "pause" ? pause(ctx, { dryRun: flag("--dry-run") }) : resume(ctx);
      for (const l of r.lines) out(l);
      return r.exit;
    }
    case "watch": {
      const text = textFor(config.people.docLanguage).timeGate;
      const usage = text.usage(c("task:watch", "<M>"));
      const bad = rest.find((a) => a.startsWith("-"));
      const words = rest.filter((a) => !a.startsWith("-"));
      if (bad || words.length !== 1 || !MILESTONE_ID.test(words[0])) {
        err(`✗ ${bad ? text.usageWhy.option(bad) : words.length > 1 ? text.usageWhy.extra(words[1]) : words.length ? text.usageWhy.extra(words[0]) : text.usageWhy.none} — ${usage}`);
        return 2;
      }
      refuseInLane(ctx, "task:watch");
      // GitHub is asked through the `gh` program with an argument array (no shell); a missing program is reported as such, never skipped
      const gh = (args) => {
        const r = spawnSync("gh", args, { cwd: root, encoding: "utf8", shell: false, stdio: ["ignore", "pipe", "pipe"], timeout: TIME_GATE.ghTimeoutMs, maxBuffer: TIME_GATE.ghMaxBuffer });
        if (r.error?.code === "ENOENT") return { missing: true };
        if (r.error) return { code: 1, out: "", err: r.error.message };
        return { code: r.status ?? 1, out: r.stdout ?? "", err: r.stderr ?? "" };
      };
      const r = await watchMilestone({ ...ctx, gh }, words[0]);
      for (const l of r.lines) out(l);
      for (const l of r.errors) err(l);
      if (r.wrote) writeGenerated(root, loadPlan(root, config));
      return r.exit;
    }
    case "privacy": {
      const usage = `usage: ${c("task:privacy", "[--json]")}`;
      if (rest.some((a) => a !== "--json") || rest.length > 1) {
        err(`✗ ${rest.some((a) => a !== "--json") ? "only --json is an option, and it takes no value" : "--json given twice"} — ${usage} — nothing was scanned`);
        return 2;
      }
      const files = trackedFiles(root);
      if (!files) {
        err("✗ task:privacy: git could not list the tracked files of this folder");
        return 1;
      }
      const r = scanPrivacy(root, config.workflow.privacy, files);
      if (flag("--json")) out(JSON.stringify({ scanned: r.scanned, counts: r.counts, unread: r.unread, findings: r.findings, notes: r.notes }, null, 2));
      else for (const l of privacyLines(r)) (l.startsWith("✗") ? err : out)(l);
      return privacyExit(r);
    }
    case "review":
      return review(ctx, rest);
    case "approve":
      return approve(ctx, rest);
    case "lint": {
      const bad = rest.filter((a) => a.startsWith("-"));
      const lintText = textFor(config.people.docLanguage).lint;
      const usage = lintText.usage(c("task:lint", "[<id>…]"));
      if (bad.length) {
        err(`✗ unknown option ${bad[0]} — ${usage}`);
        return 2;
      }
      const plan = loadPlan(root, config);
      if (plan.issues.length) {
        err(["✗ the plan has problems — fix them first (task:state --check):", ...plan.issues.map((i) => `  ✗ ${i}`)].join("\n"));
        return 2;
      }
      const unknown = rest.filter((id) => !plan.cards.has(id) && !plan.unlisted.has(id));
      if (unknown.length) {
        err(`✗ no card ${unknown.join(", ")} — ${usage}`);
        return 2;
      }
      const r = lintPlan(plan, rest, lintIo(root));
      for (const f of r.findings) out(lintLine(f));
      out(lintText.summary(r.ids.length, r.errors, r.warnings));
      return r.errors ? 1 : 0;
    }
    case "prerun": {
      const bad = rest.filter((a) => a.startsWith("-"));
      const words = rest.filter((a) => !a.startsWith("-"));
      if (bad.length || words.length !== 1) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length ? `unexpected argument "${words[1]}"` : "give a card id"} — usage: ${c("task:prerun", "<id>")}`);
        return 2;
      }
      const r = await prerunCard(ctx, words[0], out);
      if (r.refused) err(`✗ ${r.refused}`);
      return r.exit;
    }
    case "page": {
      const bad = rest.filter((a) => a.startsWith("-"));
      const words = rest.filter((a) => !a.startsWith("-"));
      if (bad.length || words.length !== 1) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length ? `unexpected argument "${words[1]}"` : "give a review file"} — usage: ${c("task:page", "<file>")}`);
        return 2;
      }
      const abs = resolve(words[0]);
      const rel = relative(root, abs).split(sep).join("/");
      if (rel.startsWith("..") || !/\.md$/i.test(rel) || !existsSync(abs)) {
        err(`✗ ${words[0]} is not a review file (.md) inside this project — usage: ${c("task:page", "<file>")}`);
        return 2;
      }
      const realRoot = realpathSync(root);
      const isFile = (p) => {
        try {
          const real = realpathSync(join(root, p));
          return (real === realRoot || real.startsWith(realRoot + sep)) && statSync(real).isFile();
        } catch {
          return false;
        }
      };
      let text;
      try {
        text = readFileSync(abs, "utf8");
      } catch (e) {
        err(`✗ ${words[0]} cannot be read (${e.code ?? "error"}) — usage: ${c("task:page", "<file>")}`);
        return 2;
      }
      const r = parseReviewFile(text, rel, { cards: new Set(loadPlan(root, config).cards.keys()), isFile, dir: dirname(rel) });
      if (r.problems) {
        for (const p of r.problems) err(`✗ ${p}`);
        return 1;
      }
      const target = join(root, rel.replace(/\.md$/i, ".html"));
      let existing = null;
      try {
        existing = lstatSync(target);
      } catch {}
      if (existing && !existing.isFile()) {
        err(`✗ ${rel.replace(/\.md$/i, ".html")} exists and is not a plain file (a link or a folder) — nothing written`);
        return 1;
      }
      writeFileSync(target, renderReviewPage(r.review, config.people.docLanguage));
      out(`wrote ${rel.replace(/\.md$/i, ".html")}`);
      return 0;
    }
    case "mocks": {
      const bad = rest.filter((a) => a.startsWith("-") && a !== "--shots");
      const words = rest.filter((a) => !a.startsWith("-"));
      const usage = `usage: ${c("task:mocks", "<card> [--shots]")}`;
      if (bad.length || words.length !== 1 || !CARD_ID.test(words[0])) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length > 1 ? `unexpected argument "${words[1]}"` : words.length ? `"${words[0]}" is not a card id` : "give a card id"} — ${usage}`);
        return 2;
      }
      const card = words[0];
      const t = textFor(config.people.docLanguage).mocks;
      const r = checkMocks(root, card, config.people.docLanguage);
      for (const w of r.warnings) out(visible(w));
      if (r.problems.length) {
        for (const p of r.problems) err(`✗ ${visible(p)}`);
        return 1;
      }
      out(visible(t.summary(card, r.options.length)));
      for (const o of r.options) out(visible(t.option(o.name, o.index, o.files.length)));
      out(t.pickLead);
      for (const o of r.options) out(visible(`  ${c("task:approve", `${card} --pick ${shellQuote(o.name)} --files ${shellQuote(o.files.join(","))} --said ${shellQuote(t.said)}`)}`));
      if (!flag("--shots")) return 0;
      const playwright = findPlaywright(root);
      if (!playwright) {
        out(t.htmlOnly);
        return 0;
      }
      const blocked = shotTargetProblems(root, card, r.options, config.people.docLanguage);
      if (blocked.length) {
        for (const p of blocked) err(`✗ ${visible(p)}`);
        return 1;
      }
      try {
        const done = await shootMocks(root, card, r.options, playwright);
        for (const f of done.written) out(visible(t.wrote(f)));
        out(t.shotsDone(done.written.length));
        return 0;
      } catch (e) {
        err(`✗ ${visible(t.failed(e instanceof Error ? e.message.split("\n")[0] : String(e)))}`);
        err(`  ${e instanceof MockRequestError ? t.noneKept : t.installHint}`);
        return 1;
      }
    }
    case "diff": {
      const bad = rest.filter((a) => a.startsWith("-"));
      const words = rest.filter((a) => !a.startsWith("-"));
      if (bad.length || words.length !== 1) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length ? `unexpected argument "${words[1]}"` : "give a card id"} — usage: ${c("task:diff", "<id>")}`);
        return 2;
      }
      const r = writeReviewDiff(ctx, words[0]);
      out(`wrote ${r.path}`);
      out(`  ${r.files} file(s) · ${r.lines} line(s) · code ${r.size.code.lines} · test ${r.size.test.lines} changed lines${r.lane ? " · lane worktree" : ""}`);
      return 0;
    }
    case "sync-plan": {
      const bad = rest.filter((a) => a.startsWith("-"));
      const words = rest.filter((a) => !a.startsWith("-"));
      if (bad.length || words.length !== 1) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length ? `unexpected argument "${words[1]}"` : "give a card id"} — usage: ${c("task:sync-plan", "<id>")}`);
        return 2;
      }
      const r = syncPlan(ctx, words[0]);
      if (!r.files.length) out(`✓ ${words[0]}: the plan files are already equal in the lane — nothing committed`);
      else out(`✓ ${words[0]}: copied ${r.files.join(" · ")} into the lane and committed them alone (${r.commit.slice(0, 7)}) — verify does not count them`);
      return 0;
    }
    case "release": {
      const steps = rest.filter((a) => a === "--prepare" || a === "--tag");
      const bad = rest.filter((a) => a.startsWith("-") && !steps.includes(a));
      const words = rest.filter((a) => !a.startsWith("-"));
      const usage = `usage: ${c("task:release", "<M>")} (for example ${c("task:release", "M1")})`;
      if (bad.length || words.length !== 1 || !MILESTONE_ID.test(words[0]) || steps.length > 1) {
        err(`✗ ${bad.length ? `unknown option ${bad[0]}` : words.length > 1 ? `unexpected argument "${words[1]}"` : words.length ? (steps.length > 1 ? "give one of --prepare and --tag" : `"${words[0]}" is not a milestone id`) : "give a milestone id"} — ${usage}`);
        return 2;
      }
      const ctx = { root, config, run: commandRunner(root, { timeoutMs: config.workflow.commandTimeoutMs }) };
      if (steps.length) {
        const lane = laneFolder(root, loadPlan(root, config));
        if (lane) {
          err(`✗ ${steps[0]} pushes from the main folder only — this folder is the worktree of lane ${lane.lane}, card ${lane.card}: run ${c("task:release", `${words[0]} ${steps[0]}`)} there`);
          return 2;
        }
        const merging = lockedWhy(root); // spec parallel-sessions rule 9: no commit or push of the main folder while task:merge holds the lock
        if (merging) {
          err(`✗ ${merging} — nothing was changed`);
          return 1;
        }
        return (steps[0] === "--prepare" ? prepareRelease : tagRelease)(ctx, words[0], { out });
      }
      return runRelease(ctx, words[0], { out });
    }
    case "culprit": {
      const mid = requireId();
      if (!MILESTONE_ID.test(mid)) {
        err(`✗ "${mid}" is not a milestone id — usage: ${c("task:culprit", '<M> [--cmd "<command>"]')} (for example ${c("task:culprit", "M1")})`);
        return 2;
      }
      const r = await findCulprit({ ...ctx, onOutput: (s) => process.stdout.write(s) }, mid, { cmd: option("--cmd") });
      culpritLines(r).forEach(out);
      return r.exit;
    }
    default:
      err("usage: task start|verify|abandon|merge|review|approve|sync-plan|state|next|probe|env|report|culprit|friction|backlog|order|idea|log|pause|resume|privacy|lint|prerun|page|mocks|diff|release — see docs/plan/README.md");
      return 2;
  }
}

const REVIEW_FLAGS = ["--kind", "--note", "--area", "--axis", "--page"];

/** `task review` — docs/specs/review-rounds.md. A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function review(ctx, args) {
  const c = (s, a) => scriptCommand(ctx.config.stack.packageManager, s, a);
  const usage = `${c("task:review", `<id> [pass|fail] [--kind <k>[,<k>…]] [--note <text>] [--area <area>] [--axis <${Object.keys(REVIEW_AXES).join("|")}>] [--page <file>]`)} (kinds: ${kindList})`;
  const bad = (why) => {
    err(`✗ ${why} — usage: ${usage}`);
    return 2;
  };
  const fields = {};
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (REVIEW_FLAGS.includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) fields[a.slice(2)] = args[++i];
    else if (a.startsWith("--")) return bad(REVIEW_FLAGS.includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} (write --option value, not --option=value)`);
    else words.push(a);
  }
  const [id, result, ...extra] = words;
  if (!id || extra.length) return bad(id ? `unexpected argument "${extra[0]}"` : "give a card id");
  if (result === undefined) {
    if (Object.keys(fields).length) return bad("--kind, --note, --area, --axis and --page go with pass or fail");
    for (const l of listRounds(ctx, id)) out(l);
    return 0;
  }
  if (!["pass", "fail"].includes(result)) return bad(`the result is pass or fail, not "${result}"`);
  const kinds = (fields.kind ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  const page = fields.page === undefined ? undefined : relative(ctx.root, resolve(fields.page)).split(sep).join("/");
  const done = recordReview({ ...ctx, parseReviewFile }, id, result, { kinds, note: fields.note, area: fields.area, axis: fields.axis, page });
  out(`✓ ${id} review round ${done.round}: ${result}${kinds.length ? ` (${kinds.join(", ")})` : ""}`);
  if (done.friction) out(`  friction ${done.friction} recorded in ${FRICTION_FILE} (commit it alone: git commit -m "chore(plan): friction ${done.friction}" -- ${FRICTION_FILE})`);
  if (done.syncPlan) out(`  the plan files ${done.syncPlan.join(", ")} differ between the main folder and the lane — run ${c("task:sync-plan", id)} before the next fix round`);
  if (result === "fail") out(done.worktree ? `  fix it in ${done.worktree}, run ${c("task:verify", id)} there again and commit the evidence on the card branch` : `  the card is reopened: fix it, then run ${c("task:verify", id)} again (no --restart)`);
  out(`  not committed — commit it alone: git commit -m "chore(plan): review ${id} round ${done.round}" -- ${reviewsPath(id)}`);
  return 0;
}

const APPROVE_FLAGS = ["--said", "--pick", "--files", "--slice", "--budget", "--stop", "--outcome"];

/** `task approve` — docs/specs/owner-approvals.md. A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function approve(ctx, args) {
  const c = (s, a) => scriptCommand(ctx.config.stack.packageManager, s, a);
  const usage = `${c("task:approve", '<target> --said "<owner words>" (--files <path>[,<path>…] [--pick <text>] | --slice <gate id> | --budget <continue|cut|split> | --stop <more|accept|defer|cut> | --outcome <${APPROVAL_KINDS.outcome.picks.join("|")}>)')} · ${c("task:approve", "<target>")} · ${c("task:approve", "--check")}`;
  const bad = (why) => {
    err(`✗ ${why} — usage: ${usage}`);
    return 2;
  };
  const fields = {};
  const words = [];
  let check = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--check") check = true;
    else if (APPROVE_FLAGS.includes(a) && fields[a.slice(2)] !== undefined) return bad(`${a} is given twice`);
    else if (APPROVE_FLAGS.includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) fields[a.slice(2)] = args[++i];
    else if (a.startsWith("--")) return bad(APPROVE_FLAGS.includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} (write --option value, not --option=value)`);
    else words.push(a);
  }
  const [target, ...extra] = words;
  if (extra.length) return bad(`unexpected argument "${extra[0]}"`);
  if (check) {
    if (target || Object.keys(fields).length) return bad("--check takes no target and no other option");
    const { rows, issues } = checkApprovals(ctx.root);
    for (const i of issues) out(`✗ ${i}`);
    for (const r of rows) out(`${r.state.padEnd(7)} ${r.path} (${r.target} #${r.n})`);
    if (!rows.length && !issues.length) out("no approved files");
    return issues.length || rows.some((r) => r.state !== "ok") ? 1 : 0;
  }
  if (!target) return bad("give a target (a milestone or card id) or --check");
  if (!Object.keys(fields).length) {
    const approvals = readApprovals(ctx.root);
    const lines = approvalLines(approvals, target);
    for (const l of lines.length ? lines : [`no approvals for ${target} yet`]) out(l);
    return 0;
  }
  const lane = laneFolder(ctx.root, loadPlan(ctx.root, ctx.config));
  if (lane) throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:approve runs in the main folder: run ${c("task:approve", `${target} …`)} there (the main session records what the owner approved)`);
  const kinds = { files: fields.files === undefined ? undefined : fields.files.split(",").map((p) => p.trim()), slice: fields.slice, budget: fields.budget, stop: fields.stop, outcome: fields.outcome };
  let done;
  try {
    done = recordApproval(ctx, target, { kinds, said: fields.said, pick: fields.pick });
  } catch (e) {
    if (e instanceof ApprovalError) throw new TaskError(`${e.message} — nothing written · usage: ${usage}`);
    throw e;
  }
  out(`✓ ${target} approval #${done.n}: ${Object.keys(kinds).find((k) => kinds[k] !== undefined)}${done.record.files ? ` (${Object.keys(done.record.files).join(", ")})` : done.record.pick ? ` ${done.record.pick}` : done.record.gate ? ` ${done.record.gate}` : ""}`);
  out(`  not committed — commit it alone: git commit -m "chore(plan): approval ${target} ${done.n}" -- ${approvalsPath(target)}`);
  return 0;
}

const FRICTION_FLAGS = ["--kind", "--area", "--evidence", "--card"];

/** `task friction` — the friction log (docs/specs/friction-log.md rules 7-10). A refused value exits 1 (nothing written) · a wrong shape of arguments (unknown sub-command or option, a flag without a value, `--flag=value`) exits 2 with the usage line. */
function friction(ctx, rest) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const [sub, ...args] = rest;
  const plan = loadPlan(root, config);
  if (sub === undefined) {
    const { entries, issues } = plan.friction;
    for (const i of issues) err(`⚠ ${i}`);
    if (!entries.length) {
      out("no friction recorded");
      return 0;
    }
    for (const e of entries.filter((x) => x.status === "open" || x.status === "carded")) out(entryLine(e));
    out(Object.entries(countByStatus(entries)).map(([k, n]) => `${k} ${n}`).join(" · "));
    return 0;
  }
  if (sub === "draft") {
    if (args.length) {
      err(`usage: ${c("task:friction", "draft")}`);
      return 2;
    }
    for (const i of plan.friction.issues) err(`⚠ ${i}`);
    const drafts = renderDrafts(plan);
    out(drafts.length ? drafts.join("\n") : textFor(config.people.docLanguage).friction.noDrafts);
    return 0;
  }
  const usage = {
    add: `${c("task:friction", "add --kind <kind> --area <area> --evidence <text> [--card <id>] <summary…>")}`,
    close: `${c("task:friction", `close <F-id> ${CLOSE_STATUSES.join("|")} <card id or reason…>`)}`,
  };
  if (!usage[sub]) {
    err(`usage: ${usage.add} · ${usage.close} · ${c("task:friction", "draft")} · ${c("task:friction")}`);
    return 2;
  }
  const lane = laneFolder(root, plan);
  if (lane) {
    throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:friction ${sub} writes the log in the main folder: run ${usage[sub]} there (here put a "friction:" line in your report; the main session records it)`);
  }
  const text = textFor(config.people.docLanguage);
  const opts = {
    today: formatTime(new Date().toISOString(), config.people.timeZone).slice(0, 10),
    cards: (id) => plan.cards.has(id) || plan.milestones.some((m) => m.legacy[id]),
    header: text.frictionHeader(FRICTION_MARKER, usage.add),
  };
  try {
    if (sub === "add") {
      const fields = {};
      const words = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (FRICTION_FLAGS.includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) fields[a.slice(2)] = args[++i];
        else if (a.startsWith("--")) {
          err(`✗ ${FRICTION_FLAGS.includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} (write --option value, not --option=value)`} — usage: ${usage.add}`);
          return 2;
        } else words.push(a);
      }
      fields.summary = words.join(" ");
      const id = appendEntry(root, fields, opts);
      out(id);
      err(`  recorded in ${FRICTION_FILE} (not committed — commit it alone: git commit -m "chore(plan): friction ${id}" -- ${FRICTION_FILE})`);
      return 0;
    }
    const [id = "", status = "", ...ref] = args;
    appendClose(root, id, status, ref.join(" "), opts);
    out(`${id} ${status}`);
    err(`  recorded in ${FRICTION_FILE} (not committed)`);
    return 0;
  } catch (e) {
    if (!(e instanceof FrictionError)) throw e;
    throw new TaskError(`${e.message} — nothing written · usage: ${usage[sub]}`);
  }
}

const BACKLOG_FLAGS = ["--card", "--file"];

/** `task backlog` — the review backlog (docs/specs/review-backlog.md rules 4-7). A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function backlog(ctx, rest) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const [sub, ...args] = rest;
  const plan = loadPlan(root, config);
  const text = textFor(config.people.docLanguage);
  const usage = {
    add: c("task:backlog", "add --card <id> --file <path> [--lintable] <note…>"),
    close: c("task:backlog", `close <B-id> folded <card id> | dropped <reason…>`),
  };
  if (sub === undefined) {
    const { rows, issues } = plan.backlog;
    for (const i of issues) err(`⚠ ${i}`);
    const open = rows.filter((r) => r.status === "open");
    const files = [...new Set(open.map((r) => r.file))];
    if (!open.length) out(text.backlog.none);
    for (const f of files) {
      const here = open.filter((r) => r.file === f);
      out(text.backlog.group(f, here.length));
      for (const r of here) out(`  ${rowLine(r)}`);
    }
    const n = backlogCounts(rows);
    out(text.backlog.counts(n.open, n.folded, n.dropped));
    return 0;
  }
  if (!usage[sub]) {
    err(`usage: ${usage.add} · ${usage.close} · ${c("task:backlog")}`);
    return 2;
  }
  const lane = laneFolder(root, plan);
  if (lane) {
    throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:backlog ${sub} writes the file in the main folder: run ${usage[sub]} there (here put a "backlog:" line in your report; the main session records it)`);
  }
  const opts = {
    today: formatTime(new Date().toISOString(), config.people.timeZone).slice(0, 10),
    cards: (id) => plan.cards.has(id) || plan.milestones.some((m) => m.legacy[id]),
    header: text.backlogHeader(BACKLOG_MARKER, usage.add),
  };
  try {
    if (sub === "add") {
      const fields = { lintable: false };
      const words = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === "--lintable") fields.lintable = true;
        else if (BACKLOG_FLAGS.includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) fields[a.slice(2)] = args[++i];
        else if (a.startsWith("--")) {
          err(`✗ ${BACKLOG_FLAGS.includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} (write --option value, not --option=value)`} — usage: ${usage.add}`);
          return 2;
        } else words.push(a);
      }
      fields.note = words.join(" ");
      const id = appendRow(root, fields, opts);
      out(id);
      err(`  recorded in ${BACKLOG_FILE} (not committed — commit it alone: git commit -m "chore(plan): backlog ${id}" -- ${BACKLOG_FILE})`);
      return 0;
    }
    const [id = "", status = "", ...ref] = args;
    closeRow(root, id, status, ref.join(" "), opts);
    out(`${id} ${status}`);
    err(`  recorded in ${BACKLOG_FILE} (not committed)`);
    return 0;
  } catch (e) {
    if (!(e instanceof BacklogError)) throw e;
    throw new TaskError(`${e.message} — nothing written · usage: ${usage[sub]}`);
  }
}

const ORDER_FLAGS = ["--action", "--except", "--said"];

/** `task order` — the standing orders (docs/specs/standing-orders.md rule 3). A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function order(ctx, rest) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const [sub, ...args] = rest;
  const plan = loadPlan(root, config);
  const text = textFor(config.people.docLanguage);
  const usage = {
    add: c("task:order", "add --allow|--forbid --action <text> --except <text|none> --said <owner words>"),
    revoke: c("task:order", "revoke <O-id> --said <owner words>"),
  };
  if (sub === undefined) {
    for (const i of plan.orders.issues) err(`⚠ ${i}`);
    const open = activeOrders(plan.orders.orders);
    if (!open.length) out(text.orders.none);
    for (const o of open) out(orderLine(o));
    out(text.orders.counts(open.length, plan.orders.orders.length - open.length));
    return 0;
  }
  if (!usage[sub]) {
    err(`usage: ${usage.add} · ${usage.revoke} · ${c("task:order")}`);
    return 2;
  }
  const lane = laneFolder(root, plan);
  if (lane) {
    throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:order ${sub} writes the file in the main folder: run ${usage[sub]} there (orders come only from the owner: the main session records them there with that command, in the owner's words)`);
  }
  const fields = {};
  const words = [];
  const kinds = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (sub === "add" && (a === "--allow" || a === "--forbid")) kinds.push(a.slice(2));
    else if (ORDER_FLAGS.includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) fields[a.slice(2)] = args[++i];
    else if (a.startsWith("--")) {
      err(`✗ ${ORDER_FLAGS.includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} (write --option value, not --option=value)`} — usage: ${usage[sub]}`);
      return 2;
    } else words.push(a);
  }
  const opts = { today: formatTime(new Date().toISOString(), config.people.timeZone).slice(0, 10), header: text.ordersHeader(ORDERS_MARKER, usage.add), extraPatterns: config.policies?.secrets?.extraPatterns ?? [] };
  try {
    if (sub === "add") {
      if (words.length) {
        err(`✗ unexpected ${words.join(" ")} — put each text after its option, in quotes — usage: ${usage.add}`);
        return 2;
      }
      const id = appendOrder(root, { ...fields, kind: kinds.length === 1 ? kinds[0] : "" }, opts);
      out(id);
      err(`  recorded in ${ORDERS_FILE} (not committed — commit it alone: git commit -m "chore(plan): order ${id}" -- ${ORDERS_FILE})`);
      return 0;
    }
    const id = words[0] ?? "";
    if (words.length !== 1) {
      err(`✗ give one order id — usage: ${usage.revoke}`);
      return 2;
    }
    revokeOrder(root, id, fields.said, opts);
    out(`${id} revoked`);
    err(`  recorded in ${ORDERS_FILE} (not committed)`);
    return 0;
  } catch (e) {
    if (!(e instanceof OrderError)) throw e;
    throw new TaskError(`${e.message} — nothing written · usage: ${usage[sub]}`);
  }
}

/** The options each `task idea` sub-command takes (an option of another sub-command is refused). */
const IDEA_FLAGS = { add: ["--title", ...IDEA_FIELDS.map((f) => f.flag)], reject: ["--why"], promote: ["--said"] };

/** `task idea` — the idea bank (docs/specs/idea-bank.md rules 2-6). A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function idea(ctx, rest) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const [sub, ...args] = rest;
  const plan = loadPlan(root, config);
  const text = textFor(config.people.docLanguage);
  const usage = {
    add: c("task:idea", `add --title <text> ${IDEA_FIELDS.map((f) => (f.required ? `${f.flag} <text>` : `[${f.flag} <text>]`)).join(" ")}`),
    reject: c("task:idea", "reject <I-id> --why <text>"),
    promote: c("task:idea", "promote <I-id> <M> --said <owner words>"),
  };
  if (sub === undefined) {
    const { ideas, issues } = plan.ideas;
    for (const i of issues) err(`⚠ ${i}`);
    const open = ideas.filter((x) => x.status === "open");
    const rejected = ideas.filter((x) => x.status === "rejected");
    out(`${text.ideas.openHeader}:`);
    if (!open.length) out(`  ${text.ideas.none}`);
    for (const x of open) out(`  ${ideaLine(x)}`);
    out(`${text.ideas.rejectedHeader}:`);
    if (!rejected.length) out(`  ${text.ideas.noRejected}`);
    for (const x of rejected) out(`  ${ideaLine(x)}`);
    const n = ideaCounts(ideas);
    out(text.ideas.counts(n.open, n.rejected, n.promoted));
    return 0;
  }
  if (!usage[sub]) {
    err(`usage: ${usage.add} · ${usage.reject} · ${usage.promote} · ${c("task:idea")}`);
    return 2;
  }
  const lane = laneFolder(root, plan);
  if (lane) {
    throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:idea ${sub} writes the file in the main folder: run ${usage[sub]} there (an idea never becomes a card by itself; only the owner promotes one)`);
  }
  const fields = {};
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (IDEA_FLAGS[sub].includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) {
      if (Object.hasOwn(fields, a.slice(2))) {
        err(`✗ ${a} is given twice — usage: ${usage[sub]}`);
        return 2;
      }
      fields[a.slice(2)] = args[++i];
    } else if (a.startsWith("--")) {
      err(`✗ ${IDEA_FLAGS[sub].includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} for ${sub} (write --option value, not --option=value)`} — usage: ${usage[sub]}`);
      return 2;
    } else words.push(a);
  }
  const want = sub === "add" ? 0 : sub === "reject" ? 1 : 2;
  if (words.length !== want) {
    err(`✗ ${want ? `give ${want === 1 ? "one idea id" : "an idea id and a milestone"}` : `unexpected ${words.join(" ")} — put each text after its option, in quotes`} — usage: ${usage[sub]}`);
    return 2;
  }
  const opts = { today: formatTime(new Date().toISOString(), config.people.timeZone).slice(0, 10), header: text.ideasHeader(IDEAS_MARKER, usage.add), extraPatterns: config.policies?.secrets?.extraPatterns ?? [] };
  try {
    if (sub === "add") {
      const id = addIdea(root, fields, opts);
      out(id);
      err(`  recorded in ${IDEAS_FILE} (not committed — commit it alone: git commit -m "chore(plan): idea ${id}" -- ${IDEAS_FILE})`);
      return 0;
    }
    if (sub === "reject") {
      rejectIdea(root, words[0], fields.why, opts);
      out(`${words[0]} rejected`);
      err(`  recorded in ${IDEAS_FILE} (not committed)`);
      return 0;
    }
    const m = plan.milestones.find((x) => x.id === words[1]);
    const heading = PROMOTED_HEADINGS[config.people.docLanguage] ?? PROMOTED_HEADINGS.en;
    promoteIdea(root, words[0], words[1], fields.said, { ...opts, milestone: m ? { id: m.id, status: m.status, brief: m.brief } : undefined, heading, briefDir: BRIEF_DIR, briefTemplate: `${BRIEF_DIR}/_template.md` });
    out(`${words[0]} promoted to ${words[1]}`);
    err(`  recorded in ${IDEAS_FILE} and in ${m.brief} (not committed — commit both: git commit -m "chore(plan): promote ${words[0]}" -- ${IDEAS_FILE} ${m.brief})`);
    return 0;
  } catch (e) {
    if (!(e instanceof IdeaError)) throw e;
    throw new TaskError(`${e.message} — nothing written · usage: ${usage[sub]}`);
  }
}

/** The options each `task log` sub-command takes (an option of another sub-command is refused). */
const LOG_FLAGS = { live: ["--order", ...LOG_FIELDS.live.map((f) => f.flag)], decision: LOG_FIELDS.decision.map((f) => f.flag) };

/** `task log` — the live-action log and the AI decision log (docs/specs/audit-logs.md rules 2-6). A refused value exits 1 (nothing written) · a wrong shape of arguments exits 2 with the usage line. */
function auditLog(ctx, rest) {
  const { root, config } = ctx;
  const c = (s, a) => scriptCommand(config.stack.packageManager, s, a);
  const [sub, ...args] = rest;
  const plan = loadPlan(root, config);
  const text = textFor(config.people.docLanguage);
  const usage = {
    live: c("task:log", `live <card> --order <O-id>[,…] ${LOG_FIELDS.live.map((f) => `${f.flag} <text>`).join(" ")}`),
    decision: c("task:log", `decision <card> ${LOG_FIELDS.decision.map((f) => (f.required ? `${f.flag} <text>` : `[${f.flag} <text>]`)).join(" ")}`),
    check: c("task:log", "--check [<M>]"),
  };
  const logs = { live: plan.liveLog, decision: plan.decisionLog };
  if (sub === undefined) {
    for (const kind of LOG_KINDS) {
      for (const i of logs[kind].issues) err(`⚠ ${i}`);
      const shown = logs[kind].rows.slice(-LOG_LIMITS.list);
      out(`${text.auditLog[`${kind}Header`]} (${LOG_FILES[kind]}):`);
      if (!shown.length) out(`  ${text.auditLog.none}`);
      for (const r of shown) out(`  ${logLine(kind, r)}`);
    }
    return 0;
  }
  if (sub === "--check") {
    if (args.length > 1 || args.some((a) => a.startsWith("--"))) {
      err(`usage: ${usage.check}`);
      return 2;
    }
    const targets = args.length ? plan.milestones.filter((m) => m.id === args[0]) : activeMilestones(plan);
    if (args.length && !targets.length) throw new TaskError(`no milestone ${args[0]} in the plan — usage: ${usage.check}`);
    const passed = targets.flatMap((m) => m.cards.filter((id) => plan.cards.get(id)?.live && cardStatus(plan, id) === "done").map((id) => ({ id, m: m.id })));
    const missing = cardsWithoutLiveRow(passed.map((x) => x.id), plan.liveLog.rows);
    for (const id of missing) out(text.auditLog.checkMissing(id, passed.find((x) => x.id === id).m));
    if (missing.length) return 1;
    out(passed.length ? text.auditLog.checkOk(passed.length) : text.auditLog.checkNone);
    return 0;
  }
  if (!LOG_KINDS.includes(sub)) {
    err(`usage: ${usage.live} · ${usage.decision} · ${usage.check} · ${c("task:log")}`);
    return 2;
  }
  const lane = laneFolder(root, plan);
  if (lane) {
    throw new TaskError(`this folder is the worktree of lane ${lane.lane}, card ${lane.card} — task:log ${sub} writes the file in the main folder: run ${usage[sub]} there (here put a "log:" line in your report; the main session records it)`);
  }
  const fields = {};
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (LOG_FLAGS[sub].includes(a) && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) {
      if (Object.hasOwn(fields, a)) {
        err(`✗ ${a} is given twice — usage: ${usage[sub]}`);
        return 2;
      }
      fields[a] = args[++i];
    } else if (a.startsWith("--")) {
      err(`✗ ${LOG_FLAGS[sub].includes(a) ? `${a} needs a value (a value cannot start with --)` : `unknown option ${a} for ${sub} (write --option value, not --option=value)`} — usage: ${usage[sub]}`);
      return 2;
    } else words.push(a);
  }
  if (words.length !== 1) {
    err(`✗ ${words.length ? `unexpected ${words.slice(1).join(" ")} — put each text after its option, in quotes` : "give the card id"} — usage: ${usage[sub]}`);
    return 2;
  }
  const row = { card: words[0] };
  for (const f of LOG_FIELDS[sub]) if (fields[f.flag] !== undefined) row[f.key] = fields[f.flag];
  if (sub === "live" && fields["--order"] !== undefined) row.orders = fields["--order"].split(",").map((o) => o.trim());
  const opts = {
    today: formatTime(new Date().toISOString(), config.people.timeZone).slice(0, 10),
    header: text[`${sub}LogHeader`](LOG_MARKERS[sub], usage[sub]),
    extraPatterns: config.policies?.secrets?.extraPatterns ?? [],
    cardOf: (id) => plan.cards.get(id) ?? (plan.milestones.some((m) => m.legacy[id]) ? { live: false, orders: [] } : null),
    orders: plan.orders.orders,
  };
  try {
    const id = sub === "live" ? appendLive(root, row, opts) : appendDecision(root, row, opts);
    out(id);
    err(`  recorded in ${LOG_FILES[sub]} (not committed — commit it alone: git commit -m "chore(plan): log ${id}" -- ${LOG_FILES[sub]})`);
    return 0;
  } catch (e) {
    if (!(e instanceof AuditLogError)) throw e;
    throw new TaskError(`${e.message} — nothing written · usage: ${usage[sub]}`);
  }
}

async function main() {
  const [cmd = "", sub = "", ...more] = argv;
  switch (cmd) {
    case "task":
      return task(sub, more);
    case "internal": {
      // spec merge-allowed rule 10: read-only, for task:merge (the main folder's engine asks the incoming one); no npm script
      if (sub !== "allowed" || !more.includes("--json")) {
        err("usage: internal allowed --json — unknown internal command, nothing was done");
        return 2;
      }
      out(JSON.stringify(alwaysAllowed(loadConfig(findRoot()))));
      return 0;
    }
    case "hook": {
      if (sub === "pre-bash") {
        // parallel-sessions rule 10, extension-points rule 5: no lock file and no tools/saf-local/bash-rules.json → exit 0 before the input is read and before the config is loaded (this hook runs on every Bash call)
        const decision = preBash(process.cwd(), readStdin);
        if (decision.line) err(decision.line);
        return decision.code;
      }
      if (sub === "pre-edit") {
        // extension-points rules 10-13: a bug in the hook is one line and exit 0; exit 2 only for an edit the card does not allow
        const decision = preEdit(process.cwd(), readStdin);
        if (decision.line) err(decision.line);
        return decision.code;
      }
      const root = findRoot();
      const config = loadConfig(root);
      const ctx = ctxFor(root, config);
      if (sub === "session-start") {
        process.stdout.write(sessionStartText(ctx));
        return 0;
      }
      if (sub === "check-stop") {
        let input = {};
        try {
          input = JSON.parse(readStdin() || "{}") ?? {};
        } catch {
          input = {};
        }
        const guidance = checkStop(ctx, input);
        if (guidance) out(JSON.stringify({ hookSpecificOutput: { hookEventName: "Stop", additionalContext: guidance } }));
        return 0;
      }
      err("usage: hook session-start|check-stop|pre-bash|pre-edit — unknown hook, nothing was checked");
      return 0; // a settings file may name a hook this engine does not know: exit 2 here would block every tool call it is attached to
    }
    case "docs-check": {
      const root = findRoot();
      const config = loadConfig(root);
      const r = runDocsCheck(docsInputFor(root, listRepoFiles(root), config));
      const sorted = [...r.issues].sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
      for (const w of r.warnings) err(`! ${w.file} — ${w.message}`);
      for (const i of sorted) err(`✗ ${i.file}${i.line ? `:${i.line}` : ""} — ${i.message}`);
      const summary = `${r.stats.markdown} markdown file(s) · ${r.stats.links} local link(s) · ${r.stats.commands} command(s) in agent docs · ${r.stats.agents} agent(s)`;
      if (sorted.length) {
        err(`\n✗ docs:check failed at ${sorted.length} place(s) (${summary})`);
        return 1;
      }
      out(`✓ docs:check passed — ${summary}${r.warnings.length ? ` · ${r.warnings.length} warning(s)` : ""}`);
      return 0;
    }
    case "spec-matrix": {
      const root = findRoot();
      const config = loadConfig(root);
      const rest = [sub, ...more].filter(Boolean);
      const check = rest.includes("--check");
      const completeArg = rest.find((a) => a.startsWith("--complete="));
      const complete = completeArg ? completeArg.slice(11).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
      const plan = loadPlan(root, config);
      const matrix = buildMatrix({ files: listRepoFiles(root), read: (rel) => readFileSync(join(root, rel), "utf8"), cards: [...plan.cards.values()], status: (id) => cardStatus(plan, id), lane: (id) => plan.evidence.get(id)?.lane });
      let here; // where this runs: a lane's card, or the main folder (null) · unknown lane → every started card counts
      try {
        here = { laneCard: laneFolder(root, plan)?.card ?? null };
      } catch (e) {
        if (!(e instanceof TaskError)) throw e;
        err(`lane not recognised (${e.message}) — checking every started card`);
      }
      out(`${matrix.rows.length ? renderMatrix(matrix, here) : "(no acceptance scenarios in docs/specs/ yet)"}\n\n${summarize(matrix, here)}`);
      if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### Scenario ↔ test\n\n${renderMatrix(matrix, here)}\n\n${summarize(matrix, here)}\n`, { flag: "a" });
      let failed = false;
      for (const i of matrix.issues) {
        err(`✗ ${i.file}${i.line ? `:${i.line}` : ""} — ${i.message}`);
        failed = true;
      }
      if (check) {
        for (const r of blockingGaps(matrix, here)) {
          err(`✗ ${r.id} (${r.spec}:${r.line}) has no test — card ${r.cards.filter((x) => countsHere(x, here)).map((x) => x.id).join(", ")} has started`);
          failed = true;
        }
      }
      if (complete) {
        const { unknown, missing } = completeGaps(matrix, complete);
        for (const n of unknown) err(`✗ --complete: no spec "${n}" in docs/specs/`);
        for (const r of missing) err(`✗ ${r.id} (${r.spec}:${r.line}) has no test — this spec must be complete`);
        if (!complete.length || unknown.length || missing.length) failed = true;
      }
      return failed ? 1 : 0;
    }
    case "check-secrets": {
      const root = findRoot();
      const config = loadConfig(root);
      const r = scanSecrets(root, listRepoFiles(root), config);
      for (const f of r.findings) err(`[FAIL] ${f.file}${f.line ? `:${f.line}` : ""} — ${f.kind} (value hidden)`);
      if (r.findings.length) {
        err(`✗ check-secrets: ${r.findings.length} finding(s) in ${r.scanned} scanned file(s)`);
        return 1;
      }
      out(`✓ check-secrets: 0 findings in ${r.scanned} scanned file(s)`);
      return 0;
    }
    case "measure": {
      const root = findRoot();
      const config = loadConfig(root);
      if (rawArgv.includes("--status")) {
        out(measureStatus(lockPathFor(root)));
        return 0;
      }
      const dash = rawArgv.indexOf("--");
      if (!sub || sub.startsWith("-") || dash < 0) {
        err("usage: measure <name> -- <command…> · measure --status");
        return EXIT_REFUSED;
      }
      return runMeasured({ root, config, name: sub, argv: rawArgv.slice(dash + 1) });
    }
    case "doctor": {
      if (rawArgv.slice(1).some((a) => a !== "--json") || rawArgv.filter((a) => a === "--json").length > 1) {
        err("usage: doctor [--json] — nothing was done");
        return EXIT_REFUSED;
      }
      const root = findRoot();
      const config = loadConfig(root);
      const r = doctorReport(root, doctorProbe(root, config), config);
      if (rawArgv.includes("--json")) out(JSON.stringify(r.json, null, 2));
      else for (const l of r.lines) out(l);
      return r.exit;
    }
    case "setup": {
      const i = rawArgv.indexOf("--answers");
      const file = i >= 0 ? rawArgv[i + 1] : undefined;
      const keep = [];
      let keepUsage = false;
      rawArgv.forEach((a, n) => {
        if (a.startsWith("--keep=")) keepUsage = true;
        if (a !== "--keep") return;
        const v = rawArgv[n + 1];
        const paths = v && !v.startsWith("--") ? v.split(",").map((p) => p.trim()).filter(Boolean) : [];
        if (!paths.length) keepUsage = true;
        else keep.push(...paths);
      });
      if (!file || keepUsage || (rawArgv.includes("--diff") && !rawArgv.includes("--dry-run"))) {
        err("usage: setup --answers <file.json> [--adopt|--no-adopt] [--dry-run] [--diff] [--keep <path>[,<path>…]] [--repoint-scripts]  (--diff needs --dry-run)");
        return 2;
      }
      let root = process.cwd();
      if (!existsSync(join(root, CONFIG_FILE))) {
        try {
          root = findRoot();
        } catch {
          root = process.cwd();
        }
      }
      const { generate, planSetup, planLines, planDiffs, plain } = await import("../lib/generate.mjs");
      const answers = JSON.parse(readFileSync(resolve(file), "utf8"));
      const repointScripts = rawArgv.includes("--repoint-scripts");
      const adopt = rawArgv.includes("--adopt") ? true : rawArgv.includes("--no-adopt") ? false : undefined;
      try {
        if (rawArgv.includes("--dry-run")) {
          const plan = planSetup(root, answers, { adopt, keep, repointScripts });
          const lines = planLines(plan);
          if (rawArgv.includes("--diff")) lines.push("", ...planDiffs(plan));
          out("setup --dry-run: nothing was written");
          for (const line of lines) out(line);
          return 0;
        }
        const { report, config, scripts } = generate(root, answers, { adopt, keep, repointScripts });
        out(`✓ SAF setup generated ${report.written.length} file(s)`);
        for (const a of report.archived) out(`  archived: ${a}`);
        for (const r of report.removed) out(`  removed (no longer shipped): ${r}`);
        for (const w of report.warnings) err(`  ⚠ ${w}`);
        const { textFor } = await import("../lib/text.mjs");
        for (const f of scripts.foreign) out(`  ${f.name}: ${textFor(config.people.docLanguage).adoptRules.scriptOther(plain(f.command))}`);
        if (scripts.foreign.length) out(textFor(config.people.docLanguage).adoptRules.scriptsLast(scripts.foreign.map((f) => f.name)));
        return 0;
      } catch (e) {
        if (e?.code !== "SETUP_KEEP") throw e;
        err(`✗ ${e.message}`);
        return 2;
      }
    }
    case "choices": {
      const given = parseChoicesArgs(argv.slice(1));
      const { lang, group } = given;
      const bad = !given.ok || (lang !== undefined && !LANGS.includes(lang)) || (group !== undefined) === given.notAsked || (group !== undefined && !GROUPS.map(String).includes(group));
      if (bad) {
        err(`usage: choices --group <${GROUPS.join("|")}> [--lang ${LANGS.join("|")}] | choices --not-asked [--lang ${LANGS.join("|")}]`);
        return 2;
      }
      const chosen = languageFor(process.cwd(), lang);
      out(group === undefined ? notAskedText(chosen) : groupText(group, chosen));
      return 0;
    }
    case "pack": {
      const given = argv.slice(2);
      const flagsOf = (allowed) => {
        const flags = given.filter((a) => a.startsWith("-"));
        return flags.every((f) => allowed.includes(f)) && new Set(flags).size === flags.length ? flags : null;
      };
      const names = given.filter((a) => !a.startsWith("-"));
      if (sub === "list" && given.length === 0) {
        const { packList } = await import("../lib/generate.mjs");
        for (const line of packList(findRoot())) out(line);
        return 0;
      }
      if (sub === "add") {
        const flags = flagsOf(["--yes", "--update"]);
        if (!flags || names.length !== 1) {
          err("usage: pack add <name> [--yes] [--update]");
          return 2;
        }
        const { packAdd } = await import("../lib/generate.mjs");
        const res = packAdd(findRoot(), names[0], {
          yes: flags.includes("--yes"), update: flags.includes("--update"),
          preview: (lines) => writeFileSync(1, lines.join("\n") + "\n"),
        });
        for (const line of res.out) out(line);
        for (const line of res.err) err(line);
        return res.code;
      }
      if (sub !== "show" || given.length !== 1 || given[0].startsWith("-")) {
        err("usage: pack show <path> | pack add <name> [--yes] [--update] | pack list");
        return 2;
      }
      const pack = readPack(given[0]);
      if (!pack.ok) {
        err(`✗ ${safe(given[0], 500)} is not a valid skill pack:`);
        for (const p of pack.problems) err(`  - ${p}`);
        return 1;
      }
      for (const line of packShowLines(pack, given[0])) out(line);
      return 0;
    }
    case "detect":
      out(JSON.stringify(detectProject(process.cwd()), null, 2));
      return 0;
    case "companions": {
      const given = argv.slice(1);
      if (given.some((a) => a !== "--json")) {
        err("usage: companions [--json]");
        return 2;
      }
      const results = detectCompanions(findRoot());
      if (given.length) out(JSON.stringify(companionsJson(results), null, 2));
      else for (const line of formatCompanions(results)) out(line);
      return 0;
    }
    case "config": {
      if (argv.length !== 2 || sub !== "--check") {
        err("usage: config --check");
        return 2;
      }
      const root = findRoot();
      let raw;
      try {
        raw = JSON.parse(readFileSync(join(root, CONFIG_FILE), "utf8"));
      } catch {
        err(`✗ ${CONFIG_FILE} is not valid JSON`);
        return 1;
      }
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        err(`✗ ${CONFIG_FILE} is not a JSON object`);
        return 1;
      }
      const errors = validateConfig(raw);
      if (!errors.length) {
        const envBad = laneEnvProblem(root, raw.workflow?.laneEnv, resolveConfig(raw));
        if (envBad) errors.push(envBad);
      }
      for (const e of errors) err(`✗ ${e}`);
      if (!errors.length) for (const key of resolveConfig(raw).workflow.sizesLegacy) out(legacySizeLine(key));
      if (!errors.length) out(`✓ ${CONFIG_FILE} is valid`);
      return errors.length ? 1 : 0;
    }
    case "version":
      out(readFileSync(new URL("../VERSION", import.meta.url), "utf8").trim());
      return 0;
    default:
      err("usage: saf task <…> | hook <…> | docs-check | spec-matrix | check-secrets | measure | doctor | setup | choices | pack show | pack add | pack list | detect | companions | config --check | version");
      return 2;
  }
}

const refusesWith2 = argv[0] === "task" && ["prerun", "diff", "release", "lint", "privacy"].includes(argv[1]); // privacy: exit 1 means a finding, a file not read or git could not list the files · lint: exit 1 means a card has an error · prerun: exit 1 means "some command passes" · diff: exit 1 means a git call failed · release: exit 1 means a guard failed

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    err(`✗ ${e instanceof Error ? e.message : String(e)}`);
    if (!(e instanceof TaskError) && !(e instanceof ConfigError) && e instanceof Error && e.stack) err(e.stack.split("\n").slice(1, 4).join("\n"));
    process.exitCode = e instanceof StartIncomplete || e instanceof MergeStop ? e.exitCode : refusesWith2 && (e instanceof TaskError || e instanceof ConfigError) ? 2 : 1;
  },
);
