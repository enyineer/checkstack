import { pluginMetadata } from "./plugin-metadata";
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
 *   `SystemTabIds` in `system-tabs.ts` and are public URLs. A system is edited
 *   on its Settings tab; there is no separate edit page.
 * - `createSystem` (`/systems/new`) is the full-page "New system" editor
 *   (`?cloneFrom=<id>` seeds it from an existing system).
 * - `createEnvironment` / `editEnvironment` are the full-page environment
 *   editors under Environments (environments have no detail page).
 */
export const catalogRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/systems",
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.systems,
        icon: "Server",
        label: catalogMessages.systems,
        order: 0,
        keywords: ["catalog", "services", "manage systems", "add system", "new system"],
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
    // Static paths rank above `/:systemId`, so `/systems/new` and
    // `/systems/environments/...` never resolve as a system id.
    createSystem: {
      path: "/new",
      ia: { parentRoute: "home", label: catalogMessages.newSystem },
    },
    createEnvironment: {
      path: "/environments/new",
      ia: { parentRoute: "environments", label: catalogMessages.newEnvironment },
    },
    editEnvironment: {
      path: "/environments/:environmentId",
      ia: { parentRoute: "environments", label: catalogMessages.environment },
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
});

/** `?configure=1` turns the Systems table into its management mode. */
export const CATALOG_CONFIGURE_PARAM = "configure";

/**
 * `?cloneFrom=<id>` on a create route seeds the new system or environment
 * from an existing one (a shallow copy, see `CLONE_SCOPE_NOTE`).
 */
export const CATALOG_CLONE_FROM_PARAM = "cloneFrom";

/**
 * `?created=<id>` on the Systems management mode: the system the "New system"
 * page just created, for the "add a health check next" note.
 */
export const CATALOG_CREATED_PARAM = "created";

function withQuery({
  path,
  params,
}: {
  path: string;
  params: Record<string, string | undefined>;
}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const text = query.toString();
  return text === "" ? path : `${path}?${text}`;
}

/** Href of the "New system" page, optionally cloning an existing system. */
export function catalogCreateSystemHref({
  cloneFrom,
}: { cloneFrom?: string } = {}): string {
  return withQuery({
    path: resolveRoute(catalogRoutes.routes.createSystem),
    params: { [CATALOG_CLONE_FROM_PARAM]: cloneFrom },
  });
}

/**
 * Href of the Systems management mode; with `create` the "New system" page
 * (the old `?configure=1&action=create` dialog became that page), with
 * `created` the management mode noting the system just created.
 */
export function catalogConfigureHref({
  create = false,
  created,
}: { create?: boolean; created?: string } = {}): string {
  if (create) return catalogCreateSystemHref();
  return withQuery({
    path: resolveRoute(catalogRoutes.routes.home),
    params: { [CATALOG_CONFIGURE_PARAM]: "1", [CATALOG_CREATED_PARAM]: created },
  });
}

/** Href of a system's Settings tab: where a system is edited. */
export function catalogEditSystemHref({ systemId }: { systemId: string }): string {
  return resolveRoute(catalogRoutes.routes.systemTab, {
    systemId,
    tab: SystemTabIds.settings,
  });
}

/** Href of the "New environment" page, optionally cloning one. */
export function catalogCreateEnvironmentHref({
  cloneFrom,
}: { cloneFrom?: string } = {}): string {
  return withQuery({
    path: resolveRoute(catalogRoutes.routes.createEnvironment),
    params: { [CATALOG_CLONE_FROM_PARAM]: cloneFrom },
  });
}

/** Href of an environment's editor page. */
export function catalogEditEnvironmentHref({
  environmentId,
}: {
  environmentId: string;
}): string {
  return resolveRoute(catalogRoutes.routes.editEnvironment, { environmentId });
}

/**
 * Target of the retired management page (`/catalog/config`,
 * `/systems/config`): `?tab=groups` / `?tab=environments` open those pages,
 * anything else opens the Systems management mode. `?action=create` opens
 * the "New system" page.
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
