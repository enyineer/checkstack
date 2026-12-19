import type {
  StateThresholds,
  ConsecutiveThresholds,
  WindowThresholds,
  HealthCheckStatus,
} from "@checkstack/healthcheck-common";
import { DEFAULT_STATE_THRESHOLDS } from "@checkstack/healthcheck-common";

interface RunForEvaluation {
  status: HealthCheckStatus;
  timestamp: Date;
}

/**
 * Evaluates the current health status based on recent runs and configured thresholds.
 * Returns the evaluated status based on the threshold mode.
 *
 * @param runs - Recent health check runs, sorted by timestamp descending (newest first)
 * @param thresholds - State threshold configuration (uses defaults if not provided)
 */
export function evaluateHealthStatus(props: {
  runs: RunForEvaluation[];
  thresholds?: StateThresholds;
}): HealthCheckStatus {
  const { runs, thresholds = DEFAULT_STATE_THRESHOLDS } = props;

  if (runs.length === 0) {
    // No runs yet - assume healthy (matches current behavior)
    return "healthy";
  }

  return thresholds.mode === "consecutive"
    ? evaluateConsecutive({ runs, thresholds })
    : evaluateWindow({ runs, thresholds });
}

/**
 * Consecutive mode: evaluates based on sequential identical results from most recent.
 */
function evaluateConsecutive(props: {
  runs: RunForEvaluation[];
  thresholds: ConsecutiveThresholds;
}): HealthCheckStatus {
  const { runs, thresholds } = props;

  // Count consecutive failures from the most recent run. A passing latest run
  // ends the streak, so the check reads healthy at once. How long it has to
  // STAY healthy before its problem closes is the assignment's recovery time,
  // not a threshold here.
  let consecutiveFailures = 0;
  for (const run of runs) {
    // degraded or unhealthy both count as failures for threshold purposes
    if (run.status === "healthy") break;
    consecutiveFailures++;
  }
  // Only UNHEALTHY runs escalate to unhealthy: a check whose failing rules are
  // all "degraded" can never make the system unhealthy by repetition.
  let consecutiveUnhealthy = 0;
  for (const run of runs) {
    if (run.status !== "unhealthy") break;
    consecutiveUnhealthy++;
  }

  // Evaluate thresholds (unhealthy > degraded > healthy)
  if (consecutiveUnhealthy >= thresholds.unhealthy.minFailureCount) {
    return "unhealthy";
  }
  if (consecutiveFailures >= thresholds.degraded.minFailureCount) {
    return "degraded";
  }

  // Not enough consecutive failures to reach the degraded threshold. The
  // thresholds exist precisely so a
  // transient blip (e.g. a single failing run that recovers on the next run)
  // does NOT escalate the system status. Returning the raw latest run status
  // here would let one failure flip the system to "degraded"/"unhealthy" and
  // fire a spurious "System health critical" notification before the
  // configured failure count is reached. Fall back to "healthy" — the same
  // baseline window mode uses when no threshold is met.
  return "healthy";
}

/**
 * Window mode: evaluates based on failure count within a sliding window.
 * Better for flickering systems where failures are intermittent.
 */
function evaluateWindow(props: {
  runs: RunForEvaluation[];
  thresholds: WindowThresholds;
}): HealthCheckStatus {
  const { runs, thresholds } = props;

  // Take only the window size worth of runs
  const windowRuns = runs.slice(0, thresholds.windowSize);
  const failureCount = windowRuns.filter((r) => r.status !== "healthy").length;
  // A degraded run (only degraded rules failed) never counts toward unhealthy.
  const unhealthyCount = windowRuns.filter(
    (r) => r.status === "unhealthy",
  ).length;

  // Evaluate thresholds (unhealthy > degraded > healthy)
  if (unhealthyCount >= thresholds.unhealthy.minFailureCount) {
    return "unhealthy";
  }
  if (failureCount >= thresholds.degraded.minFailureCount) {
    return "degraded";
  }

  return "healthy";
}
