import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  defineStoryLinkResolver,
  storyLinkKey,
} from "@checkstack/problems-common";
import { QueueApi, pluginMetadata, queueRoutes } from "@checkstack/queue-common";

/**
 * Resolves the "queue" story links (the queue settings). Reading the lag
 * status needs the queue settings read rule, so a caller who cannot read the
 * settings gets null and the link is hidden.
 */
export const queueStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: "queue",
  resolve: async ({ links, client }) => {
    const readable = await client(QueueApi)
      .getLagStatus.call({})
      .then(
        () => true,
        () => false,
      );
    return Object.fromEntries(
      links.map((link) => [
        storyLinkKey(link),
        readable
          ? {
              name: "Queue and cache settings",
              href: resolveRoute(queueRoutes.routes.settings),
            }
          : null,
      ]),
    );
  },
});
