import {
  SLO_STATUS_CHANGED,
  type CreateSloObjectiveInput,
  type SloObjective,
  type UpdateSloObjectiveInput,
} from "@checkstack/slo-common";
import type { SignalService } from "@checkstack/signal-common";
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
  }) => Promise<SloObjective | undefined>;
  /** `false` when no objective has the id. */
  delete: (args: { id: string }) => Promise<boolean>;
  /** The objective, `undefined` when no objective has the id. */
  get: (args: { id: string }) => Promise<SloObjective | undefined>;
}

/** The engine surface the write path needs (reconcile + status). */
export type SloWriteEngine = Pick<SloEngine, "reconcileObjective" | "computeStatus">;
/** The service surface the write path needs. */
export type SloWriteService = Pick<
  SloService,
  "createObjective" | "updateObjective" | "deleteObjective" | "getObjective"
>;

export function createSloObjectiveWrites({
  service,
  engine,
  cache,
  signalService,
  listAssignedCheckIds,
}: {
  service: SloWriteService;
  engine: SloWriteEngine;
  cache: Pick<SloCache, "invalidateForMutation">;
  signalService: Pick<SignalService, "broadcast">;
  listAssignedCheckIds: ListAssignedCheckIds;
}): SloObjectiveWrites {
  // Mutation invariant: db.write -> reconcile -> cache.invalidate (await) ->
  // signals.emit.
  const reconcileAndAnnounce = async (objective: SloObjective) => {
    // If the system is already down with no open event, open one now.
    await engine.reconcileObjective({ objective });
    const status = await engine.computeStatus({ objective });
    await cache.invalidateForMutation({
      objectiveId: objective.id,
      systemId: objective.systemId,
    });
    await signalService.broadcast(SLO_STATUS_CHANGED, {
      systemId: objective.systemId,
      objectiveId: objective.id,
      budgetRemainingPercent: status.errorBudgetRemainingPercent,
      isBreaching: status.isBreaching,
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
      const objective = await service.createObjective({ input });
      try {
        await reconcileAndAnnounce(objective);
      } catch (error) {
        logger.warn(
          `createObjective: objective ${objective.id} committed, but post-create reconcile/notify failed: ${String(error)}`,
        );
      }
      return objective;
    },

    update: async ({ input }) => {
      const objective = await service.updateObjective({ input });
      if (!objective) return;
      await reconcileAndAnnounce(objective);
      return objective;
    },

    get: ({ id }) => service.getObjective({ id }),

    delete: async ({ id }) => {
      // Look up the objective first so the per-system cache entry can be
      // targeted; after the delete there is no way to know the system.
      const existing = await service.getObjective({ id });
      const success = await service.deleteObjective({ id });
      if (success && existing) {
        await cache.invalidateForMutation({
          objectiveId: existing.id,
          systemId: existing.systemId,
        });
        // Announce the removal so triage and the system hub drop the
        // objective's issues now (a deleted objective no longer breaches).
        await signalService.broadcast(SLO_STATUS_CHANGED, {
          systemId: existing.systemId,
          objectiveId: existing.id,
          budgetRemainingPercent: 100,
          isBreaching: false,
        });
      }
      return success;
    },
  };
}
