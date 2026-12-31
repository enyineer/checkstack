import { unknownName } from "@checkstack/common";
import { and, eq } from "drizzle-orm";
import { extractErrorMessage } from "@checkstack/common";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
  PushRunRecorder,
  PushSlice,
  PushSliceState,
  RecordedPushRun,
} from "@checkstack/healthcheck-backend-api";
import { isPushStrategy } from "@checkstack/healthcheck-backend-api";
import type { CollectorRunContext } from "@checkstack/healthcheck-backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import type { InferClient, Logger } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type {
  CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import { runHealthCheckCollection } from "@checkstack/healthcheck-execution";
import { abortedRunResult, buildCoreCollectionHooks, completedRunResult } from "./core-collection-hooks";
import {
  resolveRunSlices,
  selectionAllowsSlice,
  type EffectiveEnvironment,
  type RunSlice,
} from "./effective-environments";
import { observationStrategy } from "./push-observation";
import { persistRunAndReact } from "./queue-executor";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthEntityState } from "./health-entity";
import { healthCheckConfigurations, healthCheckRuns, systemHealthChecks } from "./schema";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;
type CatalogClient = InferClient<typeof CatalogApi>;
type MaintenanceClient = InferClient<typeof MaintenanceApi>;

/** The recorded run's source label: shown in the run viewer and history. */
const PUSH_SOURCE_LABEL = "Push";
/** A received observation is a local read; a run needs no long timeout. */
const OBSERVATION_RUN_TIMEOUT_MS = 10_000;

/** What the recorder needs once the health-check plugin has initialized. */
export interface PushRunRecorderDeps {
  db: Db;
  service: HealthCheckService;
  cache: HealthCheckCache;
  signalService: SignalService;
  getHealthEntity: () => EntityHandle<HealthEntityState> | undefined;
  getEmitHook: () => EmitHookFn | undefined;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  advisoryLock: AdvisoryLockService;
  logger: Logger;
  catalogClient: CatalogClient;
  maintenanceClient: MaintenanceClient | undefined;
}

/** The assignment row of a push check, with the environments it fans out to. */
interface LoadedAssignment {
  configName: string;
  strategyId: string;
  /** Why the check records no runs now; absent = it does. */
  inactive?: "paused" | "disabled";
  intervalSeconds: number;
  rawConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
  /** Absent when the catalog did not answer. */
  systemName: string | undefined;
  systemMetadata: Record<string, unknown>;
  environmentIds: string[] | null;
  /**
   * The runs the assignment fans out to now, or `undefined` when the system's
   * environments could not be read.
   */
  slices: RunSlice[] | undefined;
}

interface LoadedSlice {
  state: PushSliceState;
  configName: string;
  strategyId: string;
  /** Absent when the catalog did not answer. */
  systemName: string | undefined;
  systemMetadata: Record<string, unknown>;
  environment: EffectiveEnvironment | undefined;
  intervalSeconds: number;
  rawConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
}

/**
 * The assignment of a push check on a system: the check row, the system and
 * the environments it fans out to NOW (the same resolution the schedule
 * reconciler uses). `undefined` ONLY when the check is certainly not a push
 * check assigned to the system: the caller deletes the ping URL then, and it
 * cannot be brought back. What cannot be found out right now throws.
 */
