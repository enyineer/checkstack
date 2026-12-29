import {
  SLO_STATUS_CHANGED,
  sloResourceTypes,
  type CreateSloObjectiveInput,
  type SloObjective,
  type UpdateSloObjectiveInput,
} from "@checkstack/slo-common";
import type { SignalService } from "@checkstack/signal-common";
import { emitResourceLifecycle, type EmitHookFn } from "@checkstack/backend-api";
import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { SloCache } from "./cache";
import {
  assertHealthCheckOnSystem,
  type ListAssignedCheckIds,
} from "./check-assignment";

/** Both the RPC logger and the GitOps reconcile logger satisfy this. */
type WriteLogger = { warn: (message: string) => void };

/**
 * The ONE write path for SLO objectives. The RPC router and the GitOps `SLO`
 * kind both call these, so validation (the check-on-system assertion) and the
 * post-write side effects (initial downtime reconcile, cache invalidation,
 * `SLO_STATUS_CHANGED` broadcast) can never diverge between the two callers.
 * Caller-specific concerns (RPC error mapping such as `notFound`, GitOps
 * provenance and logging) stay with the caller.
 */
export interface SloObjectiveWrites {
  create: (args: {
    input: CreateSloObjectiveInput;
    logger: WriteLogger;
  }) => Promise<SloObjective>;
  /** `undefined` when no objective has the id. */
  update: (args: {
    input: UpdateSloObjectiveInput;
    /**
     * The check that replaces a deleted one the objective measured. The API
     * cannot change the check, so only a caller that knows both may pass it.
     */
    healthCheckConfigurationId?: string;
  }) => Promise<SloObjective | undefined>;
  /** `false` when no objective has the id. */
  delete: (args: { id: string }) => Promise<boolean>;
  /** The objective, `undefined` when no objective has the id. */
  get: (args: { id: string }) => Promise<SloObjective | undefined>;
}

/** The engine surface the write path needs. */
export type SloWriteEngine = Pick<SloEngine, "reconcileObjective" | "publishBudget">;
/** The service surface the write path needs. */
export type SloWriteService = Pick<
  SloService,
  "createObjective" | "updateObjective" | "deleteObjective" | "getObjective"
>;

/** Objective fields compared to name what an update changed. */
const COMPARED_FIELDS = [
  "systemId",
  "healthCheckConfigurationId",
  "target",
  "windowDays",
  "dependencyExclusion",
  "excludedDependencyIds",
  "excludeMaintenanceWindows",
  "burnRateThresholds",
] as const;

/** The top-level fields that differ between two versions of an objective. */
export function changedObjectiveFields({
  before,
  after,
}: {
  before: SloObjective;
  after: SloObjective;
}): string[] {
  return COMPARED_FIELDS.filter(
    (field) => JSON.stringify(before[field] ?? null) !== JSON.stringify(after[field] ?? null),
  );
}

/**
 * Delete every objective of a system (the system was deleted from the
 * catalog) and announce the ids that were actually deleted.
 */
export async function deleteObjectivesOfSystem({
  service,
  emitHook,
  systemId,
}: {
  service: Pick<SloService, "deleteObjectivesForSystem">;
  emitHook: EmitHookFn;
  systemId: string;
}): Promise<string[]> {
  // The event is recorded through the delete's own transaction, so a delete
  // that rolls back announces nothing and one that commits is never lost.
  return service.deleteObjectivesForSystem({
    systemId,
    inTransaction: ({ tx, ids }) =>
      emitResourceLifecycle({
        emitHook,
        event: "deleted",
        resourceType: sloResourceTypes.slo,
        ids,
        tx,
      }),
  });
}

