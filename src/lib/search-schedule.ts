/** When the next automatic job search happens (story 23). Pure, so the wording is easy to test. */

/** The scheduled search runs when the last one finished at least this long ago. */
export const SEARCH_EVERY_HOURS = 12;

export type NextSearch =
  | { kind: "needs-setup" }
  | { kind: "soon" }
  | { kind: "after"; at: Date };

/**
 * The worker runs hourly and queues a search once the last one is 12 hours old, so the
 * time shown is "after" that, not exact. With no run yet (or one that is overdue) it is "soon".
 */
export function nextSearch(input: { boards: number; hasTitles: boolean; lastFinishedAt: string | null }, now = new Date()): NextSearch {
  if (input.boards === 0 || !input.hasTitles) return { kind: "needs-setup" };
  if (!input.lastFinishedAt) return { kind: "soon" };
  const at = new Date(new Date(input.lastFinishedAt).getTime() + SEARCH_EVERY_HOURS * 3600_000);
  return at.getTime() <= now.getTime() ? { kind: "soon" } : { kind: "after", at };
}
