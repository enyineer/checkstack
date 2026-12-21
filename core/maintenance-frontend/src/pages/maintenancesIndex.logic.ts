import { format } from "date-fns";
import { formatClock } from "../utils/clock";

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
 * A window's time range on one line: "May 3, 2:00 PM - 4:30 PM" when it starts and
 * ends on the same day, "May 3, 10:00 PM - May 4, 2:00 AM" otherwise. Local time,
 * in the viewer's own clock style.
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
  const sameDay = format(start, "yyyy-MM-dd") === format(end, "yyyy-MM-dd");
  const endLabel = sameDay
    ? formatClock(end)
    : `${format(end, "MMM d")}, ${formatClock(end)}`;
  return `${format(start, "MMM d")}, ${formatClock(start)} - ${endLabel}`;
}
