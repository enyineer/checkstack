import type { BucketGrain } from "@checkstack/tracestream-common";

/**
 * Above this window width, default a `getOpBuckets` read to the HOUR tier
 * (minute detail is too dense). Tracestream's default `minuteRetentionHours` is
 * 48, so a window up to 48h is served from the minute tier and anything wider
 * falls back to the pre-rolled hourly tier.
 */
export const MINUTE_TIER_MAX_MS = 48 * 3_600_000;

/**
 * How much of a window may lie before the rollup boundary at minute grain. "The
 * last 48 hours" with 48 hours of minutes starts a few moments before it.
 */
const ROLLUP_BOUNDARY_SLACK_MS = 10 * 60_000;

/**
 * Choose the grain of an op-bucket read: the wanted one, otherwise minute for
 * windows up to {@link MINUTE_TIER_MAX_MS} and hour beyond it. Pure.
 *
 * Minutes before `boundary` are gone, only their hours are left. A window that
 * reaches back further is answered in hours, whatever was wanted: the caller
 * draws the grain the answer names.
 */
export function resolveGrain({
  from,
  to,
  explicit,
  boundary,
}: {
  from: Date;
  to: Date;
  explicit?: BucketGrain;
  boundary: Date;
}): BucketGrain {
  if (from.getTime() < boundary.getTime() - ROLLUP_BOUNDARY_SLACK_MS) return "hour";
  if (explicit) return explicit;
  return to.getTime() - from.getTime() <= MINUTE_TIER_MAX_MS ? "minute" : "hour";
}
