import type {
  CollectorRegistry,
  EmitHookFn,
  HealthCheckRegistry,
  Logger,
  SafeDatabase,
} from "@checkstack/backend-api";
import {
  HEALTHCHECK_CONFIG_CHANGED,
  type CollectorConfigEntry,
  type CreateHealthCheckConfiguration,
  type HealthCheckConfiguration,
  type UpdateHealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import type { SignalService } from "@checkstack/signal-common";
import type { QueueManager } from "@checkstack/queue-api";
import {
  extractErrorMessage,
  type InferClient,
} from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type * as schema from "./schema";
import type {
  ConfigChangeAction,
  ConfigChangeEntry,
  ConfigChangeSource,
} from "./schema";
import {
  buildConfigDiff,
  MAX_CHANGE_ENTRIES,
  recordConfigChange,
} from "./config-change-log";
import { buildSecretChanges } from "./config-secret-diff";
import { runWithDuplicateGuard } from "./duplicate-guard";
import { reconcileHealthCheckJobs } from "./schedule-reconciler";
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
import {
  assertCollectorsRegistered,
  assertStrategyRegistered,
  assertUpdateReferencesRegistered,
} from "./configuration-write-guard";

/**
 * The ONE write path for health-check configurations and system assignments.
 *
 * Every entry point that changes a configuration or an assignment (the RPC
 * router, the GitOps `Healthcheck` kind and its `System.healthchecks`
 * extension) calls these functions, so the side effects of a write - duplicate
 * guard, change log, status-cache invalidation, job scheduling, rollup
 * recompute (SLO downtimes), the `assignmentChanged` hook (satellite resync)
 * and the `healthcheck.config.changed` broadcast - can never diverge between
 * them. Authorization and input-shape concerns stay with the caller; anything
 * that happens AFTER the caller decided to write lives here.
 *
 * `healthcheck-gitops-parity.test.ts` drives the router and the GitOps kinds
 * against the same fakes and asserts identical side effects.
 */
export interface HealthCheckMutationDeps {
  /** A service wired with the config-secrets channel (writes extract secrets). */
  service: HealthCheckService;
  database: SafeDatabase<typeof schema>;
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
  catalogClient: InferClient<typeof CatalogApi>;
  /** The shared status cache; absent only in tests / before init completes. */
  cache: Pick<HealthCheckCache, "invalidateSystem" | "invalidateAllSystems"> | undefined;
  getEmitHook: () => EmitHookFn | undefined;
  /** Broadcasts `healthcheck.config.changed`; optional for tests. */
  signalService?: SignalService;
  /**
   * Recompute and persist one system's rollup `health` entity, so an
   * assignment change or a pause reaches the SLO engine immediately (closing
   * downtime that a removed/paused check was holding open). Optional for tests.
   */
  recomputeSystemRollupHealth?: (systemId: string) => Promise<void>;
  logger: Logger;
}

/** Who made a change, for the change log. */
export interface MutationActor {
  source: ConfigChangeSource;
  /** Display name (see `describeActor`); `null` when unknown. */
  name: string | null;
}

type AssociateProps = Parameters<HealthCheckService["associateSystem"]>[0];

/** The per-assignment fields compared to tell whether a write changed anything. */
type AssignmentSnapshot = Awaited<
  ReturnType<HealthCheckService["getSystemAssociations"]>
>[number];

function snapshotKey(snapshot: AssignmentSnapshot | undefined): string {
  return snapshot === undefined ? "" : JSON.stringify(snapshot);
}

export function createHealthCheckMutations(deps: HealthCheckMutationDeps) {
  const {
    service,
    database,
    registry,
    collectorRegistry,
    catalogClient,
    cache,
    getEmitHook,
    signalService,
    recomputeSystemRollupHealth,
    logger,
  } = deps;

  /** Best-effort change-log row (a failed log write never fails the mutation). */
  const logChange = async ({
    actor,
    configurationId,
    configurationName,
    systemId,
    action,
    changes,
  }: {
    actor: MutationActor;
    configurationId: string;
    configurationName?: string;
    systemId?: string;
    action: ConfigChangeAction;
    changes?: ConfigChangeEntry[];
  }) => {
    const stored = configurationName
      ? undefined
      : await service.getConfiguration(configurationId);
    const name = configurationName ?? stored?.name ?? configurationId;
    await recordConfigChange({
      db: database,
      record: {
        configurationId,
        configurationName: name,
        systemId,
        action,
        source: actor.source,
        actor: actor.name,
        changes,
      },
      onError: (error) =>
        logger.warn(
          `Failed to record health check change log for ${configurationId}: ${extractErrorMessage(error, "unknown")}`,
        ),
    });
  };

  /**
   * Fire `healthcheck.config.changed` so every client's `[[healthcheck]]`
   * cache refreshes. Best-effort: a signal failure never fails the mutation.
   */
  const broadcastConfigChanged = async (payload: {
    entity: "configuration" | "assignment";
    action: "created" | "updated" | "deleted";
    configurationId?: string;
    systemId?: string;
  }) => {
    try {
      await signalService?.broadcast(HEALTHCHECK_CONFIG_CHANGED, payload);
    } catch (error) {
      logger.warn(
        `Failed to broadcast healthcheck.config.changed signal: ${extractErrorMessage(error, "unknown")}`,
      );
    }
  };

  /** Best-effort rollup recompute for each system (never fails the mutation). */
  const recomputeRollups = async (systemIds: ReadonlyArray<string>) => {
    if (!recomputeSystemRollupHealth) return;
    for (const systemId of systemIds) {
      try {
        await recomputeSystemRollupHealth(systemId);
      } catch (error) {
        logger.warn(
          `Failed to recompute rollup health for system ${systemId}: ${extractErrorMessage(error, "unknown")}`,
        );
      }
    }
  };

  const emitAssignmentChanged = async ({
    systemId,
    configurationId,
  }: {
    systemId: string;
    configurationId: string;
  }) => {
    const emitHook = getEmitHook();
    if (emitHook) {
      await emitHook(healthCheckHooks.assignmentChanged, {
        systemId,
        configurationId,
      });
    }
  };

  /**
   * Side effects of ANY assignment write (create, update, defaults rewrite,
   * removal): drop the system's cached status, schedule its jobs when the
   * assignment runs, recompute its rollup `health` entity (an env slice or
   * check that stopped running never fires another health event, so without
   * this an SLO downtime it held stays open), tell subscribers (satellites)
   * and refresh every client.
   */
  const afterAssignmentWrite = async ({
    systemId,
    configurationId,
    enabled,
    action,
    queueManager,
  }: {
    systemId: string;
    configurationId: string;
    enabled: boolean;
    action: "updated" | "deleted";
    queueManager: QueueManager;
  }) => {
    await cache?.invalidateSystem(systemId);
    // A system-scoped reconcile only adds/updates (orphan cleanup is owned by
    // the periodic full reconcile), so it needs no lock.
    if (enabled) {
      await reconcileHealthCheckJobs({
        db: database,
        queueManager,
        catalogClient,
        logger,
        systemId,
      });
    }
    await recomputeRollups([systemId]);
    await emitAssignmentChanged({ systemId, configurationId });
    await broadcastConfigChanged({
      entity: "assignment",
      action,
      configurationId,
      systemId,
    });
  };

  /** Side effects of a configuration-level write. */
  const afterConfigurationWrite = async ({
    configurationId,
    action,
  }: {
    configurationId: string;
    action: "created" | "updated" | "deleted";
  }) => {
    // The configuration may be assigned to any system: drop every cached
    // status so the next read recomputes from fresh DB state.
    await cache?.invalidateAllSystems();
    await broadcastConfigChanged({
      entity: "configuration",
      action,
      configurationId,
    });
  };

  const guarded = <T>({
    strategyConfig,
    collectors,
    existingConfigurationId,
    write,
  }: {
    strategyConfig: Record<string, unknown>;
    collectors: ReadonlyArray<CollectorConfigEntry> | undefined;
    existingConfigurationId?: string;
    write: () => Promise<T>;
  }): Promise<T> =>
    runWithDuplicateGuard({
      database,
      collectorRegistry,
      strategyConfig,
      collectors,
      existingConfigurationId,
      write,
    });

  /**
   * Refuse a NEW configuration whose strategy or collector ids nothing is
   * registered under: it would schedule but never run. Lives here, in the one
   * write path, so the RPC router, GitOps and the AI tools cannot diverge.
   */
  const assertCreatable = ({
    strategyId,
    collectors,
  }: {
    strategyId: string;
    collectors: ReadonlyArray<{ collectorId: string }> | undefined;
  }): void => {
    assertStrategyRegistered({ strategyId, registry });
    assertCollectorsRegistered({
      collectorIds: (collectors ?? []).map((entry) => entry.collectorId),
      collectorRegistry,
    });
  };

  return {
    /** The service, for the reads a caller needs around a write. */
    service,

    async createConfiguration({
      input,
      actor,
    }: {
      input: CreateHealthCheckConfiguration;
      actor: MutationActor;
    }): Promise<HealthCheckConfiguration> {
      assertCreatable({
        strategyId: input.strategyId,
        collectors: input.collectors,
      });
      const created = await guarded({
        strategyConfig: input.config,
        collectors: input.collectors,
        write: () => service.createConfiguration(input),
      });
      await logChange({
        actor,
        configurationId: created.id,
        configurationName: created.name,
        action: "created",
      });
      await afterConfigurationWrite({
        configurationId: created.id,
        action: "created",
      });
      return created;
    },

    /**
     * Update a configuration. Returns `undefined` when it does not exist.
     * Inheriting assignments a defaults change rewrote get the full
     * assignment side effects.
     */
    async updateConfiguration({
      id,
      body,
      actor,
      queueManager,
      stored: storedInput,
      mergeSecrets = true,
      secretDiffIncoming,
      logUnchanged = true,
    }: {
      id: string;
      body: UpdateHealthCheckConfiguration;
      actor: MutationActor;
      queueManager: QueueManager;
      /** The stored row when the caller already read it (authz checks). */
      stored?: HealthCheckConfiguration;
      /** `false` for declarative writers (GitOps): an absent secret is removed. */
      mergeSecrets?: boolean;
      /** The raw incoming slice, to log "inline secret updated" markers. */
      secretDiffIncoming?: Pick<UpdateHealthCheckConfiguration, "config" | "collectors">;
      /** `false` to skip the change-log row when nothing changed (re-applied syncs). */
      logUnchanged?: boolean;
    }) {
      const stored = storedInput ?? (await service.getConfiguration(id));
      assertUpdateReferencesRegistered({
        body,
        stored,
        registry,
        collectorRegistry,
      });
      const write = () =>
        service.updateConfigurationDetailed(id, body, { mergeSecrets });
      // A changed strategy config or collector list is re-checked against the
      // other checks (never against itself); an edit that touches neither
      // cannot create a duplicate.
      const result =
        stored && (body.config || body.collectors)
          ? await guarded({
              strategyConfig: body.config ?? stored.config,
              collectors: body.collectors ?? stored.collectors,
              existingConfigurationId: id,
              write,
            })
          : await write();
      if (!result) return;
      const config = result.configuration;

      // Diff the REDACTED before/after so no secret value enters the log.
      const changes = stored
        ? [
            ...buildConfigDiff({
              before: service.redactConfiguration(stored),
              after: service.redactConfiguration(config),
            }),
            // Secret-only edits: reference NAMES and "inline secret updated"
            // markers, never a value (see config-secret-diff.ts).
            ...(await buildSecretChanges({
              strategySchema: registry.getStrategy(config.strategyId)?.config
                .schema,
              getCollectorSchema: (collectorId) =>
                collectorRegistry.getCollector(collectorId)?.collector.config
                  .schema,
              before: stored,
              after: config,
              incoming: secretDiffIncoming,
            })),
          ].slice(0, MAX_CHANGE_ENTRIES)
        : [];
      if (logUnchanged || changes.length > 0) {
        await logChange({
          actor,
          configurationId: config.id,
          configurationName: config.name,
          action: "updated",
          changes,
        });
      }
      await afterConfigurationWrite({
        configurationId: config.id,
        action: "updated",
      });
      for (const rewrite of result.propagation.rewrites) {
        await afterAssignmentWrite({
          systemId: rewrite.systemId,
          configurationId: config.id,
          enabled: rewrite.enabled,
          action: "updated",
          queueManager,
        });
      }
      return result;
    },

    /**
     * Delete a configuration (its assignments cascade). Every system it was
     * assigned to gets its rollup recomputed and an `assignmentChanged`.
     */
    async deleteConfiguration({
      id,
      actor,
    }: {
      id: string;
      actor: MutationActor;
    }): Promise<void> {
      const existing = await service.getConfiguration(id);
      const systemIds = existing
        ? await service.getAssignedSystemIds(id)
        : [];
      await service.deleteConfiguration(id);
      if (existing) {
        await logChange({
          actor,
          configurationId: id,
          configurationName: existing.name,
          action: "deleted",
        });
      }
      await afterConfigurationWrite({ configurationId: id, action: "deleted" });
      // The cascade removed these assignments: the check leaves each
      // system's worst-wins rollup and its satellites' run list.
      await recomputeRollups(systemIds);
      for (const systemId of systemIds) {
        await emitAssignmentChanged({ systemId, configurationId: id });
      }
    },

    async pauseConfiguration({
      id,
      actor,
    }: {
      id: string;
      actor: MutationActor;
    }): Promise<void> {
      await service.pauseConfiguration(id);
      await logChange({ actor, configurationId: id, action: "paused" });
      await afterConfigurationWrite({ configurationId: id, action: "updated" });
      // A paused check leaves the rollup: recompute every system it is
      // assigned to, so a degraded -> healthy transition closes the SLO
      // downtime it held open.
      if (recomputeSystemRollupHealth) {
        try {
          await recomputeRollups(await service.getSystemIdsForConfiguration(id));
        } catch (error) {
          logger.warn(
            `Failed to recompute rollup health after pausing config ${id}: ${extractErrorMessage(error, "unknown")}`,
          );
        }
      }
    },

    /**
     * Resume a configuration. Intentionally NO rollup recompute: only a fresh
     * run can tell whether the condition is still present; recomputing from
     * the last (stale) run could fabricate a brief downtime.
     */
    async resumeConfiguration({
      id,
      actor,
    }: {
      id: string;
      actor: MutationActor;
    }): Promise<void> {
      await service.resumeConfiguration(id);
      await logChange({ actor, configurationId: id, action: "resumed" });
      await afterConfigurationWrite({ configurationId: id, action: "updated" });
    },

    /**
     * Create or update an assignment. With `onlyWhenChanged` (declarative
     * re-applies), a write that left the stored assignment exactly as it was
     * records nothing and runs no side effects. Returns whether it changed.
     */
    async associateSystem({
      assignment,
      actor,
      queueManager,
      alreadyAssociated,
      configurationName,
      onlyWhenChanged = false,
    }: {
      assignment: AssociateProps;
      actor: MutationActor;
      queueManager: QueueManager;
      alreadyAssociated: boolean;
      configurationName?: string;
      onlyWhenChanged?: boolean;
    }): Promise<{ changed: boolean }> {
      const { systemId, configurationId } = assignment;
      const readSnapshot = async () => {
        const rows = await service.getSystemAssociations(systemId);
        return rows.find((row) => row.configurationId === configurationId);
      };
      const before = onlyWhenChanged ? await readSnapshot() : undefined;
      await service.associateSystem(assignment);
      if (onlyWhenChanged) {
        const after = await readSnapshot();
        if (before && snapshotKey(before) === snapshotKey(after)) {
          return { changed: false };
        }
      }
      await logChange({
        actor,
        configurationId,
        configurationName,
        systemId,
        action: alreadyAssociated ? "updated" : "assigned",
      });
      await afterAssignmentWrite({
        systemId,
        configurationId,
        enabled: assignment.enabled ?? true,
        action: "updated",
        queueManager,
      });
      return { changed: true };
    },

    /** Atomic create + assign (the 1-1 onboarding case). */
    async createAndAssign({
      input,
      actor,
      queueManager,
    }: {
      input: Parameters<HealthCheckService["createAndAssign"]>[0];
      actor: MutationActor;
      queueManager: QueueManager;
    }): Promise<HealthCheckConfiguration> {
      assertCreatable({
        strategyId: input.configuration.strategyId,
        collectors: input.configuration.collectors,
      });
      const configuration = await guarded({
        strategyConfig: input.configuration.config,
        collectors: input.configuration.collectors,
        write: () => service.createAndAssign(input),
      });
      await logChange({
        actor,
        configurationId: configuration.id,
        configurationName: configuration.name,
        action: "created",
      });
      await logChange({
        actor,
        configurationId: configuration.id,
        configurationName: configuration.name,
        systemId: input.systemId,
        action: "assigned",
      });
      await afterAssignmentWrite({
        systemId: input.systemId,
        configurationId: configuration.id,
        enabled: input.enabled ?? true,
        action: "updated",
        queueManager,
      });
      return configuration;
    },

    async disassociateSystem({
      systemId,
      configurationId,
      configurationName,
      actor,
      queueManager,
    }: {
      systemId: string;
      configurationId: string;
      configurationName?: string;
      actor: MutationActor;
      queueManager: QueueManager;
    }): Promise<void> {
      await service.disassociateSystem(systemId, configurationId);
      await logChange({
        actor,
        configurationId,
        configurationName,
        systemId,
        action: "unassigned",
      });
      await afterAssignmentWrite({
        systemId,
        configurationId,
        enabled: false,
        action: "deleted",
        queueManager,
      });
    },
  };
}

export type HealthCheckMutations = ReturnType<typeof createHealthCheckMutations>;
