import {
  emitResourceLifecycle,
  type EmitHookFn,
  type OutboxExecutor,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  HEALTHCHECK_CONFIG_CHANGED,
  healthCheckResourceTypes,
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
  type Logger,
  unknownName,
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
import {
  assertSatellitesCanRun,
  type SatelliteReadinessReader,
} from "./satellite-readiness-guard";
import {
  closeUnwatchedHealthCheckProblems,
  reconcileAfterChange,
} from "./schedule-reconciler";
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
import { assertAllowedHostsListed } from "./allowed-hosts-guard";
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
  /**
   * What the satellites report they can run (the satellite plugin's S2S read of
   * its durable per-satellite readiness). With it, assigning a check to a
   * satellite that reported it cannot run the strategy is refused. Optional for
   * tests and a core without the satellite plugin.
   */
  readSatellites?: SatelliteReadinessReader;
  logger: Logger;
}

/** Who made a change, for the change log. */
export interface MutationActor {
  source: ConfigChangeSource;
  /** Display name (see `describeActor`); `null` when unknown. */
  name: string | null;
}

type Tx = Parameters<
  Parameters<SafeDatabase<typeof schema>["transaction"]>[0]
>[0];

type AssociateProps = Parameters<HealthCheckService["associateSystem"]>[0];

/** The per-assignment fields compared to tell whether a write changed anything. */
type AssignmentSnapshot = Awaited<
  ReturnType<HealthCheckService["getSystemAssociations"]>
>[number];

function snapshotKey(snapshot: AssignmentSnapshot | undefined): string {
  return snapshot === undefined ? "" : JSON.stringify(snapshot);
}

/**
 * The top-level configuration fields a change log diff touched (`name`,
 * `config`, `collectors`, ...): the first segment of each changed path. Secret
 * markers (`secrets.*`) are part of the config they belong to.
 */
