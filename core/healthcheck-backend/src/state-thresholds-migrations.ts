import { Versioned } from "@checkstack/backend-api";
import { migrationChain } from "@checkstack/common";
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
