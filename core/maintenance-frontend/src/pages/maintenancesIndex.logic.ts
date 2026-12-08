import { format } from "date-fns";

/**
 * Pure helpers for the Maintenance index (the one page that lists maintenance
 * windows for everyone and adds the management controls for those who may
 * manage).
 */

/**
 * The system an index link narrows to. `?system=` is the canonical param;
 * `?systemId=` is what the old management URL and the system page's
 * "Schedule maintenance" link sent, so both are accepted.
 */
export function systemFilterFromSearch({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): string | undefined {
  return (
    searchParams.get("system") ?? searchParams.get("systemId") ?? undefined
  );
}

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
 * A window's time range on one line: "May 3, 14:00 - 16:30" when it starts and
 * ends on the same day, "May 3, 22:00 - May 4, 02:00" otherwise. Local time.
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
  return `${format(start, "MMM d, HH:mm")} - ${format(
    end,
    sameDay ? "HH:mm" : "MMM d, HH:mm",
  )}`;
}
