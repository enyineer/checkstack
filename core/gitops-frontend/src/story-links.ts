import { resolveRoute } from "@checkstack/common";
import { extensionScope } from "@checkstack/frontend-api";
import { GitOpsApi, gitopsRoutes, pluginMetadata } from "@checkstack/gitops-common";
import { defineStoryLinkResolver, isAccessDeniedError, storyLinkKey } from "@checkstack/problems-common";

/**
 * Resolves "gitops" story links to a provider's current repository and the
 * Providers section. One provider listing answers every link; a provider that
 * was deleted, or that the caller may not read, resolves to null (hidden).
 */
export const gitopsStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: "gitops",
  resolve: async ({ links, client }) => {
    const providers = await client(GitOpsApi)
      .listProviders.call({})
      .catch((error: unknown) => {
        // Refused: the viewer may read no provider, so every link is hidden.
        // Any other failure propagates (the page reports unresolved links).
        if (isAccessDeniedError(error)) return [];
        throw error;
      });
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    return Object.fromEntries(
      links.map((link) => {
        const provider = byId.get(link.resourceId);
        return [
          storyLinkKey(link),
          provider
            ? {
                name: provider.target,
                href: resolveRoute(gitopsRoutes.routes.section, { section: "providers" }),
              }
            : null,
        ] as const;
      }),
    );
  },
});