async function loadAssignment({
  deps,
  configurationId,
  systemId,
}: {
  deps: PushRunRecorderDeps;
  configurationId: string;
  systemId: string;
}): Promise<LoadedAssignment | undefined> {
  const { db, registry, catalogClient, logger } = deps;
  const [row] = await db
    .select({
      name: healthCheckConfigurations.name,
      strategyId: healthCheckConfigurations.strategyId,
      config: healthCheckConfigurations.config,
      collectors: healthCheckConfigurations.collectors,
      interval: healthCheckConfigurations.intervalSeconds,
      paused: healthCheckConfigurations.paused,
      enabled: systemHealthChecks.enabled,
      environmentIds: systemHealthChecks.environmentIds,
    })
    .from(systemHealthChecks)
    .innerJoin(
      healthCheckConfigurations,
      eq(systemHealthChecks.configurationId, healthCheckConfigurations.id),
    )
    .where(
      and(
        eq(systemHealthChecks.systemId, systemId),
        eq(systemHealthChecks.configurationId, configurationId),
      ),
    );
  const strategy = row ? registry.getStrategy(row.strategyId) : undefined;
  if (!row) return;
  if (!strategy) throw new Error(`Strategy ${row.strategyId} is not installed.`);
  if (!isPushStrategy({ strategy })) return;

  let systemName: string | undefined;
  let systemMetadata: Record<string, unknown> = {};
  try {
    const system = await catalogClient.getSystem({ systemId });
    if (system) {
      systemName = system.name;
      systemMetadata = system.metadata ?? {};
    }
  } catch {
    logger.debug(`Could not fetch the system name of ${systemId}`);
  }
  // An outage must not turn pings away, nor make a slice look gone: without the
  // environments the slices stay unknown. A check that opted out of
  // environments does not need them.
  let slices: RunSlice[] | undefined;
  try {
    slices = resolveRunSlices({
      environmentIds: row.environmentIds,
      membership:
        row.environmentIds?.length === 0
          ? []
          : await catalogClient.resolveSystemEnvironments({ systemId }),
    });
  } catch (error) {
    logger.warn(`Push: could not resolve environments for system ${systemId}`, error);
  }
  return {
    configName: row.name,
    strategyId: row.strategyId,
    ...(row.paused
      ? { inactive: "paused" as const }
      : row.enabled
        ? {}
        : { inactive: "disabled" as const }),
    intervalSeconds: row.interval,
    rawConfig: (row.config ?? {}) as Record<string, unknown>,
    collectors: (row.collectors ?? []) as CollectorConfigEntry[],
    systemName,
    systemMetadata,
    environmentIds: row.environmentIds,
    slices,
  };
}

/**
 * Where a slice stands: assigned + (for an env slice) the environment still
 * resolving, and whether it records runs now. `undefined` when the slice is
 * not a push check slice at all.
 */
async function loadSlice({
  deps,
  slice,
}: {
  deps: PushRunRecorderDeps;
  slice: PushSlice;
}): Promise<LoadedSlice | undefined> {
  const assignment = await loadAssignment({
    deps,
    configurationId: slice.configurationId,
    systemId: slice.systemId,
  });
  if (!assignment) return;
  // The slice must be one the check fans out to NOW: an environment that left
  // the system, or an env-less slice of a system that gained environments, is
  // gone.
  // While the system's environments cannot be read only the assignment's own
  // selection can rule a slice out: an outage must not turn pings away.
  const environment =
    assignment.slices?.find((env) => env?.id === slice.environmentId) ?? undefined;
  const sliceStillExists = assignment.slices
    ? assignment.slices.some((env) => (env?.id ?? null) === slice.environmentId)
    : selectionAllowsSlice({
        environmentIds: assignment.environmentIds,
        environmentId: slice.environmentId,
      });
  if (!sliceStillExists) return;

  const state: PushSliceState = assignment.inactive
    ? {
        kind: "inactive",
        reason: assignment.inactive,
        strategyId: assignment.strategyId,
        config: assignment.rawConfig,
        collectors: assignment.collectors,
      }
    : {
        kind: "active",
        strategyId: assignment.strategyId,
        config: assignment.rawConfig,
        collectors: assignment.collectors,
      };
  return {
    state,
    configName: assignment.configName,
    strategyId: assignment.strategyId,
    systemName: assignment.systemName,
    systemMetadata: assignment.systemMetadata,
    environment,
    intervalSeconds: assignment.intervalSeconds,
    rawConfig: assignment.rawConfig,
    collectors: assignment.collectors,
  };
}

async function isInMaintenance({
  deps,
  systemId,
}: {
  deps: PushRunRecorderDeps;
  systemId: string;
}): Promise<boolean> {
  if (!deps.maintenanceClient) return false;
  try {
    const { active } = await deps.maintenanceClient.hasActiveMaintenance({
      systemId,
    });
    return active;
  } catch (error) {
    deps.logger.warn(
      `Push: could not resolve maintenance for ${systemId}; assuming none`,
      error,
    );
    return false;
  }
}

