import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { Logger, EmitHookFn } from "@checkstack/backend-api";
import { sloHooks } from "./hooks";

/**
 * Core logic for the weekly SLO digest.
 * Computes status for all objectives, categorizes them, and emits the digest hook.
 */
export async function runWeeklyDigest(deps: {
  service: SloService;
  engine: SloEngine;
  logger: Logger;
  emitHook: EmitHookFn;
}) {
  const { service, engine, logger, emitHook } = deps;

  const objectives = await service.listObjectives();
  if (objectives.length === 0) {
    logger.info("No SLO objectives — skipping weekly digest.");
    return;
  }

  // Compute status for all objectives
  const statuses = await Promise.all(
    objectives.map(async (obj) => ({
      objective: obj,
      status: await engine.computeStatus({ objective: obj }),
    })),
  );

  // Categorize
  const breachingCount = statuses.filter(
    (s) => s.status.isBreaching,
  ).length;
  const atRiskCount = statuses.filter(
    (s) =>
      !s.status.isBreaching &&
      s.status.errorBudgetRemainingPercent <= 20,
  ).length;
  const healthyCount = statuses.filter(
    (s) =>
      !s.status.isBreaching &&
      s.status.errorBudgetRemainingPercent > 20,
  ).length;

  // Get streaks for top performers
  const streaks = await service.getAllStreaks();
  const streakMap = new Map(
    streaks.map((s) => [s.objectiveId, s.currentStreak]),
  );

  // Top 3 performers (highest availability)
  const topPerformers = statuses
    .filter((s) => s.status.currentAvailability !== null)
    .toSorted(
      (a, b) =>
        (b.status.currentAvailability ?? 0) -
        (a.status.currentAvailability ?? 0),
    )
    .slice(0, 3)
    .map((s) => ({
      systemName: s.status.systemId,
      availability: s.status.currentAvailability ?? 0,
      streakDays: streakMap.get(s.objective.id) ?? 0,
    }));

  // Bottom 3 performers (lowest budget remaining)
  const worstPerformers = statuses
    .toSorted(
      (a, b) =>
        a.status.errorBudgetRemainingPercent -
        b.status.errorBudgetRemainingPercent,
    )
    .slice(0, 3)
    .map((s) => ({
      systemName: s.status.systemId,
      availability: s.status.currentAvailability ?? 0,
      budgetRemainingPercent: s.status.errorBudgetRemainingPercent,
    }));

  await emitHook(sloHooks.sloWeeklyDigest, {
    totalObjectives: objectives.length,
    breachingCount,
    atRiskCount,
    healthyCount,
    topPerformers,
    worstPerformers,
  });

  logger.info(
    `Weekly digest emitted: ${objectives.length} objectives, ${breachingCount} breaching, ${atRiskCount} at risk, ${healthyCount} healthy`,
  );
}
