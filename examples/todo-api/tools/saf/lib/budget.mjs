/**
 * Card budget — docs/specs/owner-progress.md rules 1-6 (D-023). Pure: reads a loaded plan and its approvals, writes nothing.
 * The numbers and the reasons are data here; plan.mjs, task.mjs and report.mjs only ask.
 */

/** Why a card was added after the owner's Go (card field `added`): id → one-line meaning. */
export const ADDED_REASONS = {
  "review-bounce": "a review found work the card could not hold",
  fix: "a fault found after a card passed",
  scope: "new scope the owner asked for",
  "self-fix": "a friction self-fix card",
  split: "a card split after the hard stop",
  cleanup: "the end-of-milestone review-backlog card",
};

/** When the owner is asked again: at least `minStep` added cards, or `share` of the budget, whichever is more (D-023 (b)). */
export const BUDGET_LIMITS = { minStep: 2, share: 0.2 };

/** Added cards since the owner's last answer that make the ask due, for a budget of `n` cards. */
export const askStep = (n) => Math.max(BUDGET_LIMITS.minStep, Math.ceil(BUDGET_LIMITS.share * n));

/**
 * The numbers of one milestone → { budget, planned, added, byReason: [{ reason, count }], seen, due }, or null for an unknown id.
 * `approvals` is `{ targets: Map<target, records> }` (default: the plan's own). `seen` = `seen` of the newest `budget` record (0 when none).
 * A milestone without `budget` has `budget: null` and is never due.
 */
export function budgetOf(plan, mid, approvals = plan.approvals) {
  const m = plan.milestones.find((x) => x.id === mid);
  if (!m) return null;
  const counts = new Map();
  let added = 0;
  for (const id of m.cards) {
    const reason = plan.cards.get(id)?.added;
    if (!reason) continue;
    added += 1;
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const byReason = Object.keys(ADDED_REASONS).filter((r) => counts.has(r)).map((reason) => ({ reason, count: counts.get(reason) }));
  const last = (approvals?.targets?.get(mid) ?? []).filter((r) => r.kind === "budget").at(-1);
  const seen = Number.isInteger(last?.seen) && last.seen > 0 ? last.seen : 0;
  const budget = m.budget ?? null;
  return { budget, planned: m.cards.length - added, added, byReason, seen, due: budget !== null && added >= seen + askStep(budget) };
}
