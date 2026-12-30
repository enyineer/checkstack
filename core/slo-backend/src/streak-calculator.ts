import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { Logger } from "@checkstack/common";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import {
  readPublishedSloEntityState,
  writeSloEntity,
  type PublishedSloBudget,
  type SloEntitySerializer,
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
  /**
   * Per-objective critical section around the entity write (the same one the
   * budget writer uses), so the daily publish and a concurrent downtime
   * publish cannot emit one crossing twice. Identity when omitted.
   */
  serialize?: SloEntitySerializer;
  /** Called after each published budget, like the budget writer's. */
  onPublished?: (args: PublishedSloBudget) => Promise<void>;
}) {
  const { service, engine, logger, getSloEntity } = deps;
  const serialize: SloEntitySerializer =
    deps.serialize ?? (({ fn }) => fn());

  const objectives = await service.listObjectives();
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  for (const objective of objectives) {
    try {
      // Record a missed downtime or recovery first, so the values of the day
      // are right. When that is not possible now, the recorded downtime counts.
      try {
        await engine.reconcileObjective({ objective });
      } catch (error) {
        logger.warn(`SLO ${objective.id}: could not reconcile the downtime`, { error });
      }

      const evaluatedAt = new Date();
      // Stored and announced below, so an incomplete answer is not good enough.
      const status = await engine.computeStatus({ objective, requireComplete: true });
      const budgetEvaluation = {
        objectiveId: objective.id,
        budgetRemainingPercent: status.errorBudgetRemainingPercent,
        evaluatedAt,
      };
      // First evaluation of this objective: record the baseline OUTSIDE the
      // critical section, so the entity's `prev` read inside it never falls
      // back to the live (RPC) computation.
      const published = await service.getBudgetEvaluations([objective.id]);
      if (!published.has(objective.id)) {
        await service.publishBudgetEvaluation(budgetEvaluation);
      }

      const streak = await service.getStreak({
        objectiveId: objective.id,
      });

      // 1. Persist the daily snapshot and 2. move the streak on (if meeting the
      //    target, increment; else reset), once per objective and day
      //    AND surface the recomputed `slo` entity, driven through
      //    `handle.mutate` (§10.7). The REAL `slo_streaks` write runs INSIDE
      //    `apply` (the plugin's own write) so the framework snapshots `prev`
      //    via the COMPUTED `read` BEFORE the streak flips, then emits
      //    `ENTITY_CHANGED`. Operators author budget/streak thresholds as
      //    `numeric_state` conditions over this state (§9.2). The change is a
      //    no-op (no emit) when neither budget nor streak moved.
      await serialize({
        objectiveId: objective.id,
        fn: () =>
          writeSloEntity({
            handle: getSloEntity?.(),
            objectiveId: objective.id,
            apply: async () => {
              let change: "increment" | "reset" | "keep" = "keep";
              if (status.isBreaching) {
                if ((streak?.currentStreak ?? 0) > 0) change = "reset";
              } else if (!status.hasOpenDowntime) {
                change = "increment";
              }
              const { recorded } = await service.recordDay({
                snapshot: {
                  objectiveId: objective.id,
                  date: today,
                  availabilityPercent: status.currentAvailability ?? 100,
                  budgetConsumedMinutes: status.errorBudgetConsumedMinutes,
                  budgetRemainingPercent: status.errorBudgetRemainingPercent,
                  burnRate: status.burnRate ?? null,
                  streakDays: streak?.currentStreak ?? 0,
                },
                streak: change,
              });
              if (recorded && change === "reset") {
                logger.info(
                  `SLO ${objective.id}: Streak broken at ${streak?.currentStreak} days`,
                );
              }
              // Publish the budget evaluated above, then re-assemble the view
              // from the POST-write tables (database reads only) so the emitted
              // `next` reflects the updated streak and the new budget.
              await service.publishBudgetEvaluation(budgetEvaluation);
              const next = await readPublishedSloEntityState({
                service,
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
          }),
      });
      // The period moves on without any downtime write, so this is where an SLO
      // that is met again (or is missed after a change) is noticed at the latest.
      await deps.onPublished?.({
        ...budgetEvaluation,
        availability: status.currentAvailability,
      });
    } catch (error) {
      logger.error(
        `Failed to process daily snapshot for objective ${objective.id}`,
        { error },
      );
    }
  }
}
