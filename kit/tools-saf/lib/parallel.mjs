import { LANE_CEILING, LOCAL_CONFIG_FILE, codeCap, roleTable } from "./config.mjs";
import { globToRegExp, preparePattern, touchOverlaps } from "./glob.mjs";
import { activeCards, activeMilestones, activeSideCards, alwaysAllowed, budgetAsk, cardStatus, isSideCard, nextCards, ownerWait, sideLaneMax, sideTracks, sliceAsk, unmetDepends } from "./plan.mjs";
import { cardHeld } from "./reviews.mjs";
import { liveOrderProblems } from "./orders.mjs";

/**
 * Which cards may run at the same time. Pure functions — no disk access.
 * Rules: no touch overlap with a card already picked or in progress · per-lane caps · "solo" paths
 * (e.g. migrations) run alone in the code lane. When unsure → overlap (the safe mistake).
 * Side lanes: cards of the active milestones are walked first, then side cards — so side cards only get capacity the
 * active milestones leave free, and at most workflow.sideLanes.max of them run at once.
 */

/** Spec self-driving rule 4: limits of the `/saf loop` route — `failStreak` failed verifies or review rounds in a row stop it. */
export const LOOP_LIMITS = { failStreak: 3 };

export const LANE_NAME = { code: "code lane", main: "main-folder lane" };

/** Lane of a card: its role's lane · with worktree lanes turned off every card works in the main folder. */
export function laneOf(plan, card) {
  if (!plan.config.workflow.worktrees || codeCap(plan.config) < 1) return "main";
  const role = roleTable(plan.config).find((r) => r.name === card.role);
  return role?.lane ?? "code";
}

/** Lane a card in progress really holds: a lane worktree (evidence lane number) or the main folder. */
export const heldLane = (plan, card) => (plan.evidence.get(card.id)?.lane ? "code" : "main");

/** Patterns that count for overlap: drop the files that never count as touched and the shared append-only ones. */
function comparable(plan, card, patterns) {
  const ignored = [...alwaysAllowed(plan.config), ...(plan.config.workflow.sharedAppend ?? []), card.file].map((g) => globToRegExp(g));
  return patterns.filter((p) => {
    const xs = preparePattern(p);
    return !xs || !xs.every((x) => ignored.some((re) => re.test(x)));
  });
}

/** Touch patterns that count for overlap. */
export const comparableTouch = (plan, card) => comparable(plan, card, card.touch);

/**
 * Spec multi-milestone rule 5: how two cards collide — `touch` pairs (touch against touch) and `dont` pairs (the touch of
 * one against the dont_touch of the other, both directions), all with the same comparable filter.
 */
export function cardClash(plan, a, b) {
  const dont = (x, y) => touchOverlaps(comparableTouch(plan, x), comparable(plan, y, y.dontTouch ?? []));
  return { touch: touchOverlaps(comparableTouch(plan, a), comparableTouch(plan, b)), dont: [...dont(a, b), ...dont(b, a)] };
}

const isSolo = (plan, card) => {
  const solo = plan.config.workflow.solo ?? [];
  return solo.length > 0 && touchOverlaps(comparableTouch(plan, card), solo).length > 0;
};

/**
 * Spec multi-milestone rule 4: the cards of every active milestone as a round robin, so every milestone gets a lane
 * before any gets a second. A card's rank is the number of cards of its milestone that already hold a lane (in
 * progress, or failed) plus the startable cards before it in that milestone; lower ranks first, ties in milestone
 * order. A card that cannot start yet takes the rank of the next startable one. With one active milestone the order is
 * that milestone's own.
 */
export function roundRobin(plan, milestones) {
  const held = activeCards(plan);
  const rows = milestones.flatMap((m, mi) => {
    let rank = held.filter((c) => c.milestone === m.id).length;
    return m.cards.map((id, pos) => {
      const row = { id, rank, mi, pos };
      if (nextCards(plan, { cards: [id] }).length) rank++;
      return row;
    });
  });
  return rows.sort((a, b) => a.rank - b.rank || a.mi - b.mi || a.pos - b.pos).map((r) => r.id);
}

/**
 * Walk order: with a milestone given, its cards; without one, every active milestone as a round robin (rule 4).
 * Then side cards of planned milestones (each in `cards` order).
 */
