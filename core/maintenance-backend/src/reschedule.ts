import type {
  MaintenanceStatus,
  MaintenanceUpdateEditSnapshot,
} from "@checkstack/maintenance-common";

/** The planned times of a window. */
interface WindowTimes {
  startAt: Date;
  endAt: Date;
}

/**
 * The time an automatic start or end is recorded with: the planned time, but
 * never before what the timeline already says. A window that was reopened after
 * its start passed starts when it was reopened; dating it back to the planned
 * start would leave an older status as the latest entry of a running window.
 */
export function automaticTransitionTime({
  plannedAt,
  rescheduledAt,
  latestStatusEntryAt,
}: {
  plannedAt: Date;
  rescheduledAt: Date | null;
  latestStatusEntryAt: Date | undefined;
}): Date {
  // One millisecond later, because entries of the same moment have no order.
  const after = [rescheduledAt, latestStatusEntryAt].map((time) =>
    time ? time.getTime() + 1 : 0,
  );
  return new Date(Math.max(plannedAt.getTime(), ...after));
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

/** A timeline entry that sets a status. */
interface StatusEntry {
  id: string;
  statusChange: MaintenanceStatus;
  createdAt: Date;
  /** Earlier versions of the entry, oldest first. */
  editHistory: readonly Pick<MaintenanceUpdateEditSnapshot, "createdAt">[];
}

/**
 * The status a timeline gives its window: that of the latest entry. Undefined
 * when no entry sets one.
 *
 * Entries from before `rescheduledAt` belong to the earlier schedule and do not
 * count; without a later one the window is `scheduled`. An entry that was
 * recorded after the reschedule belongs to the new schedule even when its time
 * was corrected to an earlier moment: it then counts from the reschedule on.
 */
export function statusFromTimeline({
  entries,
  rescheduledAt,
}: {
  entries: readonly StatusEntry[];
  rescheduledAt: Date | null;
}): MaintenanceStatus | undefined {
  const start = rescheduledAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const latest = entries
    .map((entry) => {
      const [original] = entry.editHistory;
      const shownAt = entry.createdAt.getTime();
      return {
        ...entry,
        shownAt,
        recordedAt: original ? Date.parse(original.createdAt) : shownAt,
      };
    })
    .filter((entry) => Math.max(entry.shownAt, entry.recordedAt) >= start)
    .toSorted(
      (a, b) =>
        Math.max(b.shownAt, start) - Math.max(a.shownAt, start) ||
        b.recordedAt - a.recordedAt ||
        (a.id < b.id ? 1 : -1),
    )
    .at(0);
  return latest?.statusChange ?? (rescheduledAt ? "scheduled" : undefined);
}
