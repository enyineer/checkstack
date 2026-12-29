import { z } from "zod";
import { field } from "@checkstack/common";

/**
 * Per-assignment setting schemas (thresholds, recovery time, notification
 * policy, retention), split out of `schemas.ts` so `assignment-defaults.ts`
 * can build on them without an import cycle.
 */

// --- State Threshold Schemas ---

/**
 * Consecutive mode: evaluates based on sequential identical results.
 * Good for stable systems where transient failures are rare.
 */
export const ConsecutiveThresholdsSchema = z.object({
  mode: z.literal("consecutive"),
  /** Minimum consecutive failures to transition to degraded */
  degraded: z.object({
    minFailureCount: z.number().int().min(1).default(2),
  }),
  /** Minimum consecutive failures to transition to unhealthy */
  unhealthy: z.object({
    minFailureCount: z.number().int().min(1).default(5),
  }),
});

export type ConsecutiveThresholds = z.infer<typeof ConsecutiveThresholdsSchema>;

/**
 * Window mode: evaluates based on failure count within a sliding window.
 * Better for flickering systems where failures are intermittent.
 */
export const WindowThresholdsSchema = z.object({
  mode: z.literal("window"),
  /** Number of recent runs to evaluate */
  windowSize: z.number().int().min(3).max(100).default(10),
  /** Minimum failures in window to transition to degraded */
  degraded: z.object({
    minFailureCount: z.number().int().min(1).default(3),
  }),
  /** Minimum failures in window to transition to unhealthy */
  unhealthy: z.object({
    minFailureCount: z.number().int().min(1).default(7),
  }),
});

export type WindowThresholds = z.infer<typeof WindowThresholdsSchema>;

/**
 * Discriminated union of threshold modes
 */
export const StateThresholdsSchema = z.discriminatedUnion("mode", [
  ConsecutiveThresholdsSchema,
  WindowThresholdsSchema,
]);

export type StateThresholds = z.infer<typeof StateThresholdsSchema>;

/**
 * Default thresholds for an assignment that sets none.
 */
export const DEFAULT_STATE_THRESHOLDS: StateThresholds = {
  mode: "consecutive",
  degraded: { minFailureCount: 2 },
  unhealthy: { minFailureCount: 5 },
};

/** The highest number of failed runs in a row a check can be set to wait for. */
export const MAX_CONSECUTIVE_FAILURE_COUNT = 10_000;

/** The number of newest runs of one slice a status is read from, at least. */
const MIN_EVALUATED_RUNS = 100;

/** One reason why thresholds cannot work as written. */
export interface StateThresholdProblem {
  path: ["degraded" | "unhealthy", "minFailureCount"];
  message: string;
}

/**
 * Run counts a check can never reach. The ONE rule of every write (API, GitOps,
 * AI tools, editor): a level nothing can reach would silently never be
 * reported. Stored values are read through {@link resolveStateThresholds}
 * instead, which keeps them working.
 */
export function stateThresholdProblems({
  thresholds,
}: {
  thresholds: StateThresholds;
}): StateThresholdProblem[] {
  return (["degraded", "unhealthy"] as const).flatMap((level) => {
    const count = thresholds[level].minFailureCount;
    const path: StateThresholdProblem["path"] = [level, "minFailureCount"];
    if (thresholds.mode === "window") {
      return count > thresholds.windowSize
        ? [
            {
              path,
              message: `${level}.minFailureCount (${count}) is above windowSize (${thresholds.windowSize}), so it can never be reached. Fix: lower it to at most ${thresholds.windowSize} or raise windowSize.`,
            },
          ]
        : [];
    }
    return count > MAX_CONSECUTIVE_FAILURE_COUNT
      ? [
          {
            path,
            message: `${level}.minFailureCount (${count}) is above the highest supported count. Fix: lower it to at most ${MAX_CONSECUTIVE_FAILURE_COUNT}, or run the check less often.`,
          },
        ]
      : [];
  });
}

/**
 * The thresholds a check is judged by: its own, else the default of its check
 * type, else {@link DEFAULT_STATE_THRESHOLDS}. A stored count that could never
 * be reached is lowered to the highest one that can.
 */
