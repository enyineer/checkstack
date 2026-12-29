/**
 * The slow-check bulkhead + adaptive-timeout DECISION for one run of a
 * `(configId, systemId, environmentId)` slice. Pure except for the lane
 * admission side effect (a semaphore acquire), so it is directly unit-testable
 * without the executor's DB/queue machinery. The executor supplies the slice's
 * recent runs (read from durable `health_check_runs`) and acts on the verdict:
 * a `defer` records nothing now (a `lane_full` one runs when its turn comes), a
 * `run` uses the (possibly shrunk) `effectiveTimeoutMs` and releases `slot` when
 * set.
 */
import type { SuspectLane } from "./suspect-lane";
import type { SlowCheckRuntime } from "./slow-check-config";
import {
  classifySlowCheck,
  ENV_LESS_KEY,
  type RecentRun,
} from "./slow-check-classifier";
import { adaptiveTimeout } from "./adaptive-timeout";

/** A lane slot held by one slice. */
export interface LaneSlot {
  lane: SuspectLane;
  key: string;
}

export type SlowCheckDecision =
  | {
      kind: "run";
      /** Timeout to probe with (shrunk toward the healthy baseline when suspect). */
      effectiveTimeoutMs: number;
      /** Set when the run holds a lane slot; release it after the run. */
      slot?: LaneSlot;
    }
  | {
      kind: "defer";
      /** `lane_full` (pod at capacity) or `in_flight` (prior run of this slice). */
      reason: "lane_full" | "in_flight";
    };

/**
 * Build the lane single-flight key for a slice. Keyed on `(config, system, env)`
 * so distinct envs of one system get independent slots and a slice can never be
 * in flight against itself.
 */
export function slowCheckLaneKey(props: {
  configId: string;
  systemId: string;
  environmentId: string | null;
}): string {
  const { configId, systemId, environmentId } = props;
  return `${configId}:${systemId}:${environmentId ?? ENV_LESS_KEY}`;
}

/**
 * Decide whether to run this slice and with what timeout. A slice that is
 * neither suspect nor heavy always runs at the full timeout with no lane
 * involvement. The others need a slot of a capped, pod-local lane (returned as
 * `slot`, to release after the run). Without a free one the run is deferred:
 * `onTurn` is called with a slot when it is the slice's turn. A suspect slice is
 * probed with an adaptive timeout.
 */
export function evaluateSlowCheckAdmission(props: {
  runtime: SlowCheckRuntime;
  recentRuns: RecentRun[];
  configId: string;
  systemId: string;
  environmentId: string | null;
  executionTimeoutMs: number;
  /**
   * Set for a strategy that declares `capabilities.heavy` (a browser): EVERY run
   * goes through that strategy's own lane, not only a suspect one.
   */
  heavy?: { strategyId: string; maxConcurrent?: number };
  /** The slot this run was given through `onTurn`. */
  heldSlot?: LaneSlot;
  onTurn?: (slot: LaneSlot) => void;
}): SlowCheckDecision {
  const {
    runtime,
    recentRuns,
    configId,
    systemId,
    environmentId,
    executionTimeoutMs,
    heavy,
    heldSlot,
    onTurn,
  } = props;

  const { perEnv } = classifySlowCheck({
    runs: recentRuns,
    params: {
      ...runtime.classifierParams,
      configuredTimeoutMs: executionTimeoutMs,
    },
  });
  const classification = perEnv.get(environmentId ?? ENV_LESS_KEY);
  const suspect = classification?.suspect === true;

  let slot = heldSlot;
  if (!slot && (suspect || heavy)) {
    const wanted: LaneSlot = {
      lane: heavy ? runtime.heavyLane(heavy) : runtime.lane,
      key: slowCheckLaneKey({ configId, systemId, environmentId }),
    };
    const admission = wanted.lane.tryAdmit(
      wanted.key,
      onTurn ? () => onTurn(wanted) : undefined,
    );
    if (!admission.admitted) return { kind: "defer", reason: admission.reason };
    slot = wanted;
  }

  return {
    kind: "run",
    ...(slot ? { slot } : {}),
    effectiveTimeoutMs: adaptiveTimeout({
      configuredMs: executionTimeoutMs,
      healthyBaselineMs: classification?.healthyBaselineMs,
      isSuspect: suspect,
      isRecoveryProbe: classification?.isRecoveryProbe === true,
      safetyFactor: runtime.safetyFactor,
      absoluteFloorMs: runtime.absoluteFloorMs,
    }),
  };
}
