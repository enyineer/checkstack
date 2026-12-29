import type { MaintenanceStatus } from "@checkstack/maintenance-common";

/** The planned times of a window. */
interface WindowTimes {
  startAt: Date;
  endAt: Date;
}

/**
 * Whether new times put a window back to `scheduled`:
 *
 * - a running window that now starts later has not started any more, so it must
 *   stop holding back alerts until its new start;
 * - a completed window that now starts or ends later than this moment has work
 *   left to do, so it must run again.
 *
 * Only a time that really changed counts: an editor sends both times with every
 * save, and a window somebody started early keeps running through a new title.
 * A canceled window stays canceled.
 */
export function isPutBackToScheduled({
  status,
  previous,
  next,
  now,
}: {
  /** The STORED status. */
  status: MaintenanceStatus;
  previous: WindowTimes;
  next: WindowTimes;
  now: Date;
}): boolean {
  const changed = (time: keyof WindowTimes) =>
    next[time].getTime() !== previous[time].getTime();
  if (next.endAt <= now) return false;
  const startsLater = changed("startAt") && next.startAt > now;
  if (status === "in_progress") return startsLater;
  if (status === "completed") return startsLater || changed("endAt");
  return false;
}
