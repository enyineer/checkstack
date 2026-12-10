import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { Logger } from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend";
import {
  computeSloEntityState,
  writeSloEntity,
  type SloEntityState,
} from "./slo-entity";

/**
 * Main daily snapshot and streak calculation logic.
 * For each objective:
 * 1. Compute current SLO status
 * 2. Persist a daily snapshot for trend charts
 * 3. Update streak counter (increment if meeting target, reset if breaching)
 */
export async function runDailySnapshotJob(deps: {
  service: SloService;
  engine: SloEngine;
  logger: Logger;
  getSloEntity?: () => EntityHandle<SloEntityState> | undefined;
}) {
  const { service, engine, logger, getSloEntity } = deps;

  const objectives = await service.listObjectives();
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  for (const objective of objectives) {
    try {
      // Hygiene: reconcile missed-recovery orphans (open events on healthy
      // systems) before snapshotting, so the trend reflects reality. The event
      // is closed at its actual recovery time (preserving genuine downtime), or
      // deleted only if that time can't be resolved. computeStatus is already
      // immune to a still-open orphan, but this records the real downtime.
      await engine.reconcileOrphanedDowntime({ objective });

      const status = await engine.computeStatus({ objective });

      // 1. Persist daily snapshot
      const streak = await service.getStreak({
        objectiveId: objective.id,
      });
      await service.insertDailySnapshot({
        snapshot: {
          objectiveId: objective.id,
          date: today,
          availabilityPercent: status.currentAvailability ?? 100,
          budgetConsumedMinutes: status.errorBudgetConsumedMinutes,
          budgetRemainingPercent: status.errorBudgetRemainingPercent,

          burnRate: status.burnRate ?? null,
          streakDays: streak?.currentStreak ?? 0,
        },
      });

      // 2. Update streak (if currently meeting target, increment; else reset)
      //    AND surface the recomputed `slo` entity, driven through
      //    `handle.mutate` (§10.7). The REAL `slo_streaks` write runs INSIDE
      //    `apply` (the plugin's own write) so the framework snapshots `prev`
      //    via the COMPUTED `read` BEFORE the streak flips, then emits
      //    `ENTITY_CHANGED`. Operators author budget/streak thresholds as
      //    `numeric_state` conditions over this state (§9.2). The change is a
      //    no-op (no emit) when neither budget nor streak moved.
      await writeSloEntity({
        handle: getSloEntity?.(),
        objectiveId: objective.id,
        apply: async () => {
          if (!status.isBreaching && !status.hasOpenDowntime) {
            await service.incrementStreak({ objectiveId: objective.id });
          } else if (status.isBreaching) {
            const currentStreak = streak?.currentStreak ?? 0;
            if (currentStreak > 0) {
              await service.resetStreak({ objectiveId: objective.id });
              logger.info(
                `SLO ${objective.id}: Streak broken at ${currentStreak} days`,
              );
            }
          }
          // Re-assemble the computed view from the POST-write tables so the
          // emitted `next` reflects the updated streak + recomputed budget.
          const next = await computeSloEntityState({
            service,
            engine,
            objectiveId: objective.id,
          });
          if (next) return next;
          // The objective vanished mid-cycle (raced delete). Fall back to a
          // view from the in-hand objective + post-write streak so `apply`
          // still returns a valid state and the mutate is a no-op.
          const freshStreak = await service.getStreak({
            objectiveId: objective.id,
          });
          return {
            objectiveId: objective.id,
            systemId: objective.systemId,
            target: objective.target,
            budgetRemainingPercent: status.errorBudgetRemainingPercent,
            currentStreak: freshStreak?.currentStreak ?? 0,
            bestStreak: freshStreak?.bestStreak ?? 0,
          };
        },
        onError: (error) =>
          logger.warn(
            `Failed to surface slo entity for objective ${objective.id}`,
            { error },
          ),
      });
    } catch (error) {
      logger.error(
        `Failed to process daily snapshot for objective ${objective.id}`,
        { error },
      );
    }
  }
}
