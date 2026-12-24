import { readinessText, type SatelliteStrategyReadinessMap } from "@checkstack/satellite-common";
import {
  MAX_RECOVERY_SECONDS,
  MIN_RECOVERY_SECONDS,
  healthCheckRecoveryMs,
} from "@checkstack/healthcheck-common";
import type { RetentionConfig, StateThresholds } from "@checkstack/healthcheck-common";

/**
 * Pure helpers of the per-system setting editors (thresholds, recovery,
 * retention), shared by "For all systems" and the per-system sheet.
 */

/** Why a run count is outside the threshold schema's bounds, or `undefined`. */
export function runCountError({
  value,
  min,
  max,
}: {
  value: number;
  min: number;
  max?: number;
}): string | undefined {
  if (value < min) return `Must be at least ${min}.`;
  if (max !== undefined && value > max) return `Must be at most ${max}.`;
  return undefined;
}

/** Whether a threshold configuration's run counts are all inside the schema bounds. */
export function thresholdCountsValid({ thresholds }: { thresholds: StateThresholds }): boolean {
  const failures = [thresholds.degraded.minFailureCount, thresholds.unhealthy.minFailureCount];
  const max = thresholds.mode === "window" ? thresholds.windowSize : undefined;
  if (failures.some((value) => runCountError({ value, min: 1, ...(max === undefined ? {} : { max }) }) !== undefined)) {
    return false;
  }
  return thresholds.mode !== "window" || runCountError({ value: thresholds.windowSize, min: 3, max: 100 }) === undefined;
}

/** A recovery time as stored: whole seconds, clamped to 1 minute .. 24 hours. */
export function clampRecoverySeconds({ seconds }: { seconds: number }): number {
  return Math.min(MAX_RECOVERY_SECONDS, Math.max(MIN_RECOVERY_SECONDS, Math.round(seconds)));
}

/** What Automatic resolves to for a check running every `intervalSeconds`. */
export function describeAutomaticRecovery({
  intervalSeconds,
}: {
  intervalSeconds: number;
}): { seconds: number; label: string } {
  const seconds = healthCheckRecoveryMs({ recoverySeconds: null, intervalSeconds }) / 1000;
  const minutes = Math.round((seconds / 60) * 10) / 10;
  return { seconds, label: `${minutes} min for this check` };
}

const RETENTION_BOUNDS = {
  rawRetentionDays: { min: 1, max: 30 },
  hourlyRetentionDays: { min: 7, max: 90 },
  dailyRetentionDays: { min: 30, max: 1095 },
} as const;

export type RetentionTierField = keyof typeof RETENTION_BOUNDS;

/** The schema bounds of one retention tier, in days. */
export function retentionBounds(field: RetentionTierField): { min: number; max: number } {
  return RETENTION_BOUNDS[field];
}

/**
 * Set one retention tier and keep the tiers ordered (raw < hourly < daily)
 * and inside the schema bounds by moving the OTHER tiers, so the editor never
 * shows a "must increase" error: raising raw above hourly lifts hourly (and
 * daily), lowering daily below hourly lowers hourly (and raw).
 */
export function clampRetention({
  value,
  field,
  days,
}: {
  value: RetentionConfig;
  field: RetentionTierField;
  days: number;
}): RetentionConfig {
  const bound = (key: RetentionTierField, n: number) =>
    Math.min(RETENTION_BOUNDS[key].max, Math.max(RETENTION_BOUNDS[key].min, Math.round(n)));
  const next: RetentionConfig = { ...value, [field]: bound(field, days) };
  if (field === "rawRetentionDays") {
    if (next.hourlyRetentionDays <= next.rawRetentionDays) {
      next.hourlyRetentionDays = bound("hourlyRetentionDays", next.rawRetentionDays + 1);
    }
    if (next.dailyRetentionDays <= next.hourlyRetentionDays) {
      next.dailyRetentionDays = bound("dailyRetentionDays", next.hourlyRetentionDays + 1);
    }
  } else if (field === "hourlyRetentionDays") {
    if (next.rawRetentionDays >= next.hourlyRetentionDays) {
      next.rawRetentionDays = bound("rawRetentionDays", next.hourlyRetentionDays - 1);
    }
    if (next.dailyRetentionDays <= next.hourlyRetentionDays) {
      next.dailyRetentionDays = bound("dailyRetentionDays", next.hourlyRetentionDays + 1);
    }
  } else {
    if (next.hourlyRetentionDays >= next.dailyRetentionDays) {
      next.hourlyRetentionDays = bound("hourlyRetentionDays", next.dailyRetentionDays - 1);
    }
    if (next.rawRetentionDays >= next.hourlyRetentionDays) {
      next.rawRetentionDays = bound("rawRetentionDays", next.hourlyRetentionDays - 1);
    }
  }
  return next;
}