export const walkOrder = (plan, m) => [...new Set([...(m ? m.cards : roundRobin(plan, activeMilestones(plan))), ...sideTracks(plan).flatMap((t) => t.cards)])];

/** Ids in a result that are side cards (in order, no repeats). */
export const sideIds = (plan, ids) => [...new Set(ids.filter((id) => isSideCard(plan, id)))];

export const startableCards = (plan, m) => nextCards(plan, { ...m, cards: walkOrder(plan, m) }, Infinity);

/** Rules 9-10: the cards of the walk that could start but wait for the owner — `[{ id, reason }]`, reason `waits for the owner: <rule>`. */
/** `m` given → that milestone's walk, else every active milestone's (rule 4). */
export function ownerWaiting(plan, m, opts) {
  return walkOrder(plan, m)
    .filter((id) => cardStatus(plan, id) === "todo" && !unmetDepends(plan, id).length && plan.cards.has(id))
    .flatMap((id) => {
      const rule = ownerWait(plan, plan.cards.get(id), opts);
      return rule ? [{ id, reason: `waits for the owner: ${rule}` }] : [];
    });
}

const pairText = (pairs) => pairs.map(([x, y]) => `${x} ↔ ${y}`).join(", ");

/**
 * The pick: `m` given → that milestone's cards, else every active milestone (rule 4).
 * `room` (machine-capacity rules 2-4, from `laneRoom`) counts only when `lanes.code` is "auto": the code cap is then min(LANE_CEILING, room);
 * with no room given the cap is LANE_CEILING. An integer cap ignores it.
 */
