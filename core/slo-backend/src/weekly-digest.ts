import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Logger, Hook } from "@checkstack/common";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import { sloHooks } from "@checkstack/slo-common";

/** The weekly digest, as the `slo.weekly-digest.generated` hook carries it. */
export type WeeklyDigestPayload =
  typeof sloHooks.weeklyDigestGenerated extends Hook<infer T> ? T : never;

/**
 * Core logic for the weekly SLO digest.
 * Computes status for all objectives, categorizes them, emits the digest hook
 * (automations react to it) and hands it to `deliver`, which sends it to the
 * "SLO digest" followers. A delivery failure is logged and
 * never fails the job: the hook has already been emitted.
 */
export async function runWeeklyDigest(deps: {
  service: SloService;
  engine: SloEngine;
  logger: Logger;
  emitHook: EmitHookFn;
  deliver?: (digest: WeeklyDigestPayload) => Promise<void>;
  /** The display name of every catalog system, by id. */
  resolveSystemNames: () => Promise<ReadonlyMap<string, string>>;
}) {
  const { service, engine, logger, emitHook, deliver } = deps;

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

  const systemNames = await deps.resolveSystemNames();
  const systemName = (systemId: string) => systemNames.get(systemId) ?? "Unknown system";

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
      systemId: s.status.systemId,
      objectiveId: s.objective.id,
      systemName: systemName(s.status.systemId),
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
      systemId: s.status.systemId,
      objectiveId: s.objective.id,
      systemName: systemName(s.status.systemId),
      availability: s.status.currentAvailability ?? 0,
      budgetRemainingPercent: s.status.errorBudgetRemainingPercent,
    }));

  const digest: WeeklyDigestPayload = {
    totalObjectives: objectives.length,
    breachingCount,
    atRiskCount,
    healthyCount,
    topPerformers,
    worstPerformers,
  };
  await emitHook({ hook: sloHooks.weeklyDigestGenerated, payload: digest });
  if (deliver) {
    try {
      await deliver(digest);
    } catch (error) {
      logger.warn(`Failed to deliver the weekly SLO digest: ${extractErrorMessage(error)}`);
    }
  }

  logger.info(
    `Weekly digest emitted: ${countLabel({ count: objectives.length, singular: "objective" })}, ${breachingCount} breaching, ${atRiskCount} at risk, ${healthyCount} healthy`,
  );
}
