import { resolveRoute } from "@checkstack/common";
import { extensionScope } from "@checkstack/frontend-api";
import { defineStoryLinkResolver, storyLinkKey } from "@checkstack/problems-common";
import {
  ScriptPackagesApi,
  pluginMetadata,
  scriptPackagesRoutes,
} from "@checkstack/script-packages-common";

/**
 * Resolves "script-packages" story links. A package name IS the package's
 * display name (an npm name, not a plugin id), so the resolver only checks that
 * the caller may read script packages (one call) and supplies the page.
 */
export const scriptPackagesStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: "script-packages",
  resolve: async ({ links, client }) => {
    const readable = await client(ScriptPackagesApi)
      .listPackages.call({})
      .then(
        () => true,
        () => false,
      );
    return Object.fromEntries(
      links.map((link) => [
        storyLinkKey(link),
        readable
          ? {
              name: link.kindId === "package" ? link.resourceId : "Script packages",
              href: resolveRoute(scriptPackagesRoutes.routes.settings),
            }
          : null,
      ]),
    );
  },
});
