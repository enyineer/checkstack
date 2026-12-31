import {
  getPlatformMeter,
  type MetricCounter as Counter,
  type MetricHistogram as Histogram,
} from "@checkstack/backend-api";

let execution: Histogram | undefined;
/** Health-check job wall-clock. Attribute: `status`. */
export function healthcheckExecutionHistogram(): Histogram {
  execution ??= getPlatformMeter().createHistogram({
    name: "checkstack.healthcheck.execution.duration",
    description: "Health-check job execution wall-clock time.",
      unit: "ms",
  });
  return execution;
}

let phase: Histogram | undefined;
/**
 * Per-run network sub-phase durations for a health-check probe. Attribute:
 * `phase` (dns/connect/tls/wait/transfer). This is what distinguishes a slow
 * TARGET (`wait` grows) from slow CONNECTION ESTABLISHMENT (`connect`/`tls`
 * grow, e.g. a same-host connection stampede) from platform delay.
 */
export function healthcheckPhaseHistogram(): Histogram {
  phase ??= getPlatformMeter().createHistogram({
    name: "checkstack.healthcheck.phase.duration",
    description:
        "Health-check probe network sub-phase duration (dns/connect/tls/wait/transfer).",
      unit: "ms",
  });
  return phase;
}

let deferred: Counter | undefined;
/**
 * Suspect (slot-hogging) and heavy health-check env-runs the slow-check
 * bulkhead did not start right away. Attribute: `reason` - `lane_full` (the
 * pod's lane was at capacity; the run waits for its turn) or `in_flight` (a
 * prior run of the same (config, system, env) was still executing). A climbing
 * `lane_full` under a correlated outage is the bulkhead protecting healthy
 * checks from slot starvation; it is expected, not an error.
 */
export function healthcheckDeferredCounter(): Counter {
  deferred ??= getPlatformMeter().createCounter({
    name: "checkstack.healthcheck.deferred",
    description:
        "Suspect or heavy health-check env-runs deferred by the slow-check bulkhead (reason=lane_full|in_flight).",
      unit: "{run}",
  });
  return deferred;
}
