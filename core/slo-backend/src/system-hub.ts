import { resolveRoute } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import type { SystemFailingItem } from "@checkstack/catalog-common";
import {
  SLO_AT_RISK_BUDGET_PERCENT,
  sloAccess,
  sloRoutes,
  type SloObjective,
  type SloStatus,
  SLO_TIER_WORD,
} from "@checkstack/slo-common";

import { readableObjectiveIds } from "./read-access";

export const SLO_HUB_SOURCE_ID = "slo";

/**
 * Pure: the SLOs of one system that need attention. Breaching objectives are
 * `down`; objectives with at most {@link SLO_AT_RISK_BUDGET_PERCENT}% of
 * their error budget left are `degraded` (the same thresholds as the SLO
 * system signals). Healthy objectives are not listed.
 */
export function buildSloFailing({
  objectives,
}: {
  objectives: Array<{ objective: SloObjective; status: SloStatus }>;
}): SystemFailingItem[] {
  const out: SystemFailingItem[] = [];
  for (const { objective, status } of objectives) {
    const kind = status.isBreaching
      ? "down"
      : status.errorBudgetRemainingPercent <= SLO_AT_RISK_BUDGET_PERCENT
        ? "degraded"
        : undefined;
    if (!kind) continue;
    const scope = status.healthCheckConfigurationName ?? "all checks";
    const budget = Math.max(0, Math.round(status.errorBudgetRemainingPercent));
    out.push({
      sourceId: SLO_HUB_SOURCE_ID,
      kind: "slo",
      id: objective.id,
      name: `${objective.target}% over ${objective.windowDays} days (${scope})`,
      status: kind,
      since: null,
      locations: null,
      lastResult: status.isBreaching
        ? `${SLO_TIER_WORD.breaching}: ${budget}% of the error budget left`
        : `${SLO_TIER_WORD["at-risk"]}: ${budget}% of the error budget left`,
      lastResultAt: null,
      href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
    });
  }
  return out;
}

/**
 * The SLO plugin's system hub contributor: breaching / at-risk objectives as
 * failing items. Gated like `slo.getObjectivesForSystem` (parent on
 * `catalog.system`) and served by that same cached read.
 */
export function createSloHubContributor({
  getObjectivesForSystem,
}: {
  getObjectivesForSystem: (
    systemId: string,
  ) => Promise<Array<{ objective: SloObjective; status: SloStatus }>>;
}): SystemHubContributor {
  return {
    sourceId: SLO_HUB_SOURCE_ID,
    access: { kind: "system", rule: sloAccess.slo.read },
    readSituation: async ({ systemId, user, auth }) => {
      // The trusted self-read returns every objective of the system; a
      // team-private SLO stays hidden from callers who cannot read it.
      const objectives = await getObjectivesForSystem(systemId);
      const readable = await readableObjectiveIds({
        user,
        auth,
        ids: objectives.map((entry) => entry.objective.id),
      });
      return {
        accessible: true,
        value: {
          failing: buildSloFailing({
            objectives: objectives.filter((entry) =>
              readable.has(entry.objective.id),
            ),
          }),
        },
      };
    },
  };
}
