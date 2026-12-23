import { formatDuration, requiredMessage } from "@checkstack/common";
import {
  HEARTBEAT_INTERVAL_MS,
  OfflineThresholdMsSchema,
  SatelliteNameSchema,
  SatelliteRegionSchema,
} from "@checkstack/satellite-common";

/**
 * Quick picks of the satellite editor's offline tolerance (a `DurationInput`
 * stored in milliseconds). The value is a judgement about how flaky a link
 * is, so the presets are in minutes and hours; any value in bounds is allowed.
 */
export const OFFLINE_THRESHOLD_PRESETS = ["2m", "5m", "15m", "1h", "6h", "24h"] as const;

/** The bounds of `OfflineThresholdMsSchema`, as duration literals for the input. */
export const OFFLINE_THRESHOLD_MIN = `${HEARTBEAT_INTERVAL_MS / 1000}s`;
export const OFFLINE_THRESHOLD_MAX = "24h";


/** The fields of the satellite dialogs that can carry an inline error. */
export interface SatelliteFormErrors {
  name?: string;
  region?: string;
  offlineThreshold?: string;
}

/**
 * Inline errors of the create / edit satellite dialogs, checked against the
 * SAME schemas the contract (and so the AI dry run) validates with.
 * `threshold` (edit only): the platform default, or an override whose value
 * may still be empty.
 */
export function deriveSatelliteFormErrors({
  name,
  region,
  threshold,
}: {
  name: string;
  region: string;
  threshold?: { useDefault: true } | { useDefault: false; ms: number | undefined };
}): SatelliteFormErrors {
  const errors: SatelliteFormErrors = {};
  const nameCheck = SatelliteNameSchema.safeParse(name.trim());
  if (name.trim() === "") errors.name = requiredMessage({ field: "name" });
  else if (!nameCheck.success) errors.name = "Use at most 200 characters.";
  const regionCheck = SatelliteRegionSchema.safeParse(region.trim());
  if (region.trim() === "") errors.region = "Enter a region, like eu-west-1.";
  else if (!regionCheck.success) errors.region = "Use at most 200 characters.";
  if (threshold && !threshold.useDefault && threshold.ms === undefined) {
    errors.offlineThreshold = "Enter how long to wait, or use the default.";
  } else if (threshold && !threshold.useDefault) {
    const check = OfflineThresholdMsSchema.safeParse(threshold.ms);
    if (!check.success) {
      errors.offlineThreshold = `Choose between ${formatDuration({ ms: HEARTBEAT_INTERVAL_MS })} and 24 hours.`;
    }
  }
  return errors;
}

export function hasSatelliteFormErrors(errors: SatelliteFormErrors): boolean {
  return Object.keys(errors).length > 0;
}
