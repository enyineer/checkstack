import { extensionScope } from "@checkstack/frontend-api";
import {
  HEALTH_STORY_LINK_KINDS,
  HEALTH_STORY_LINK_NAMESPACE,
  HealthCheckApi,
  healthcheckRoutes,
  parseHealthRunLinkId,
  pluginMetadata,
} from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  defineStoryLinkResolver,
  storyLinkKey,
  type StoryLinkResolver,
} from "@checkstack/problems-common";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * Resolve a health-check story's links: the check (its CURRENT name) and a
 * stored run. A check or run the viewer may not read answers `null` from the
 * server and the link is hidden.
 */
export const resolveHealthStoryLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const api = client(HealthCheckApi);
  const out: Record<string, { name: string; href: string } | null> = {};
  const checkIds = [
    ...new Set(links.filter((link) => link.kindId === HEALTH_STORY_LINK_KINDS.check).map((link) => link.resourceId)),
  ];
  const checks = new Map(
    await Promise.all(
      checkIds.map(
        async (id) => [id, await api.getConfiguration.call({ id })] as const,
      ),
    ),
  );
  for (const link of links) {
    const key = storyLinkKey(link);
    if (link.kindId === HEALTH_STORY_LINK_KINDS.check) {
      const found = checks.get(link.resourceId);
      out[key] = found
        ? {
            name: found.name,
            href: resolveRoute(healthcheckRoutes.routes.edit, { configId: found.id }),
          }
        : null;
      continue;
    }
    if (link.kindId === HEALTH_STORY_LINK_KINDS.run) {
      const parts = parseHealthRunLinkId({ resourceId: link.resourceId });
      const run = parts ? await api.getRunById.call({ runId: parts.runId }) : null;
      const check = parts ? (checks.get(parts.configId) ?? (await api.getConfiguration.call({ id: parts.configId }))) : null;
      out[key] =
        parts && run && check
          ? {
              name: check.name,
              href: resolveRoute(healthcheckRoutes.routes.historyRun, parts),
            }
          : null;
      continue;
    }
    out[key] = null;
  }
  return out;
};

/** The problem page's resolver for health-check story links. */
export const healthStoryLinkResolver = defineStoryLinkResolver({
  scope,
  namespace: HEALTH_STORY_LINK_NAMESPACE,
  resolve: resolveHealthStoryLinks,
});
