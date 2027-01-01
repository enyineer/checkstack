import { resolveRoute } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import type { SystemFailingItem } from "@checkstack/catalog-common";
import {
  classifySloStatus,
  describeSloProblem,
  describeSloTarget,
  sloAccess,
  sloRoutes,
  type SloObjective,
  type SloStatus,
} from "@checkstack/slo-common";

import { readableObjectiveIds } from "./read-access";

export const SLO_HUB_SOURCE_ID = "slo";

/**
 * Pure: the SLOs of one system that need attention, missed ones first. All of
 * them are `degraded`: an SLO looks back over days and never makes a system
 * Down (see `deriveSloSignal`, which uses the same tiers). Healthy ones are
 * not listed.
 */
export function buildSloFailing({
  objectives,
}: {
  objectives: Array<{ objective: SloObjective; status: SloStatus }>;
}): SystemFailingItem[] {
  return objectives
    .map((entry) => ({ ...entry, tier: classifySloStatus(entry.status) }))
    .filter(({ tier }) => tier !== "healthy")
    .toSorted((a, b) => Number(b.tier === "breaching") - Number(a.tier === "breaching"))
    .map(({ objective, status }) => ({
      sourceId: SLO_HUB_SOURCE_ID,
      kind: "slo",
      id: objective.id,
      name: describeSloTarget(status),
      status: "degraded",
      since: null,
      locations: null,
      lastResult: describeSloProblem({ status }).slice(0, 200),
      lastResultAt: null,
      href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
    }));
}

/**
 * The SLO plugin's system hub contributor: the objectives that need attention as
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
    id: SLO_HUB_SOURCE_ID,
    label: "SLOs",
    feedsReach: false,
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