/** "3 failed runs in a row, about 3 min" for one threshold count. */
export function describeRunCount({
  runs,
  intervalSeconds,
  mode,
  windowSize,
}: {
  runs: number;
  intervalSeconds: number;
  mode: "consecutive" | "window";
  windowSize?: number;
}): string {
  const plural = `${runs} failed run${runs === 1 ? "" : "s"}`;
  if (mode === "window") return `${plural} out of the last ${windowSize ?? 10}`;
  const minutes = (runs * intervalSeconds) / 60;
  const about =
    intervalSeconds <= 0
      ? ""
      : minutes < 1
        ? `, about ${Math.round(runs * intervalSeconds)} s`
        : minutes < 120
          ? `, about ${Math.round(minutes)} min`
          : `, about ${Math.round((minutes / 60) * 10) / 10} h`;
  return `${plural} in a row${about}`;
}

/** A `ResourcePicker` value as a plain id list (cleared = none). */
export function pickedIds(next: string | readonly string[] | null): string[] {
  if (next === null) return [];
  return typeof next === "string" ? [next] : [...next];
}

/**
 * A satellite's label in the locations picker: its name, plus the region and
 * "offline" so both are visible and searchable.
 */
export function satellitePickerName({
  name,
  region,
  status,
}: {
  name: string;
  region?: string;
  status?: "online" | "offline";
}): string {
  const details = [region, status === "offline" ? "offline" : undefined].filter(
    (part): part is string => part !== undefined && part !== "",
  );
  return details.length > 0 ? `${name} (${details.join(", ")})` : name;
}

/** A satellite as the locations picker offers it. */
export interface SatelliteOption {
  id: string;
  name: string;
  region?: string;
  status?: "online" | "offline";
  /** Why this satellite cannot run the check being edited (absent: it can, or it never said). */
  unavailableReason?: string;
}

/**
 * Marks each satellite that REPORTED it cannot run the check type. Only an
 * explicit `ready: false` counts: a satellite that never reported (an older
 * agent) or whose type declares no readiness is unknown, and stays available,
 * exactly as the backend's save-time refusal treats it.
 */
export function withSatelliteAvailability({
  satellites,
  strategyId,
}: {
  satellites: ReadonlyArray<
    Omit<SatelliteOption, "unavailableReason"> & {
      strategyReadiness?: Readonly<SatelliteStrategyReadinessMap>;
    }
  >;
  strategyId: string | undefined;
}): SatelliteOption[] {
  return satellites.map(({ strategyReadiness, ...satellite }) => {
    const verdict = strategyId ? strategyReadiness?.[strategyId] : undefined;
    return verdict?.ready === false
      ? { ...satellite, unavailableReason: readinessText({ location: satellite.name, verdict }) }
      : satellite;
  });
}

/**
 * What the locations picker offers: every satellite that can run the check
 * plus any unavailable one that is ALREADY selected (an existing config stays
 * visible, flagged). The remaining unavailable satellites are listed with their
 * reason instead of being offered.
 */
export function splitLocationOptions({
  satellites,
  selectedIds,
}: {
  satellites: ReadonlyArray<SatelliteOption>;
  selectedIds: ReadonlyArray<string>;
}): {
  offered: Array<{ id: string; name: string }>;
  unavailable: Array<{ id: string; name: string; reason: string; selected: boolean }>;
} {
  const offered: Array<{ id: string; name: string }> = [];
  const unavailable: Array<{ id: string; name: string; reason: string; selected: boolean }> = [];
  for (const satellite of satellites) {
    const selected = selectedIds.includes(satellite.id);
    if (satellite.unavailableReason === undefined) {
      offered.push({ id: satellite.id, name: satellitePickerName(satellite) });
      continue;
    }
    unavailable.push({
      id: satellite.id,
      name: satellite.name,
      reason: satellite.unavailableReason,
      selected,
    });
    if (selected) {
      offered.push({ id: satellite.id, name: `${satellitePickerName(satellite)}, cannot run this check` });
    }
  }
  return { offered, unavailable };
}
