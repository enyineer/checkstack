import { currentRatePerMinute } from "@checkstack/telemetry-common";

/**
 * How many values a metric stream receives per minute NOW. The stream list and
 * the stream page both read the rate here, so they never disagree. A stream
 * that went quiet counts 0, not the last rate it had.
 */
export function currentValuesPerMinute({
  activity,
  now,
}: {
  activity:
    | { approxDatapointsPerMinute: number; lastReceivedAt: Date | string | null }
    | null
    | undefined;
  now?: number;
}): number {
  return currentRatePerMinute({
    rate: activity?.approxDatapointsPerMinute,
    lastReceivedAt: activity?.lastReceivedAt,
    now,
  });
}
