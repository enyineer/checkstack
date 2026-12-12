import {
  MAX_RECOVERY_SECONDS,
  MIN_RECOVERY_SECONDS,
  NotificationPolicySchema,
  RecoverySecondsSchema,
  StateThresholdsSchema,
  type NotificationPolicy,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { countLabel } from "@checkstack/common";

/** One model-actionable validation issue: where it is and how to fix it. */
export interface AssignmentOptionIssue {
  path: Array<string | number>;
  message: string;
}

/**
 * Validate the per-assignment options a `healthcheck.propose` draft may carry
 * next to `assignToSystemId` (`stateThresholds`, `notificationPolicy`,
 * `recoverySeconds`).
 *
 * Returns EVERY issue at once (never throws), each with a path and a fix, so
 * the caller can merge them with the configuration's own issues:
 *
 * - The options configure the ASSIGNMENT, so they are rejected without
 *   `assignToSystemId` (there is nothing to apply them to).
 * - The shapes are re-checked against the SAME schemas `associateSystem` /
 *   `createAndAssign` use, so a direct caller that skipped the framework's
 *   input parse still gets path-precise errors.
 * - Semantic rules the schema cannot express: a threshold that can never be
 *   reached (degraded above unhealthy, or a window failure count above the
 *   window size) is almost always a mistake, so it is rejected with the fix.
 */
export function validateAssignmentOptions({
  assignToSystemId,
  stateThresholds,
  notificationPolicy,
  recoverySeconds,
}: {
  assignToSystemId?: string;
  stateThresholds?: unknown;
  notificationPolicy?: unknown;
  recoverySeconds?: unknown;
}): AssignmentOptionIssue[] {
  const issues: AssignmentOptionIssue[] = [];
  const hasSystem = Boolean(assignToSystemId);

  if (stateThresholds !== undefined) {
    if (!hasSystem) {
      issues.push({
        path: ["stateThresholds"],
        message:
          "stateThresholds configure the assignment to a system, but assignToSystemId is not set. Fix: pass assignToSystemId (resolve it with catalog.listSystems), or drop stateThresholds and set them later with healthcheck.associateSystem.",
      });
    }
    issues.push(...validateStateThresholds({ stateThresholds }));
  }

  if (notificationPolicy !== undefined) {
    if (!hasSystem) {
      issues.push({
        path: ["notificationPolicy"],
        message:
          "notificationPolicy configures the assignment to a system, but assignToSystemId is not set. Fix: pass assignToSystemId (resolve it with catalog.listSystems), or drop notificationPolicy and set it later with healthcheck.associateSystem.",
      });
    }
    const parsed = NotificationPolicySchema.safeParse(notificationPolicy);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          path: ["notificationPolicy", ...toPath(issue.path)],
          message: `${issue.message}. Fix: notificationPolicy is { suppressDeEscalations: boolean }.`,
        });
      }
    }
  }

  if (recoverySeconds !== undefined) {
    if (!hasSystem) {
      issues.push({
        path: ["recoverySeconds"],
        message:
          "recoverySeconds configures the assignment to a system, but assignToSystemId is not set. Fix: pass assignToSystemId (resolve it with catalog.listSystems), or drop recoverySeconds and set it later with healthcheck.associateSystem.",
      });
    }
    const parsed = RecoverySecondsSchema.safeParse(recoverySeconds);
    if (!parsed.success) {
      issues.push({
        path: ["recoverySeconds"],
        message: `${parsed.error.issues[0]?.message ?? "Invalid value"}. Fix: recoverySeconds is a whole number of seconds from ${MIN_RECOVERY_SECONDS} (1 minute) to ${MAX_RECOVERY_SECONDS} (24 hours), or null for Automatic.`,
      });
    }
  }

  return issues;
}

function toPath(path: ReadonlyArray<PropertyKey>): Array<string | number> {
  return path.map((segment) =>
    typeof segment === "number" ? segment : String(segment),
  );
}

const THRESHOLDS_SHAPE_HINT =
  'Fix: use { mode: "consecutive", degraded: { minFailureCount }, unhealthy: { minFailureCount } } or { mode: "window", windowSize (3-100), degraded: { minFailureCount }, unhealthy: { minFailureCount } }, with every count an integer >= 1.';

function validateStateThresholds({
  stateThresholds,
}: {
  stateThresholds: unknown;
}): AssignmentOptionIssue[] {
  const parsed = StateThresholdsSchema.safeParse(stateThresholds);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => ({
      path: ["stateThresholds", ...toPath(issue.path)],
      message: `${issue.message}. ${THRESHOLDS_SHAPE_HINT}`,
    }));
  }

  const thresholds = parsed.data;
  const issues: AssignmentOptionIssue[] = [];
  const degraded = thresholds.degraded.minFailureCount;
  const unhealthy = thresholds.unhealthy.minFailureCount;

  if (degraded > unhealthy) {
    issues.push({
      path: ["stateThresholds", "degraded", "minFailureCount"],
      message: `degraded.minFailureCount (${degraded}) is above unhealthy.minFailureCount (${unhealthy}), so the check would go straight to unhealthy and never report degraded. Fix: set degraded.minFailureCount to at most ${unhealthy} (equal to it skips degraded on purpose).`,
    });
  }

  if (thresholds.mode === "window") {
    for (const level of ["degraded", "unhealthy"] as const) {
      const count = thresholds[level].minFailureCount;
      if (count > thresholds.windowSize) {
        issues.push({
          path: ["stateThresholds", level, "minFailureCount"],
          message: `${level}.minFailureCount (${count}) is above windowSize (${thresholds.windowSize}), so it can never be reached. Fix: lower it to at most ${thresholds.windowSize} or raise windowSize.`,
        });
      }
    }
  }

  return issues;
}

/** One-line, human-readable description of thresholds for the confirm card. */
export function describeStateThresholds({
  stateThresholds,
}: {
  stateThresholds: StateThresholds;
}): string {
  if (stateThresholds.mode === "window") {
    return `window of the last ${countLabel({ count: stateThresholds.windowSize, singular: "run" })}: degraded at ${stateThresholds.degraded.minFailureCount} failure(s), unhealthy at ${stateThresholds.unhealthy.minFailureCount}`;
  }
  return `consecutive: degraded after ${stateThresholds.degraded.minFailureCount} failure(s), unhealthy after ${stateThresholds.unhealthy.minFailureCount}`;
}

/** One-line description of a recovery time for the confirm card. */
export function describeRecoverySeconds({
  recoverySeconds,
}: {
  recoverySeconds: number | null;
}): string {
  if (recoverySeconds === null) {
    return "Automatic (about two runs, between 2 and 30 minutes)";
  }
  if (recoverySeconds % 3600 === 0) return `${recoverySeconds / 3600} hour(s)`;
  if (recoverySeconds % 60 === 0) return `${recoverySeconds / 60} minute(s)`;
  return `${recoverySeconds} seconds`;
}

/** One-line description of a notification policy for the confirm card. */
export function describeNotificationPolicy({
  notificationPolicy,
}: {
  notificationPolicy: NotificationPolicy;
}): string {
  return notificationPolicy.suppressDeEscalations
    ? "de-escalations (e.g. unhealthy -> degraded) do not notify"
    : "every status change notifies";
}
