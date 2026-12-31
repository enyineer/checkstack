import {
  migrationChain,
  Versioned,
  type VersionedRecord,
} from "@checkstack/common";
import {
  StateThresholdsSchema,
  type StateThresholds,
} from "@checkstack/healthcheck-common";

/**
 * Version 1 of the stored thresholds. Consecutive mode carried
 * `healthy.minSuccessCount`, which never changed an outcome (one passing run
 * always read healthy). Its intent moved to the assignment's recovery time
 * (`system_health_checks.recovery_seconds`, backfilled by migration 0025).
 */
export type StateThresholdsV1 =
  | {
      mode: "consecutive";
      healthy?: { minSuccessCount?: number };
      degraded: { minFailureCount: number };
      unhealthy: { minFailureCount: number };
    }
  | {
      mode: "window";
      windowSize: number;
      degraded: { minFailureCount: number };
      unhealthy: { minFailureCount: number };
    };

/** v1 -> v2: drop the dead `healthy` block of consecutive mode. */
export function dropHealthyThreshold(v1: StateThresholdsV1): StateThresholds {
  if (v1.mode === "window") return v1;
  return {
    mode: "consecutive",
    degraded: v1.degraded,
    unhealthy: v1.unhealthy,
  };
}

/**
 * Versioned handler for state thresholds.
 * Provides parsing, validation, and migration capabilities.
 */
export const stateThresholds = new Versioned({
  version: 2,
  schema: StateThresholdsSchema,
  migrations: migrationChain<StateThresholdsV1>({
    examples: [
      {
        mode: "consecutive",
        healthy: { minSuccessCount: 3 },
        degraded: { minFailureCount: 2 },
        unhealthy: { minFailureCount: 5 },
      },
      {
        mode: "window",
        windowSize: 10,
        degraded: { minFailureCount: 3 },
        unhealthy: { minFailureCount: 7 },
      },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description:
      "Drop consecutive healthy.minSuccessCount (never took effect; now the assignment's recovery time)",
    migrate: dropHealthyThreshold,
  }),
});

/**
 * The record written to the database: version 1, which the 0.149.0 pods of a
 * rolling update can read. They know no version 2 and require the `healthy`
 * block, so they skipped every check whose thresholds were stored that way.
 * One success reads healthy, as it always did. Reading it here runs the
 * v1 -> v2 step like any other record. Migration 0032 rewrote stored rows.
 */
export function storedStateThresholds(
  thresholds: StateThresholds,
): VersionedRecord<StateThresholdsV1> {
  return {
    version: 1,
    data:
      thresholds.mode === "window"
        ? thresholds
        : { ...thresholds, healthy: { minSuccessCount: 1 } },
  };
}
