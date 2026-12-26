import type { MaintenanceStatus } from "@checkstack/maintenance-common";
import {
  formatClockTime,
  formatZonedMonthDay,
  getDisplayIntlZone,
  startOfZonedDay,
} from "@checkstack/ui";

/**
 * Pure helpers for the Maintenance index (the one page that lists maintenance
 * windows for everyone and adds the management controls for those who may
 * manage).
 */

/** Keep only windows that affect the given system (all when none given). */
export function filterBySystem<T extends { systemIds: string[] }>({
  items,
  systemId,
}: {
  items: readonly T[];
  systemId: string | undefined;
}): T[] {
  if (!systemId) return [...items];
  return items.filter((item) => item.systemIds.includes(systemId));
}

/**
 * A window's time range on one line: "May 3, 2:00 PM to 4:30 PM" when it starts and
 * ends on the same day, "May 3, 10:00 PM to May 4, 2:00 AM" otherwise. In the display
 * time zone, in the viewer's own clock style.
 */
export function formatWindowRange({
  startAt,
  endAt,
}: {
  startAt: string | number | Date;
  endAt: string | number | Date;
}): string {
  const start = new Date(startAt);
  const end = new Date(endAt);
  const zone = getDisplayIntlZone();
  const sameDay =
    startOfZonedDay({ t: start.getTime(), zone }) === startOfZonedDay({ t: end.getTime(), zone });
  const endClock = formatClockTime({ value: end });
  const endLabel = sameDay
    ? endClock
    : `${formatZonedMonthDay({ t: end.getTime(), zone })}, ${endClock}`;
  return `${formatZonedMonthDay({ t: start.getTime(), zone })}, ${formatClockTime({ value: start })} to ${endLabel}`;
}

/** Position in the list: what runs, what comes, what is over. */
const LIST_GROUP: Record<MaintenanceStatus, number> = {
  in_progress: 0,
  scheduled: 1,
  completed: 2,
  cancelled: 2,
};

/** Running windows first (the one that ends soonest), then the next to start, then the last to end. */
export function byNextUp<
  T extends { status: MaintenanceStatus; startAt: Date | string; endAt: Date | string },
>({ items }: { items: readonly T[] }): T[] {
  const time = (value: Date | string) => new Date(value).getTime();
  return items.toSorted((a, b) => {
    const group = LIST_GROUP[a.status];
    if (group !== LIST_GROUP[b.status]) return group - LIST_GROUP[b.status];
    if (group === 0) return time(a.endAt) - time(b.endAt);
    return group === 1 ? time(a.startAt) - time(b.startAt) : time(b.endAt) - time(a.endAt);
  });
}
