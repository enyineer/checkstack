import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import type { HealthCheckStrategy } from "./health-check";

/**
 * How runs of a strategy come into being (the strategy capability
 * `execution`).
 *
 * - `"pull"` (the default when a strategy declares nothing): the platform
 *   probes the target on the check's interval.
 * - `"push"`: the monitored job calls Checkstack (cron / job monitors). The
 *   executor, the schedule reconciler, adaptive timeouts, the slow-check
 *   classifier and satellite assignment all SKIP push strategies; the owning
 *   plugin records runs itself through {@link PushRunRecorder}.
 */
export type HealthCheckExecution = "pull" | "push";

/** The execution mode a strategy declares (default `"pull"`). */
export function strategyExecution({
  strategy,
}: {
  strategy: Pick<HealthCheckStrategy, "capabilities"> | undefined;
}): HealthCheckExecution {
  return strategy?.capabilities?.execution === "push" ? "push" : "pull";
}

/**
 * Whether a strategy is push-driven. A missing strategy (an unregistered id)
 * counts as pull, so callers keep their existing "strategy not found"
 * handling.
 */
export function isPushStrategy({
  strategy,
}: {
  strategy: Pick<HealthCheckStrategy, "capabilities"> | undefined;
}): boolean {
  return strategyExecution({ strategy }) === "push";
}

/** The slice a push run belongs to: one assignment x environment. */
export interface PushSlice {
  configurationId: string;
  systemId: string;
  /** `null` is the env-less slice. */
  environmentId: string | null;
}

/**
 * What a push plugin may know about a slice before it accepts a ping or
 * synthesizes a miss.
 */
export type PushSliceState =
  | {
      /** The slice is assigned, enabled, not paused and not in maintenance. */
      kind: "active";
      strategyId: string;
      /** The stored strategy config (migrated by the strategy itself). */
      config: Record<string, unknown>;
      collectors: CollectorConfigEntry[];
    }
  | {
      /** A push check exists for the slice but must not record runs now. */
      kind: "inactive";
      /** `disabled`: paused on this one system only. */
      reason: "paused" | "disabled" | "maintenance";
      strategyId: string;
      config: Record<string, unknown>;
      collectors: CollectorConfigEntry[];
    }
  | {
      /** The configuration or its assignment (or the environment) is gone. */
      kind: "unassigned";
    };

/** One slice of an assignment, with the environment's display name. */
export interface PushSliceInfo {
  slice: PushSlice;
  /** `null` for the env-less slice. */
  environmentName: string | null;
  /** The check's stored strategy config (the slice's schedule lives here). */
  config: Record<string, unknown>;
}

/** The outcome of recording one push run. */
export interface RecordedPushRun {
  status: HealthCheckStatus;
  /**
   * True when a run with the same `idempotencyKey` was already recorded: this
   * call recorded nothing new (a retry, or a crash that was recovered).
   */
  duplicate?: boolean;
}

/**
 * The health-check platform's run recorder for PUSH strategies (provided by
 * the health-check plugin, consumed by the owning push plugin). Recording
 * goes through the SAME post-run path as a pulled run: collectors, rules,
 * the reactive health entity, aggregates, signals, hooks, transitions and
 * problem reporting. `observation` is whatever the push plugin stored for a
 * ping; the strategy's `createObservationClient` narrows it.
 */
export interface PushRunRecorder {
  /** Where the slice stands (assigned, paused, gone). */
  getSliceState(args: { slice: PushSlice }): Promise<PushSliceState>;
  /**
   * The slices a push check's assignment on a system fans out to NOW: one per
   * environment, or the single env-less slice. `undefined` when the check is
   * not an enabled push check assigned to the system.
   */
  listSlices(args: {
    configurationId: string;
    systemId: string;
  }): Promise<PushSliceInfo[] | undefined>;
  /**
   * Record the run a received ping produced: the strategy's collectors run
   * against `observation` and the verdict (rules included) becomes the run's
   * status. Returns `undefined` when the slice is not active (nothing
   * recorded).
   */
  recordObservedRun(args: {
    slice: PushSlice;
    observation: unknown;
    /** When the ping arrived; stamps the run and its hourly bucket. */
    observedAt: Date;
    /** A retry of the same logical ping carries the same key and records once. */
    idempotencyKey?: string;
  }): Promise<RecordedPushRun | undefined>;
  /**
   * Record a synthesized `unhealthy` run: the expected call never came.
   * `deadline` stamps the run (it is when the call was due, not when the
   * sweeper noticed). A transport-style failure: the probe could not
   * complete. Returns `undefined` when the slice is not active.
   */
  recordMissedRun(args: {
    slice: PushSlice;
    deadline: Date;
    message: string;
    /** A retry of the same missed window carries the same key and records once. */
    idempotencyKey?: string;
  }): Promise<RecordedPushRun | undefined>;
}