export function pickParallel(plan, m, room) {
  const auto = plan.config.workflow.lanes.code === "auto";
  const roomCap = auto && room ? Math.min(LANE_CEILING, room.room) : undefined;
  const caps = { code: plan.config.workflow.worktrees ? roomCap ?? codeCap(plan.config) : 0, main: plan.config.workflow.lanes.main };
  const roomWhy = roomCap !== undefined && room.limit ? ` — machine room: ${room.limit.resource} ${room.limit.value}${room.unread?.length ? `, could not read ${room.unread.join(", ")}` : ""}` : "";
  const active = activeCards(plan);
  const parallel = { code: [], main: [] };
  if (plan.issues.length) {
    return { parallel, active: active.map((c) => c.id), skipped: [], side: [], free: { code: 0, main: 0 }, capHeld: [], watch: [], blocked: `the plan has ${plan.issues.length} problem(s) — no parallel set until fixed (task:state --check)` };
  }
  const skipped = [];
  const used = { code: 0, main: 0 };
  for (const c of active.filter((x) => !x.watch)) used[heldLane(plan, c)]++; // spec self-driving rule 2: a watch card holds no lane
  const holders = [...active];
  let soloHolder = active.find((c) => isSolo(plan, c))?.id;
  const solo = (plan.config.workflow.solo ?? []).join(", ");
  let sideUsed = activeSideCards(plan).filter((c) => !c.watch).length;
  const capHeld = [];
  const watch = active.filter((c) => c.watch).map((c) => c.id);
  const sideMax = sideLaneMax(plan);
  const local = plan.config.workflow.localKeys ?? [];
  const here = (key) => (local.includes(key) ? ` (this machine: ${LOCAL_CONFIG_FILE})` : "");

  for (const id of walkOrder(plan, m)) {
    const card = plan.cards.get(id);
    if (!card || cardStatus(plan, id) !== "todo") continue;
    const wait = unmetDepends(plan, id);
    if (wait.length) {
      skipped.push({ id, reason: `waits for ${wait.join(", ")}` });
      continue;
    }
    const owner = ownerWait(plan, card);
    if (owner) {
      skipped.push({ id, reason: `waits for the owner: ${owner}` });
      continue;
    }
    const clash = holders.map((h) => ({ h, ...cardClash(plan, card, h) })).find((x) => x.touch.length || x.dont.length);
    if (clash) {
      const what = clash.touch.length ? "touch overlaps" : "touch overlaps dont_touch of";
      skipped.push({ id, reason: `${what} ${clash.h.id}${active.includes(clash.h) ? " (in progress)" : ""} at ${pairText(clash.touch.length ? clash.touch : clash.dont)}` });
      continue;
    }
    if (card.watch) {
      // rule 2: no lane, no cap — the card works in the main folder beside a main-folder card
      watch.push(id);
      holders.push(card);
      continue;
    }
    if (card.repo && card.repo !== ".") {
      // submodule cards run in the main folder, one per submodule
      const busy = holders.find((h) => h.repo === card.repo);
      if (busy) {
        skipped.push({ id, reason: `submodule ${card.repo} already has ${busy.id}` });
        continue;
      }
    }
    const lane = card.repo && card.repo !== "." ? "main" : laneOf(plan, card);
    const isSoloCard = isSolo(plan, card);
    if (lane === "code" && soloHolder) {
      skipped.push({ id, reason: `${soloHolder} runs alone (${solo}) — the code lane takes no other card` });
      continue;
    }
    if (isSoloCard && used.code > 0) {
      skipped.push({ id, reason: `runs alone (${solo}) but the code lane already has a card` });
      continue;
    }
    if (used[lane] >= caps[lane]) {
      capHeld.push(id);
      skipped.push({ id, reason: `${LANE_NAME[lane]} is full (${caps[lane]} card(s), counting cards in progress${lane === "code" ? roomWhy : ""})${lane === "code" ? here("workflow.lanes.code") : ""}` });
      continue;
    }
    const side = isSideCard(plan, id);
    if (side && sideUsed >= sideMax) {
      capHeld.push(id);
      skipped.push({ id, reason: `side lanes are full (${sideMax} side card(s) at a time, counting cards in progress)${here("workflow.sideLanes.max")}` });
      continue;
    }
    if (side) sideUsed++;
    parallel[lane].push(id);
    used[lane]++;
    holders.push(card);
    if (isSoloCard) soloHolder = id;
  }
  const ids = [...parallel.code, ...parallel.main, ...watch, ...active.map((c) => c.id), ...skipped.map((x) => x.id)];
  // rule 1: lanes still free after the picks — a solo card holds the whole code lane, and when only side cards are left to start, the side cap bounds what is free
  const free = { code: soloHolder ? 0 : Math.max(0, caps.code - used.code), main: Math.max(0, caps.main - used.main) };
  const onlySide = !walkOrder(plan, m).some((id) => cardStatus(plan, id) === "todo" && !isSideCard(plan, id) && !plan.cards.get(id)?.watch && !parallel.code.includes(id) && !parallel.main.includes(id));
  if (onlySide) {
    const sideFree = Math.max(0, sideMax - sideUsed);
    free.code = Math.min(free.code, sideFree);
    free.main = Math.min(free.main, sideFree);
  }
  return { parallel, active: active.map((c) => c.id), skipped, side: sideIds(plan, ids), free, capHeld, watch };
}

/**
 * Spec self-driving rules 4-5: why the loop must report to the owner instead of dispatching, or null. Only what the plan files can show:
 * plan issues · a card waiting for the owner · a held review · a startable card `task:start` would refuse (live card without an order,
 * budget ask, slice ask). Verify and merge streaks are the session's to count.
 */
export function loopStop(plan) {
  if (plan.issues.length) return `the plan has ${plan.issues.length} problem(s)`;
  // A discovery hold stays local; pickParallel still filters it out of loop dispatch.
  const owner = ownerWaiting(plan, undefined, { discovery: false });
  if (owner.length) return `${owner[0].id} ${owner[0].reason}`;
  const held = [...plan.cards.keys()].find((id) => cardHeld(plan, id));
  if (held) return `${held} is held after failed review rounds`;
  for (const id of startableCards(plan)) {
    const card = plan.cards.get(id);
    if (card && (liveOrderProblems(card, plan.orders?.orders ?? []).length || (card.added && budgetAsk(plan, card.milestone)) || sliceAsk(plan, card.milestone))) return `${id} cannot start without the owner`;
  }
  return null;
}

/** Rule 5: the cards the Stop hook may name — the picks of `pickParallel`, and none while `loopStop` holds. */
export function loopDispatch(plan, room) {
  if (loopStop(plan)) return [];
  const r = pickParallel(plan, undefined, room);
  return [...r.parallel.code, ...r.parallel.main];
}
