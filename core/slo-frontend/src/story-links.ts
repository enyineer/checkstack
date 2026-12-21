import { resolveRoute } from "@checkstack/common";
import {
  SLO_STORY_OBJECTIVE_KIND,
  SloApi,
  sloRoutes,
} from "@checkstack/slo-common";
import { storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";

/** One objective as the resolver needs it, or null when the viewer cannot read it. */
export interface ReadableObjective {
  id: string;
  target: number;
  windowDays: number;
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
              name: `${Number(objective.target.toFixed(3))}% over ${objective.windowDays} days`,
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
        try {
          const result = await client(SloApi).getObjective.call({ id: link.resourceId });
          return result?.objective ?? null;
        } catch {
          // Denied: the viewer may not read this objective.
          return null;
        }
      }),
  );
  const objectives = new Map<string, ReadableObjective>();
  for (const objective of found) if (objective) objectives.set(objective.id, objective);
  return resolveSloStoryLinks({ links, objectives });
};
