/**
 * How old a job or an event may be and still be worth acting on, in seconds from
 * when it was due (an event: from when it happened). `"never"`: it is always
 * run, however late.
 *
 * Jobs wait in the queue while no instance runs. When the platform starts again
 * after days, or after an upgrade finds what an old release left behind, they
 * are all delivered at once.
 */
export type StaleAfter = number | "never";

/**
 * The limit for everything that leaves the platform or starts something:
 * notifications, pages, webhooks, automations. One hour: longer than a restart
 * or an upgrade takes, short enough that nobody is told about yesterday.
 */
export const OUTWARD_STALE_AFTER_SECONDS = 60 * 60;

/** What a consumer returns for work it left undone because it was too old. */
export type WorkOutcome = void | "stale";

export function isStale({
  since,
  staleAfterSeconds,
  now = new Date(),
}: {
  since: Date;
  staleAfterSeconds: StaleAfter;
  now?: Date;
}): boolean {
  if (staleAfterSeconds === "never") return false;
  return now.getTime() - since.getTime() > staleAfterSeconds * 1000;
}
