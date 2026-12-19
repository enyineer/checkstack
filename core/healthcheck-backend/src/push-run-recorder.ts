import { and, eq } from "drizzle-orm";
import type {
  AdvisoryLockService,
  Logger,
  SafeDatabase,
} from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
  PushRunRecorder,
  PushSlice,
  PushSliceState,
} from "@checkstack/healthcheck-backend-api";
import { isPushStrategy } from "@checkstack/healthcheck-backend-api";
import type { CollectorRunContext } from "@checkstack/healthcheck-backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import type { InferClient } from "@checkstack/common";
import type { SignalService } from "@checkstack/signal-common";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type {
  CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import { runHealthCheckCollection } from "@checkstack/healthcheck-execution";
import { abortedRunResult, buildCoreCollectionHooks, completedRunResult } from "./core-collection-hooks";
import { resolveEffectiveEnvironments, type EffectiveEnvironment } from "./effective-environments";
import { observationStrategy } from "./push-observation";
import { persistRunAndReact } from "./queue-executor";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthEntityState } from "./health-entity";
import { healthCheckConfigurations, systemHealthChecks } from "./schema";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;
type CatalogClient = InferClient<typeof CatalogApi>;
type MaintenanceClient = InferClient<typeof MaintenanceApi>;

/** The recorded run's source label (the core records it; no satellite). */
const PUSH_SOURCE_LABEL = "Local";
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
  paused: boolean;
  intervalSeconds: number;
  rawConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
  systemName: string;
  systemMetadata: Record<string, unknown>;
  /** Environments the assignment fans out to now (empty = one env-less run). */
  effective: EffectiveEnvironment[];
}

interface LoadedSlice {
  state: PushSliceState;
  configName: string;
  strategyId: string;
  systemName: string;
  systemMetadata: Record<string, unknown>;
  environment: EffectiveEnvironment | undefined;
  intervalSeconds: number;
  rawConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
}

/**
 * The assignment of a push check on a system: the check row, the system and
 * the environments it fans out to NOW (the same resolution the schedule
 * reconciler uses). `undefined` when the check is not an enabled push check
 * assigned to the system.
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
  if (!row || !row.enabled || !isPushStrategy({ strategy })) return;

  let systemName = systemId;
  let systemMetadata: Record<string, unknown> = {};
  try {
    const system = await catalogClient.getSystem({ systemId });
    if (system) {
      systemName = system.name;
      systemMetadata = system.metadata ?? {};
    }
  } catch {
    logger.debug(`Could not fetch system name for ${systemId}, using the id`);
  }
  let membership: Awaited<ReturnType<CatalogClient["resolveSystemEnvironments"]>> = [];
  try {
    membership = await catalogClient.resolveSystemEnvironments({ systemId });
  } catch (error) {
    // Fail open to no environments: a catalog outage must not 404 pings.
    logger.warn(`Push: could not resolve environments for system ${systemId}`, error);
  }
  return {
    configName: row.name,
    strategyId: row.strategyId,
    paused: row.paused,
    intervalSeconds: row.interval,
    rawConfig: (row.config ?? {}) as Record<string, unknown>,
    collectors: (row.collectors ?? []) as CollectorConfigEntry[],
    systemName,
    systemMetadata,
    effective: resolveEffectiveEnvironments({
      environmentIds: row.environmentIds,
      membership,
    }),
  };
}

/**
 * Where a slice stands: assigned + enabled + (for an env slice) the
 * environment still resolving, paused or not. `undefined` when the slice is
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
  const environment = assignment.effective.find(
    (env) => env.id === slice.environmentId,
  );
  const sliceStillExists =
    slice.environmentId === null
      ? assignment.effective.length === 0
      : environment !== undefined;
  if (!sliceStillExists) return;

  const state: PushSliceState = assignment.paused
    ? {
        kind: "inactive",
        reason: "paused",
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
      if (!assignment) return;
      const common = { configurationId, systemId };
      const config = assignment.rawConfig;
      return assignment.effective.length === 0
        ? [{ slice: { ...common, environmentId: null }, environmentName: null, config }]
        : assignment.effective.map((env) => ({
            slice: { ...common, environmentId: env.id },
            environmentName: env.name,
            config,
          }));
    },

    async recordObservedRun({ slice, observation, observedAt }) {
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
          name: loaded.systemName,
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
      await persistRunAndReact({
        ...persistArgs({ deps, slice, loaded }),
        status: result.status,
        latencyMs: result.latencyMs,
        result: { ...result },
        runTimestamp: observedAt,
        stampRowTimestamp: true,
      });
      return { status: result.status };
    },

    async recordMissedRun({ slice, deadline, message }) {
      const deps = need();
      const loaded = await loadSlice({ deps, slice });
      if (!loaded || loaded.state.kind !== "active") return;
      // A missed call during planned work is expected, not an outage.
      if (await isInMaintenance({ deps, systemId: slice.systemId })) {
        return;
      }
      await persistRunAndReact({
        ...persistArgs({ deps, slice, loaded }),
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
        stampRowTimestamp: true,
      });
      return { status: "unhealthy" };
    },
  };

  return {
    recorder,
    bind: (deps) => {
      bound = deps;
    },
  };
}
