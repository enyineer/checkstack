import { sloContract } from "@checkstack/slo-common";
import {
  type RpcClient,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { SloCache } from "./cache";
import type { SloObjectiveWrites } from "./objective-writes";
import { filterSloRowsForCaller, readableObjectiveIds } from "./read-access";

export function createRouter({
  service,
  engine,
  rpcClient,
  cache,
  writes,
}: {
  service: SloService;
  engine: SloEngine;
  rpcClient: RpcClient;
  cache: SloCache;
  /** The shared objective write path (see ./objective-writes.ts). */
  writes: SloObjectiveWrites;
}) {
  const os = implementContract(sloContract);

  // Self-heal a missed recovery before reporting status. Closing a downtime
  // window relies on a transient health-recovery edge (`onEntityChanged`), and
  // that edge is never emitted when the offending check is fixed, paused,
  // deleted, or unassigned (those only invalidate the read cache) — and can be
  // lost even on a plain edit if the single change delivery fails. The result
  // is an orphaned open window that lingers until the once-daily reconcile.
  // `computeStatus` already ignores such rows for the budget, but the row still
  // shows as "ongoing" in the events list, so reconcile against live health on
  // the user-facing read. Cheap no-op when there are no open events.
  const computeStatusFresh = async (
    objective: Parameters<typeof engine.computeStatus>[0]["objective"],
  ): ReturnType<typeof engine.computeStatus> => {
    await engine.reconcileOrphanedDowntime({ objective });
    return engine.computeStatus({ objective });
  };

  return os.router({
    // =========================================================================
    // OBJECTIVES
    // =========================================================================

    listObjectives: os.listObjectives.handler(async ({ input, context }) => {
      const { objectives } = await cache.wrapList(async () => {
        const objectives = await service.listObjectives();
        const results = await Promise.all(
          objectives.map(async (objective) => ({
            objective,
            status: await computeStatusFresh(objective),
          })),
        );
        return { objectives: results };
      });
      // The cached list is caller-independent; narrow it per caller AFTER the
      // cache so team-private SLOs / systems never reach unauthorized callers.
      // The `systemIds` filter is a set lookup over the cached rows.
      const wanted = input?.systemIds ? new Set(input.systemIds) : undefined;
      return {
        objectives: await filterSloRowsForCaller({
          user: context.user,
          auth: context.auth,
          rows: wanted
            ? objectives.filter((row) => wanted.has(row.objective.systemId))
            : objectives,
          getSystemId: (row) => row.objective.systemId,
          getObjectiveId: (row) => row.objective.id,
        }),
      };
    }),

    getObjective: os.getObjective.handler(async ({ input }) => {
      const result = await cache.wrapObjective(input.id, async () => {
        const objective = await service.getObjective({ id: input.id });
        if (!objective) {
          return null;
        }
        const status = await computeStatusFresh(objective);
        return { objective, status };
      });
      // Private systems propagate in the platform's `idParam` gate (an SLO of a
      // system the caller cannot reach is refused before this handler runs).
      return result;
    }),

    getObjectivesForSystem: os.getObjectivesForSystem.handler(
      async ({ input, context }) => {
        const entries = await cache.wrapSystem(input.systemId, async () => {
          const objectives = await service.getObjectivesForSystem({
            systemId: input.systemId,
          });
          return Promise.all(
            objectives.map(async (objective) => ({
              objective,
              status: await computeStatusFresh(objective),
            })),
          );
        });
        // The parent gate authorized the SYSTEM; a team-private SLO on it is
        // still hidden from callers who cannot read it (after the shared
        // cache, which holds every objective of the system).
        const readable = await readableObjectiveIds({
          user: context.user,
          auth: context.auth,
          ids: entries.map((entry) => entry.objective.id),
        });
        return entries.filter((entry) => readable.has(entry.objective.id));
      },
    ),

    getBulkObjectivesForSystems: os.getBulkObjectivesForSystems.handler(
      async ({ input, context }) => {
        // Per-entity caching: see ./cache.ts for the invalidation contract.
        const systems: Record<
          string,
          Array<{
            objective: Awaited<ReturnType<typeof service.getObjective>> & {};
            status: Awaited<ReturnType<typeof engine.computeStatus>>;
          }>
        > = {};

        await Promise.all(
          input.systemIds.map(async (systemId) => {
            systems[systemId] = await cache.wrapSystem(systemId, async () => {
              const objectives = await service.getObjectivesForSystem({
                systemId,
              });
              return Promise.all(
                objectives.map(async (objective) => ({
                  objective,
                  status: await computeStatusFresh(objective),
                })),
              );
            });
          }),
        );

        // One batched readability check over every objective of every
        // system: team-private SLOs stay hidden from callers who cannot read
        // them (the parentRecord gate only authorized the systems).
        const readable = await readableObjectiveIds({
          user: context.user,
          auth: context.auth,
          ids: Object.values(systems).flatMap((entries) =>
            entries.map((entry) => entry.objective.id),
          ),
        });
        return {
          systems: Object.fromEntries(
            Object.entries(systems).map(([systemId, entries]) => [
              systemId,
              entries.filter((entry) => readable.has(entry.objective.id)),
            ]),
          ),
        };
      },
    ),

    // Writes go through the shared write path (also used by the GitOps `SLO`
    // kind) so validation and side effects are identical; only the RPC error
    // mapping lives here.
    createObjective: os.createObjective.handler(async ({ input, context }) =>
      writes.create({ input, logger: context.logger }),
    ),

    updateObjective: os.updateObjective.handler(async ({ input }) => {
      const objective = await writes.update({ input });
      if (!objective) {
        throw notFound({ what: "SLO objective" });
      }
      return objective;
    }),

    deleteObjective: os.deleteObjective.handler(async ({ input }) => ({
      success: await writes.delete({ id: input.id }),
    })),

    // =========================================================================
    // DOWNTIME EVENTS & SNAPSHOTS
    // =========================================================================

    getDowntimeEvents: os.getDowntimeEvents.handler(async ({ input }) => {
      // Self-heal a missed recovery before listing: an orphaned open window
      // (system long since healthy, but the recovery edge was never delivered)
      // would otherwise render as "ongoing" here forever — the exact mismatch
      // where status reads 100% but the list still shows a live downtime.
      const objective = await service.getObjective({ id: input.objectiveId });
      if (objective) {
        await engine.reconcileOrphanedDowntime({ objective });
      }
      const events = await service.getRecentDowntimeEvents({
        objectiveId: input.objectiveId,
        limit: input.limit ?? 50,
      });
      return { events };
    }),

    getDailySnapshots: os.getDailySnapshots.handler(async ({ input }) => {
      const snapshots = await service.getDailySnapshots({
        objectiveId: input.objectiveId,
        startDate: input.startDate,
        endDate: input.endDate,
      });
      return { snapshots };
    }),

    // =========================================================================
    // STREAKS & ACHIEVEMENTS
    // =========================================================================

    getStreaks: os.getStreaks.handler(async ({ context }) => {
      const streaks = await service.getAllStreaks();
      return {
        streaks: await filterSloRowsForCaller({
          user: context.user,
          auth: context.auth,
          rows: streaks,
          getSystemId: (s) => s.systemId,
          getObjectiveId: (s) => s.objectiveId,
        }),
      };
    }),

    getAchievements: os.getAchievements.handler(async ({ input, context }) => {
      // Achievements are SYSTEM-level rows (no objective id): the same
      // visibility rule as `getRecentMilestones`, which lists the same rows
      // across systems.
      const achievements = await filterSloRowsForCaller({
        user: context.user,
        auth: context.auth,
        rows: await service.getAchievements({ systemId: input.systemId }),
        getSystemId: (achievement) => achievement.systemId,
      });
      return { achievements };
    }),

    getRecentMilestones: os.getRecentMilestones.handler(
      async ({ input, context }) => {
        // Only milestones of systems the caller can read (no system names or ids
        // of team-private systems leak through the aggregate feed).
        const achievements = await filterSloRowsForCaller({
          user: context.user,
          auth: context.auth,
          rows: await service.getRecentMilestones({
            limit: input.limit ?? 20,
          }),
          getSystemId: (a) => a.systemId,
        });

        // Collect unique system IDs for batch lookup
        const uniqueSystemIds = [...new Set(achievements.map((a) => a.systemId))];
        const systemNameMap = new Map<string, string>();

        // Resolve system names via catalog RPC
        const catalogClient = rpcClient.forPlugin(CatalogApi);
        await Promise.all(
          uniqueSystemIds.map(async (systemId) => {
            try {
              const system = await catalogClient.getSystem({ systemId });
              if (system?.name) {
                systemNameMap.set(systemId, system.name);
              }
            } catch {
              // Silently skip — system may have been deleted
            }
          }),
        );

        return {
          milestones: achievements.map((a) => ({
            systemId: a.systemId,
            systemName: systemNameMap.get(a.systemId),
            achievement: a.achievement,
            unlockedAt: a.unlockedAt,
          })),
        };
      },
    ),
  });
}