/** The run already stored under this idempotency key. */
async function findStoredRun({
  deps,
  idempotencyKey,
}: {
  deps: PushRunRecorderDeps;
  idempotencyKey: string;
}) {
  const [row] = await deps.db
    .select({
      id: healthCheckRuns.id,
      status: healthCheckRuns.status,
      latencyMs: healthCheckRuns.latencyMs,
      result: healthCheckRuns.result,
      timestamp: healthCheckRuns.timestamp,
    })
    .from(healthCheckRuns)
    .where(eq(healthCheckRuns.idempotencyKey, idempotencyKey))
    .limit(1);
  return row;
}

/** A Postgres unique violation (SQLSTATE 23505), possibly wrapped as a cause. */
export function isUniqueViolation(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    if (typeof current !== "object") return false;
    const record = current as { code?: unknown; cause?: unknown };
    if (record.code === "23505") return true;
    current = record.cause;
  }
  return /duplicate key|unique constraint/i.test(extractErrorMessage(error));
}

/** What a push run adds to the shared arguments of {@link persistRunAndReact}. */
type PushRun = Pick<
  Parameters<typeof persistRunAndReact>[0],
  "status" | "latencyMs" | "result" | "runTimestamp"
>;

/**
 * Persist a push run exactly once for its key. A key that is already stored
 * means the first attempt was cut short after the insert: the run is not
 * stored again, but everything that has to follow it (the change event, the
 * transition, the problem) is caught up from the stored run. The next run of a
 * push check may be a day away, so nothing else would repair it. For the same
 * reason a FAILING run whose follow-up failed is an error, which the caller
 * tries again; a healthy one is not worth refusing a ping for.
 */
