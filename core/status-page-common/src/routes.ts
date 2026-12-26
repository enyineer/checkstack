import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Admin builder routes (authenticated). The id MUST equal the plugin's
 * `pluginId` ("statuspage") - the frontend route registry validates that every
 * registered route belongs to its plugin. URLs: `/status-pages`,
 * `/status-pages/new` (the create editor) and `/status-pages/:id` (the
 * builder, where a created page lands).
 */
export const statusPageRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/status-pages",
  routes: {
    list: {
      path: "/",
      ia: {
        parent: IaNodes.incidents,
        label: "Status pages",
        icon: "MonitorCheck",
        order: 2,
        keywords: ["public status", "subscribers"],
      },
      legacy: ["/statuspage"],
    },
    create: {
      path: "/new",
      ia: { parentRoute: "list", label: "New status page" },
    },
    builder: {
      path: "/:id",
      ia: { parentRoute: "list", label: "Status page" },
      legacy: ["/statuspage/:id"],
    },
  },
});

const PUBLIC_PAGE = {
  exempt: "public",
  reason: "Published status page for anonymous visitors; URL must never move",
} as const;

/**
 * Public page route (anonymous). Lives under the `/statuspage/view` prefix and
 * carries NO access rule, so it renders for unauthenticated visitors and only
 * ever calls the single public `getPublishedStatusPage` endpoint. The id stays
 * "statuspage" (route ownership) at the plugin's default `/statuspage` mount.
 * The platform serves this prefix via the LEAN public bundle (see
 * `publicPathExtensionPoint`), so loading it never boots the admin app; the
 * data-isolation guarantee is also enforced server-side regardless.
 */
export const statusPublicRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    page: { path: "/view/:slug", ia: PUBLIC_PAGE },
    // The detail page of one item a widget links to; `:kind` is the detail kind
    // (`incident`, `maintenance`, ...) the owning plugin contributes a page for
    // through `PublicEventDetailSlot`. status-page names no kind.
    event: { path: "/view/:slug/:kind/:id", ia: PUBLIC_PAGE },
  },
});