export function topLevelFieldsOf({
  changes,
}: {
  changes: ReadonlyArray<ConfigChangeEntry>;
}): string[] {
  const fields = new Set<string>();
  for (const change of changes) {
    const head = change.path.split(/[.[]/)[0] ?? change.path;
    fields.add(head === "secrets" ? "config" : head);
  }
  return [...fields];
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
    readSatellites,
    logger,
  } = deps;

  /** Refuses satellites that reported they cannot run the strategy. */
  const assertSatellitesReady = ({
    strategyId,
    satelliteIds,
  }: {
    strategyId: string;
    satelliteIds: readonly string[] | undefined;
  }) =>
    assertSatellitesCanRun({
      strategyId,
      satelliteIds,
      readSatellites,
    });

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
    const name = configurationName ?? stored?.name ?? unknownName({ thing: "check" });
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
      await signalService?.broadcast({
        signal: HEALTHCHECK_CONFIG_CHANGED,
        payload,
      });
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

  /**
   * Announce a committed configuration write on the generic `core.resource.*`
   * hooks, so a listener can react to any health-check configuration without
   * knowing the owner. One helper per event: each call carries its event and
   * the owner's type constant literally. Ids only, never record data. A no-op
   * until the plugin's `emitHook` is available. Every helper runs INSIDE the
   * write's own transaction (the service's `inTransaction` hook) and records
   * the event through `tx`, so it commits or rolls back with the write.
   */
  const announceCreated = async ({
    ids,
    tx,
  }: {
    ids: readonly string[];
    tx: OutboxExecutor;
  }) => {
    const emitHook = getEmitHook();
    if (!emitHook) return;
    await emitResourceLifecycle({
      emitHook,
      event: "created",
      resourceType: healthCheckResourceTypes.configuration,
      ids,
      tx,
    });
  };
  const announceUpdated = async ({
    ids,
    changedFields,
    tx,
  }: {
    ids: readonly string[];
    changedFields: readonly string[];
    tx: OutboxExecutor;
  }) => {
    const emitHook = getEmitHook();
    if (!emitHook) return;
    await emitResourceLifecycle({
      emitHook,
      event: "updated",
      resourceType: healthCheckResourceTypes.configuration,
      ids,
      changedFields,
      tx,
    });
  };
  const announceDeleted = async ({
    ids,
    tx,
  }: {
    ids: readonly string[];
    tx: OutboxExecutor;
  }) => {
    const emitHook = getEmitHook();
    if (!emitHook) return;
    await emitResourceLifecycle({
      emitHook,
      event: "deleted",
      resourceType: healthCheckResourceTypes.configuration,
      ids,
      tx,
    });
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
      await emitHook({
        hook: healthCheckHooks.assignmentChanged,
        payload: {
          systemId,
          configurationId,
        },
      });
    }
  };

  /** Bring the jobs and open problems of these systems in line with their checks. */
  const updateSchedule = ({
    systemIds,
    queueManager,
  }: {
    systemIds: readonly string[];
    queueManager: QueueManager;
  }) =>
    reconcileAfterChange({
      db: database,
      queueManager,
      catalogClient,
      logger,
      registry,
      systemIds,
    });

  /**
   * Side effects of ANY assignment write (create, update, defaults rewrite,
   * removal): drop the system's cached status, update its schedule, recompute its rollup `health` entity (an env slice or
   * check that stopped running never fires another health event, so without
   * this an SLO downtime it held stays open), tell subscribers (satellites)
   * and refresh every client.
   */
  const afterAssignmentWrite = async ({
    systemId,
    configurationId,
    action,
    queueManager,
    scheduleUpdated = false,
  }: {
    systemId: string;
    configurationId: string;
    action: "updated" | "deleted";
    queueManager: QueueManager;
    /** The caller already updated the schedule of this system. */
    scheduleUpdated?: boolean;
  }) => {
    await cache?.invalidateSystem(systemId);
    // Also when it was turned off or removed: its jobs and problems go.
    if (!scheduleUpdated) await updateSchedule({ systemIds: [systemId], queueManager });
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
   * write path, so the RPC router, GitOps and the AI tools cannot diverge. The
   * same goes for a check whose credentials could be sent anywhere
   * (allowed-hosts-guard.ts).
   */
  const assertCreatable = ({
    configuration,
  }: {
    configuration: CreateHealthCheckConfiguration;
  }): void => {
    assertStrategyRegistered({ strategyId: configuration.strategyId, registry });
    assertCollectorsRegistered({
      collectorIds: (configuration.collectors ?? []).map((entry) => entry.collectorId),
      collectorRegistry,
    });
    assertAllowedHostsListed({
      next: configuration,
      stored: undefined,
      registry,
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
      assertCreatable({ configuration: input });
      const created = await guarded({
        strategyConfig: input.config,
        collectors: input.collectors,
        write: () =>
          service.createConfiguration(input, {
            inTransaction: ({ tx, id }) => announceCreated({ ids: [id], tx }),
          }),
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
      if (stored && (body.strategyId || body.config || body.collectors)) {
        const strategyId = body.strategyId ?? stored.strategyId;
        const incoming = {
          config: body.config ?? stored.config,
          collectors: body.collectors ?? stored.collectors,
        };
        const effective = mergeSecrets
          ? await service.restoreSecretsForValidation({
              existingConfigurationId: id,
              strategyId,
              ...incoming,
            })
          : incoming;
        assertAllowedHostsListed({
          next: { strategyId, ...effective },
          stored,
          registry,
          collectorRegistry,
        });
      }
      // Diff the REDACTED before/after so no secret value enters the log.
      // Computed inside the write transaction (the announcement depends on it)
      // and reused for the change log afterwards.
      let changes: ConfigChangeEntry[] = [];
      const write = () =>
        service.updateConfigurationDetailed(id, body, {
          mergeSecrets,
          inTransaction: async ({ tx, configuration }) => {
            changes = stored
              ? [
                  ...buildConfigDiff({
                    before: service.redactConfiguration(stored),
                    after: service.redactConfiguration(configuration),
                  }),
                  // Secret-only edits: reference NAMES and "inline secret
                  // updated" markers, never a value (see config-secret-diff.ts).
                  ...(await buildSecretChanges({
                    strategySchema: registry.getStrategy(
                      configuration.strategyId,
                    )?.config.schema,
                    getCollectorSchema: (collectorId) =>
                      collectorRegistry.getCollector(collectorId)?.collector
                        .config.schema,
                    before: stored,
                    after: configuration,
                    incoming: secretDiffIncoming,
                  })),
                ].slice(0, MAX_CHANGE_ENTRIES)
              : [];
            // An update that changed nothing (a re-applied GitOps sync)
            // announces nothing. Without a stored row to diff against, the
            // fields are unknown.
            if (!stored || changes.length > 0) {
              await announceUpdated({
                ids: [configuration.id],
                changedFields: topLevelFieldsOf({ changes }),
                tx,
              });
            }
          },
        });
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
      // The interval is part of the recurring job, and a push check has none.
      const scheduleChanged =
        !stored ||
        stored.intervalSeconds !== config.intervalSeconds ||
        stored.strategyId !== config.strategyId;
      // One reconcile for all of them: each one reads the whole catalog and queue.
      const rewritten = result.propagation.rewrites.map((rewrite) => rewrite.systemId);
      const rescheduled = [
        ...new Set([
          ...(scheduleChanged ? await service.getAssignedSystemIds(config.id) : []),
          ...rewritten,
        ]),
      ];
      if (rescheduled.length > 0) {
        await updateSchedule({ systemIds: rescheduled, queueManager });
      }
      for (const rewrite of result.propagation.rewrites) {
        await afterAssignmentWrite({
          systemId: rewrite.systemId,
          configurationId: config.id,
          action: "updated",
          queueManager,
          scheduleUpdated: true,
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
      queueManager,
    }: {
      id: string;
      actor: MutationActor;
      queueManager: QueueManager;
    }): Promise<void> {
      const existing = await service.getConfiguration(id);
      const systemIds = existing
        ? await service.getAssignedSystemIds(id)
        : [];
      // Only a row that existed was deleted.
      await service.deleteConfiguration(id, {
        inTransaction: existing
          ? ({ tx }) => announceDeleted({ ids: [id], tx })
          : undefined,
      });
      if (existing) {
        await logChange({
          actor,
          configurationId: id,
          configurationName: existing.name,
          action: "deleted",
        });
      }
      await afterConfigurationWrite({ configurationId: id, action: "deleted" });
      await updateSchedule({ systemIds, queueManager });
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
      const before = await service.getConfiguration(id);
      // Pausing a missing or already paused check announces nothing.
      await service.pauseConfiguration(id, {
        inTransaction:
          before && !before.paused
            ? ({ tx }) =>
                announceUpdated({ ids: [id], changedFields: ["paused"], tx })
            : undefined,
      });
      await logChange({ actor, configurationId: id, action: "paused" });
      await afterConfigurationWrite({ configurationId: id, action: "updated" });
      // No run will clear what the check reported: its problems are over.
      try {
        await closeUnwatchedHealthCheckProblems({
          db: database,
          catalogClient,
          logger,
          systemIds: await service.getAssignedSystemIds(id),
        });
      } catch (error) {
        logger.warn(
          `Could not close the problems of paused health check ${id}; the next reconcile does: ${extractErrorMessage(error, "unknown")}`,
        );
      }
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
      const before = await service.getConfiguration(id);
      // Resuming a missing or already running check announces nothing.
      await service.resumeConfiguration(id, {
        inTransaction: before?.paused
          ? ({ tx }) =>
              announceUpdated({ ids: [id], changedFields: ["paused"], tx })
          : undefined,
      });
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
      if (assignment.satelliteIds && assignment.satelliteIds.length > 0) {
        const stored = await service.getConfiguration(configurationId);
        if (stored) {
          await assertSatellitesReady({
            strategyId: stored.strategyId,
            satelliteIds: assignment.satelliteIds,
          });
        }
      }
      const readSnapshot = async ({ executor }: { executor?: Tx } = {}) => {
        const rows = await service.getSystemAssociations(systemId, executor);
        return rows.find((row) => row.configurationId === configurationId);
      };
      const before = onlyWhenChanged ? await readSnapshot() : undefined;
      let unchanged = false;
      await service.associateSystem(assignment, {
        inTransaction: async ({ tx }) => {
          // The re-read runs on the write's own transaction, so it sees the
          // row this call just wrote.
          if (onlyWhenChanged) {
            const after = await readSnapshot({ executor: tx });
            if (before && snapshotKey(before) === snapshotKey(after)) {
              unchanged = true;
              return;
            }
          }
          // An assignment is part of the configuration it belongs to.
          await announceUpdated({
            ids: [configurationId],
            changedFields: ["assignments"],
            tx,
          });
        },
      });
      if (unchanged) return { changed: false };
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
      assertCreatable({ configuration: input.configuration });
      await assertSatellitesReady({
        strategyId: input.configuration.strategyId,
        satelliteIds: input.satelliteIds,
      });
      const configuration = await guarded({
        strategyConfig: input.configuration.config,
        collectors: input.configuration.collectors,
        write: () =>
          service.createAndAssign(input, {
            inTransaction: ({ tx, id }) => announceCreated({ ids: [id], tx }),
          }),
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
      await service.disassociateSystem(systemId, configurationId, {
        // An assignment is part of the configuration it belongs to.
        inTransaction: ({ tx }) =>
          announceUpdated({
            ids: [configurationId],
            changedFields: ["assignments"],
            tx,
          }),
      });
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
        action: "deleted",
        queueManager,
      });
    },
  };
}

export type HealthCheckMutations = ReturnType<typeof createHealthCheckMutations>;
