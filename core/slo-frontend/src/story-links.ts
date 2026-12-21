import { resolveRoute } from "@checkstack/common";
import {
  SLO_STORY_OBJECTIVE_KIND,
  SloApi,
  sloRoutes,
} from "@checkstack/slo-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { hideUnavailableTarget, storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";

/** One objective as the resolver needs it, or null when the viewer cannot read it. */
export interface ReadableObjective {
  id: string;
  target: number;
  windowDays: number;
  /** The name of the objective's system: the goal alone ("99.9% over 30 days") does not say whose it is. */
  systemName: string;
}

/**
 * Resolves `slo` story links to objectives. An objective the viewer cannot read
 * (or that is gone) is absent from `objectives` and resolves to null, so the
 * link is hidden. Pure given the answers.
 */
export function resolveSloStoryLinks({
  links,
  objectives,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  objectives: ReadonlyMap<string, ReadableObjective>;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  return Object.fromEntries(
    links.map((link) => {
      const objective =
        link.kindId === SLO_STORY_OBJECTIVE_KIND ? objectives.get(link.resourceId) : undefined;
      return [
        storyLinkKey(link),
        objective
          ? {
              name: `${objective.systemName}: ${Number(objective.target.toFixed(3))}% over ${objective.windowDays} days`,
              href: resolveRoute(sloRoutes.routes.detail, { sloId: objective.id }),
            }
          : null,
      ];
    }),
  );
}

export const resolveSloLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const found = await Promise.all(
    links
      .filter((link) => link.kindId === SLO_STORY_OBJECTIVE_KIND)
      .map(async (link) => {
        // Not readable or gone: hide the link. Any other failure propagates.
        const result = await client(SloApi)
          .getObjective.call({ id: link.resourceId })
          .catch(hideUnavailableTarget);
        if (!result) return null;
        const system = await client(CatalogApi)
          .getSystem.call({ systemId: result.objective.systemId })
          .catch(hideUnavailableTarget);
        return system ? { ...result.objective, systemName: system.name } : null;
      }),
  );
  const objectives = new Map<string, ReadableObjective>();
  for (const objective of found) if (objective) objectives.set(objective.id, objective);
  return resolveSloStoryLinks({ links, objectives });
};