export function resolveStateThresholds({
  stored,
  strategyDefault,
}: {
  stored: StateThresholds | null | undefined;
  strategyDefault: StateThresholds | null | undefined;
}): StateThresholds {
  const thresholds = stored ?? strategyDefault ?? DEFAULT_STATE_THRESHOLDS;
  const highest =
    thresholds.mode === "window" ? thresholds.windowSize : MAX_CONSECUTIVE_FAILURE_COUNT;
  const reachable = ({ minFailureCount }: { minFailureCount: number }) => ({
    minFailureCount: Math.min(minFailureCount, highest),
  });
  return {
    ...thresholds,
    degraded: reachable(thresholds.degraded),
    unhealthy: reachable(thresholds.unhealthy),
  };
}

/** How many of a slice's newest runs decide its status under these thresholds. */
export function evaluatedRunCount({ thresholds }: { thresholds: StateThresholds }): number {
  return thresholds.mode === "window"
    ? MIN_EVALUATED_RUNS
    : Math.max(
        MIN_EVALUATED_RUNS,
        thresholds.degraded.minFailureCount,
        thresholds.unhealthy.minFailureCount,
      );
}

// --- Recovery time ---

/** Lowest custom recovery time: 1 minute. */
export const MIN_RECOVERY_SECONDS = 60;
/** Highest custom recovery time: 24 hours. */
export const MAX_RECOVERY_SECONDS = 24 * 60 * 60;

/**
 * Per-assignment recovery time of a health-check problem, in seconds.
 * `null` (or omitted) = Automatic: about two runs, between 2 and 30 minutes.
 * A number is a custom time between 1 minute and 24 hours: how long the check
 * must stay healthy before its problem closes. Failing again inside that time
 * continues the same problem and notifies nobody.
 */
export const RecoverySecondsSchema = z
  .number()
  .int()
  .min(MIN_RECOVERY_SECONDS)
  .max(MAX_RECOVERY_SECONDS)
  .nullable()
  .describe(
    "Recovery time in seconds: how long the check must stay healthy before its problem closes (60 to 86400). null = Automatic (about two runs, between 2 and 30 minutes).",
  );

// --- Notification Policy ---

/**
 * Per-association notification preferences. All fields are evaluated
 * per (system, configuration) — different checks on the same system
 * are fully independent.
 *
 * The schema strips unknown keys (zod's default object behavior), so
 * rows persisted before the legacy auto-incident fields were removed
 * (`autoOpenIncidentOnUnhealthy`, `useNotificationSuppression`,
 * `skipDuringMaintenance`, `sustainedUnhealthyTrigger`,
 * `autoCloseAfterMinutes`) parse cleanly — the dead keys are dropped.
 * Flapping thresholds also moved OUT of this policy onto the automation
 * engine's windowed-count gate (the `system_health_changed` trigger's
 * `window` block), so a persisted `flappingTrigger` key is likewise stripped
 * on read.
 */
export const NotificationPolicySchema = z.object({
  /**
   * When true, do not emit notifications for de-escalations (e.g.
   * `unhealthy → degraded`). Escalations and recoveries to `healthy`
   * still notify.
   */
  suppressDeEscalations: field
    .boolean({
      label: "Stay quiet when a system improves but is not up yet",
      description:
        "Followers are not notified when a system goes from Down to Degraded. They are still notified when it gets worse and when it is up again.",
    })
    .default(false),
});

export type NotificationPolicy = z.infer<typeof NotificationPolicySchema>;

export const DEFAULT_NOTIFICATION_POLICY: NotificationPolicy = {
  suppressDeEscalations: false,
};


/**
 * Retention configuration for health check data.
 * Defines how long raw runs and aggregates are kept.
 */
export const RetentionConfigSchema = z.object({
  /** Days to keep raw run data before aggregating (default: 7) */
  rawRetentionDays: z.number().int().min(1).max(30).default(7),
  /** Days to keep hourly aggregates before rolling to daily (default: 30) */
  hourlyRetentionDays: z.number().int().min(7).max(90).default(30),
  /** Days to keep daily aggregates before deleting (default: 365) */
  dailyRetentionDays: z.number().int().min(30).max(1095).default(365),
});

export type RetentionConfig = z.infer<typeof RetentionConfigSchema>;

export const DEFAULT_RETENTION_CONFIG: RetentionConfig = {
  rawRetentionDays: 7,
  hourlyRetentionDays: 30,
  dailyRetentionDays: 365,
};
