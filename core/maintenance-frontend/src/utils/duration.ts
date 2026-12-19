import { formatDuration } from "@checkstack/common";
/**
 * Pure, DOM-free helpers for the maintenance window-duration heroes.
 *
 * The premium list rows and the detail card lead with a number-led duration
 * figure ("2h 30m", "3d 4h", a live "time remaining" readout). These helpers
 * keep the formatting branches testable without rendering a component.
 */


/**
 * Format a span of milliseconds as a compact, human window length using at
 * most the two most significant non-zero units (days, hours, minutes). A
 * sub-minute span renders as "<1m"; a non-positive span renders as "0m".
 * Delegates to the shared `formatDuration` (compact style).
 *
 * Examples: 90 minutes -> "1h 30m", 26 hours -> "1d 2h", 45 seconds -> "<1m".
 */
export function formatWindowDuration(ms: number): string {
  const length = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return formatDuration({ ms: length, style: "compact", smallest: "min" });
}

/**
 * Compute the millisecond length of a window from its ISO/string/Date bounds.
 * Returns 0 when either bound is unparseable so callers always get a finite,
 * non-negative span.
 */
export function windowLengthMs({
  startAt,
  endAt,
}: {
  startAt: string | number | Date;
  endAt: string | number | Date;
}): number {
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return 0;
  }
  return Math.max(0, end - start);
}
