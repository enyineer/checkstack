import { resolveRoute } from "@checkstack/common";
import { extensionScope } from "@checkstack/frontend-api";
import { defineStoryLinkResolver, hideUnavailableTarget, storyLinkKey } from "@checkstack/problems-common";
import { SatelliteApi, pluginMetadata, satelliteRoutes } from "@checkstack/satellite-common";

/**
 * Resolves "satellite" story links: the satellite's current name and the
 * satellites list. A satellite that was deleted, or that the caller may not
 * read, resolves to null and the link is hidden.
 */
export const satelliteStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: "satellite",
  resolve: async ({ links, client }) => {
    const api = client(SatelliteApi);
    const entries = await Promise.all(
      links.map(async (link) => {
        const satellite = await api.getSatellite.call({ id: link.resourceId }).catch(hideUnavailableTarget);
        return [
          storyLinkKey(link),
          satellite
            ? { name: satellite.name, href: resolveRoute(satelliteRoutes.routes.list) }
            : null,
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  },
});