async function persistOnce({
  deps,
  slice,
  loaded,
  idempotencyKey,
  run,
}: {
  deps: PushRunRecorderDeps;
  slice: PushSlice;
  loaded: LoadedSlice;
  idempotencyKey: string | undefined;
  run: PushRun;
}): Promise<RecordedPushRun> {
  const shared = persistArgs({ deps, slice, loaded });
  const stored = idempotencyKey ? await findStoredRun({ deps, idempotencyKey }) : undefined;
  if (stored) {
    await persistRunAndReact({
      ...shared,
      status: stored.status,
      ...(stored.latencyMs === null ? {} : { latencyMs: stored.latencyMs }),
      result: stored.result ?? {},
      runTimestamp: stored.timestamp,
      storedRunId: stored.id,
      throwOnFailedReaction: stored.status !== "healthy",
    });
    return { status: stored.status, duplicate: true };
  }
  try {
    await persistRunAndReact({
      ...shared,
      ...run,
      stampRowTimestamp: true,
      throwOnFailedReaction: run.status !== "healthy",
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
  } catch (error) {
    // A concurrent attempt stored it first and does what follows it.
    if (idempotencyKey && isUniqueViolation(error)) {
      return { status: run.status, duplicate: true };
    }
    throw error;
  }
  return { status: run.status };
}

function persistArgs({
  deps,
  slice,
  loaded,
}: {
  deps: PushRunRecorderDeps;
  slice: PushSlice;
  loaded: LoadedSlice;
}) {
  return {
    db: deps.db,
    service: deps.service,
    cache: deps.cache,
    signalService: deps.signalService,
    getHealthEntity: deps.getHealthEntity,
    getEmitHook: deps.getEmitHook,
    collectorRegistry: deps.collectorRegistry,
    advisoryLock: deps.advisoryLock,
    logger: deps.logger,
    systemId: slice.systemId,
    systemName: loaded.systemName,
    configId: slice.configurationId,
    configName: loaded.configName,
    environmentId: slice.environmentId,
    ...(loaded.environment ? { environmentName: loaded.environment.name } : {}),
    sourceLabel: PUSH_SOURCE_LABEL,
  };
}

/**
 * The health-check plugin's {@link PushRunRecorder}. Late-bound: the plugin
 * registers `recorder` as a service in `register()` and calls `bind` from
 * `init()` once its own dependencies exist, so a push plugin that initializes
 * first still resolves the service. Calling it before `bind` is a programming
 * error (it throws); plugin init order makes that unreachable at run time.
 */
export function createPushRunRecorder(): {
  recorder: PushRunRecorder;
  bind: (deps: PushRunRecorderDeps) => void;
} {
  let bound: PushRunRecorderDeps | undefined;
  const need = (): PushRunRecorderDeps => {
    if (!bound) throw new Error("The push run recorder is not bound yet.");
    return bound;
  };

  const recorder: PushRunRecorder = {
    async getSliceState({ slice }) {
      const loaded = await loadSlice({ deps: need(), slice });
      return loaded?.state ?? { kind: "unassigned" };
    },

    async listSlices({ configurationId, systemId }) {
      const assignment = await loadAssignment({
        deps: need(),
        configurationId,
        systemId,
      });
      if (!assignment || assignment.inactive === "disabled") return;
      const common = { configurationId, systemId };
      const config = assignment.rawConfig;
      if (!assignment.slices) {
        throw new Error("The environments of the system could not be read. Try again.");
      }
      return assignment.slices.map((env) => ({
        slice: { ...common, environmentId: env?.id ?? null },
        environmentName: env?.name ?? null,
        config,
      }));
    },

    async recordObservedRun({ slice, observation, observedAt, idempotencyKey }) {
      const deps = need();
      const loaded = await loadSlice({ deps, slice });
      if (!loaded || loaded.state.kind !== "active") return;
      const strategy = deps.registry.getStrategy(loaded.strategyId);
      if (!strategy) return;

      const runContext: CollectorRunContext = {
        check: {
          id: slice.configurationId,
          name: loaded.configName,
          intervalSeconds: loaded.intervalSeconds,
        },
        system: {
          id: slice.systemId,
          name: loaded.systemName ?? unknownName({ thing: "system" }),
          metadata: loaded.systemMetadata,
        },
        ...(loaded.environment
          ? {
              environment: {
                id: loaded.environment.id,
                name: loaded.environment.name,
                fields: loaded.environment.fields,
              },
            }
          : {}),
      };
      const strategyConfig = await strategy.config.parseStoredAssumingV1({
        rawData: loaded.rawConfig,
      });
      const secretValues = new Set<string>();
      const outcome = await runHealthCheckCollection({
        strategy: observationStrategy({ strategy, observation }),
        strategyConfig,
        collectors: loaded.collectors,
        runContext,
        pluginId: loaded.strategyId,
        logger: deps.logger,
        timeoutMs: OBSERVATION_RUN_TIMEOUT_MS,
        hooks: buildCoreCollectionHooks({
          configurationId: slice.configurationId,
          collectorRegistry: deps.collectorRegistry,
          logger: deps.logger,
          secretValues,
        }),
      });
      const result = outcome.aborted
        ? abortedRunResult({ outcome, maskText: (text) => text })
        : completedRunResult({ outcome });
      return persistOnce({
        deps,
        slice,
        loaded,
        idempotencyKey,
        run: {
          status: result.status,
          latencyMs: result.latencyMs,
          result: { ...result },
          runTimestamp: observedAt,
        },
      });
    },

    async recordMissedRun({ slice, deadline, message, idempotencyKey }) {
      const deps = need();
      const loaded = await loadSlice({ deps, slice });
      if (!loaded || loaded.state.kind !== "active") return;
      // A missed call during planned work is expected, not an outage.
      if (await isInMaintenance({ deps, systemId: slice.systemId })) {
        return;
      }
      return persistOnce({
        deps,
        slice,
        loaded,
        idempotencyKey,
        run: {
          status: "unhealthy",
          result: {
            status: "unhealthy",
            message,
            metadata: {
              connected: false,
              error: message,
              pushMissed: true,
              transport: { stage: "request", timedOut: true, message },
            },
          },
          runTimestamp: deadline,
        },
      });
    },
  };

  return {
    recorder,
    bind: (deps) => {
      bound = deps;
    },
  };
}
