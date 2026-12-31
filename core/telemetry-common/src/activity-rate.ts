/**
 * A stream's stored rate estimate is only rewritten when data arrives, so a
 * stream that went quiet keeps its last (high) rate forever. How long after
 * the last delivery the stored rate still counts as the current rate.
 */
export const RATE_FRESHNESS_MS = 2 * 60 * 1000;

/**
 * The rate to show for a stream NOW: the stored estimate while data is still
 * arriving, 0 once the stream has been silent past {@link RATE_FRESHNESS_MS}
 * (or never received anything).
 */
export function currentRatePerMinute({
  rate,
  lastReceivedAt,
  now = Date.now(),
}: {
  rate: number | null | undefined;
  lastReceivedAt: Date | string | null | undefined;
  now?: number;
}): number {
  if (!rate || !lastReceivedAt) return 0;
  const last = new Date(lastReceivedAt).getTime();
  if (!Number.isFinite(last) || now - last > RATE_FRESHNESS_MS) return 0;
  return rate;
}
