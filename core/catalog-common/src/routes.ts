import { createRoutes, IaNodes, resolveRoute } from "@checkstack/common";
import type { LegacyRedirect } from "@checkstack/frontend-api";
import { SystemTabIds } from "./system-tabs";
import { catalogMessages } from "./messages";

/**
 * Route definitions for the catalog plugin (the Systems area).
 *
 * - `home` is the Systems table. Its management mode (`?configure=1`) replaced
 *   the former `/systems/config` page; Groups and Environments are pages of
 *   their own under Systems.
 * - `systemDetail` is the system hub (Overview tab); `systemTab` opens one of
 *   its tabs (`/systems/:systemId/checks`, `/settings`, ...). Tab ids are the
 *   `SystemTabIds` in `system-tabs.ts` and are public URLs.
 */
export const catalogRoutes = createRoutes(
  "catalog",
  {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.systems,
        icon: "Server",
        label: catalogMessages.systems,
        order: 0,
        keywords: ["catalog", "services", "manage systems", "add system"],
        sections: [{ id: "configure", label: catalogMessages.configureSystems }],
      },
      legacy: ["/catalog"],
    },
    groups: {
      path: "/groups",
      ia: {
        parent: IaNodes.systems,
        icon: "FolderTree",
        label: catalogMessages.groups,
        order: 2,
        keywords: ["system groups", "teams", "domains"],
      },
    },
    environments: {
      path: "/environments",
      ia: {
        parent: IaNodes.systems,
        icon: "Boxes",
        label: catalogMessages.environments,
        order: 3,
        keywords: ["production", "staging", "regions"],
      },
    },
    systemDetail: {
      path: "/:systemId",
      ia: { parentRoute: "home", label: catalogMessages.system },
      legacy: ["/catalog/system/:systemId"],
    },
    systemTab: {
      path: "/:systemId/:tab",
      // Tabs are local navigation, not a crumb: the hub labels this crumb
      // with the system's name, like `systemDetail`.
      ia: { parentRoute: "home", label: catalogMessages.system },
    },
  },
  { mount: "/systems" },
);

/** `?configure=1` turns the Systems table into its management mode. */
export const CATALOG_CONFIGURE_PARAM = "configure";

/** Href of the Systems management mode, optionally opening "Add system". */
export function catalogConfigureHref({
  create = false,
}: { create?: boolean } = {}): string {
  const base = `${resolveRoute(catalogRoutes.routes.home)}?${CATALOG_CONFIGURE_PARAM}=1`;
  return create ? `${base}&action=create` : base;
}

/**
 * Target of the retired management page (`/catalog/config`,
 * `/systems/config`): `?tab=groups` / `?tab=environments` open those pages,
 * anything else opens the Systems management mode. `action` is kept, so
 * `?action=create` still opens "Add system".
 */
function managementPageTarget(search: URLSearchParams): string {
  const tab = search.get("tab");
  if (tab === "groups") return resolveRoute(catalogRoutes.routes.groups);
  if (tab === "environments") {
    return resolveRoute(catalogRoutes.routes.environments);
  }
  return catalogConfigureHref({ create: search.get("action") === "create" });
}

/** The system hub's Incidents tab (maintenance is a filter of it, D14). */
function incidentsTab({
  systemId,
  maintenance,
}: {
  systemId: string;
  maintenance: boolean;
}): string {
  const path = resolveRoute(catalogRoutes.routes.systemTab, {
    systemId,
    tab: "incidents",
  });
  return maintenance ? `${path}?kind=maintenance` : path;
}

/**
 * Query-aware redirects of old catalog URLs (registered by catalog-frontend
 * as `FrontendPlugin.redirects`, and checked by `scripts/ia-redirect-table`).
 * The per-system incident and maintenance history pages folded into the
 * hub's Incidents tab.
 */
export const catalogLegacyRedirects: readonly LegacyRedirect[] = [
  { from: "/catalog/config", to: ({ search }) => managementPageTarget(search) },
  { from: "/systems/config", to: ({ search }) => managementPageTarget(search) },
  {
    from: "/incident/system/:systemId/incidents",
    to: ({ params }) =>
      incidentsTab({ systemId: params.systemId, maintenance: false }),
  },
  {
    from: "/maintenance/system/:systemId/history",
    to: ({ params }) =>
      incidentsTab({ systemId: params.systemId, maintenance: true }),
  },
  {
    // The removed `dependencyRoutes.systemDependencies` page became the
    // hub's Dependencies tab.
    from: "/dependency/system/:systemId",
    to: ({ params }) =>
      resolveRoute(catalogRoutes.routes.systemTab, {
        systemId: params.systemId,
        tab: SystemTabIds.dependencies,
      }),
  },
  {
    from: "/systems/:systemId/maintenance",
    to: ({ params }) =>
      incidentsTab({ systemId: params.systemId, maintenance: true }),
  },
];