export function createSloObjectiveWrites({
  service,
  engine,
  cache,
  signalService,
  listAssignedCheckIds,
  emitHook,
  logger: writesLogger,
}: {
  service: SloWriteService;
  engine: SloWriteEngine;
  cache: Pick<SloCache, "invalidateForMutation">;
  signalService: Pick<SignalService, "broadcast">;
  listAssignedCheckIds: ListAssignedCheckIds;
  /** Announces `core.resource.*` for the `slo.slo` type after each committed write. */
  emitHook: EmitHookFn;
  logger: WriteLogger;
}): SloObjectiveWrites {
  // Mutation invariant: db.write -> reconcile -> cache.invalidate (await) ->
  // signals.emit.
  const reconcileAndAnnounce = async (objective: SloObjective) => {
    // Record a downtime that is already going on.
    try {
      await engine.reconcileObjective({ objective });
    } catch (error) {
      // The write is committed. The periodic reconcile catches up.
      writesLogger.warn(
        `SLO ${objective.id}: saved, but its current downtime could not be checked: ${String(error)}`,
      );
    }
    // A new target or period can miss or meet the SLO at once.
    await engine.publishBudget({ objectiveId: objective.id });
    await cache.invalidateForMutation({
      objectiveId: objective.id,
      systemId: objective.systemId,
    });
    await signalService.broadcast({
      signal: SLO_STATUS_CHANGED,
      payload: {
        systemId: objective.systemId,
        objectiveId: objective.id,
      },
    });
  };

  return {
    create: async ({ input, logger }) => {
      await assertHealthCheckOnSystem({
        systemId: input.systemId,
        healthCheckConfigurationId: input.healthCheckConfigurationId,
        listAssignedCheckIds,
      });
      // The objective (+ its streak row) is committed atomically here. Once it
      // returns the create has SUCCEEDED: the post-commit steps are
      // best-effort and must never turn a committed create into an error.
      // The `core.resource.created` event is recorded through the same
      // transaction as the rows (the service calls the hook last).
      const objective = await service.createObjective({
        input,
        inTransaction: ({ tx, id }) =>
          emitResourceLifecycle({
            emitHook,
            event: "created",
            resourceType: sloResourceTypes.slo,
            ids: [id],
            tx,
          }),
      });
      try {
        await reconcileAndAnnounce(objective);
      } catch (error) {
        logger.warn(
          `createObjective: objective ${objective.id} committed, but post-create reconcile/notify failed: ${String(error)}`,
        );
      }
      return objective;
    },

    update: async ({ input, healthCheckConfigurationId }) => {
      const before = await service.getObjective({ id: input.id });
      if (before) {
        await assertHealthCheckOnSystem({
          systemId: before.systemId,
          healthCheckConfigurationId,
          listAssignedCheckIds,
        });
      }
      // The event is recorded through the update's own transaction. A no-op
      // update (nothing differs) announces nothing.
      const objective = await service.updateObjective({
        input,
        healthCheckConfigurationId,
        inTransaction: async ({ tx, objective: updated }) => {
          const changedFields = before
            ? changedObjectiveFields({ before, after: updated })
            : [];
          if (before && changedFields.length === 0) return;
          await emitResourceLifecycle({
            emitHook,
            event: "updated",
            resourceType: sloResourceTypes.slo,
            ids: [updated.id],
            changedFields,
            tx,
          });
        },
      });
      if (!objective) return;
      await reconcileAndAnnounce(objective);
      return objective;
    },

    get: ({ id }) => service.getObjective({ id }),

    delete: async ({ id }) => {
      // Look up the objective first so the per-system cache entry can be
      // targeted; after the delete there is no way to know the system.
      const existing = await service.getObjective({ id });
      // The event is recorded through the delete's own transaction.
      const success = await service.deleteObjective({
        id,
        inTransaction: ({ tx }) =>
          emitResourceLifecycle({
            emitHook,
            event: "deleted",
            resourceType: sloResourceTypes.slo,
            ids: [id],
            tx,
          }),
      });
      if (success && existing) {
        await cache.invalidateForMutation({
          objectiveId: existing.id,
          systemId: existing.systemId,
        });
        // Announce the removal so triage and the system hub drop the
        // objective's issues now (a deleted objective no longer breaches).
        await signalService.broadcast({
          signal: SLO_STATUS_CHANGED,
          payload: {
            systemId: existing.systemId,
            objectiveId: existing.id,
          },
        });
      }
      return success;
    },
  };
}
