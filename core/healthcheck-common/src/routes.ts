import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  resolveRoute,
  settingsRouteMap,
} from "@checkstack/common";
import type { LegacyRedirect } from "@checkstack/frontend-api";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthCheckSettingsPage } from "./settings";

/**
 * Route definitions for the healthcheck plugin. The health check index and
 * editor live at `/health-checks`; a system's health check and run pages live
 * under the system's URL (`/systems/:systemId/health-checks/...`); the
 * platform defaults at `/settings/health-checks` (from `healthCheckSettingsPage`).
 */
export const healthcheckRoutes = mergeRoutes(
  mergeRoutes(
    createRoutes(
      "healthcheck",
      {
        config: {
          path: "/",
          ia: {
            parent: IaNodes.monitors,
            icon: "Activity",
            label: "Health checks",
            order: 0,
            keywords: ["checks", "probes", "monitoring"],
            sections: [{ id: "runs", label: "Runs" }],
          },
          legacy: ["/healthcheck/config"],
        },
        create: {
          path: "/new",
          ia: { parentRoute: "config", label: "New health check" },
          legacy: ["/healthcheck/config/create"],
        },
        edit: {
          path: "/:configId",
          ia: { parentRoute: "config", label: "Health check" },
          legacy: ["/healthcheck/config/:configId/edit"],
        },
        // Every run of ONE check, across its systems (the check page's "All
        // runs"), below the check in the breadcrumbs.
        checkRuns: {
          path: "/:configId/runs",
          ia: { parentRoute: "edit", label: "Runs" },
        },
        history: {
          path: "/runs",
          ia: { parentRoute: "config", label: "Runs" },
          legacy: ["/healthcheck/history"],
        },
      },
      { mount: "/health-checks" },
    ),
    createRoutes(
      "healthcheck",
      {
        historyDetail: {
          path: "/:systemId/health-checks/:configurationId",
          ia: {
            parentRoute: catalogRoutes.routes.systemDetail,
            label: "Health check",
          },
          legacy: ["/healthcheck/history/:systemId/:configurationId"],
        },
        historyRun: {
          path: "/:systemId/health-checks/:configurationId/runs/:runId",
          ia: { parentRoute: "historyDetail", label: "Run" },
          legacy: ["/healthcheck/history/:systemId/:configurationId/:runId"],
        },
      },
      { mount: "/systems" },
    ),
  ),
  settingsRouteMap(healthCheckSettingsPage),
);

/**
 * Where a health checks index URL with the old `?tab=configure` goes: the
 * platform notification defaults moved to Settings > Platform > Health checks.
 * `undefined` for any other query (the index handles it). Used by the legacy
 * redirect below and by the index page itself (a canonical page always wins
 * over a redirect rule, so `/health-checks?tab=configure` is redirected by
 * the page).
 */
export function healthChecksIndexLegacyTarget({
  search,
}: {
  search: URLSearchParams;
}): string | undefined {
  if (search.get("tab") !== "configure") return undefined;
  return resolveRoute(healthcheckRoutes.routes.healthChecks);
}

/**
 * Query-aware redirects of old health check URLs (registered by
 * healthcheck-frontend as `FrontendPlugin.redirects`, checked by
 * `scripts/ia-redirect-table`). The pre-IA index keeps its plain rename
 * except for `?tab=configure`, which now lives in Settings.
 */
export const healthcheckLegacyRedirects: readonly LegacyRedirect[] = [
  {
    from: "/healthcheck/config",
    to: ({ search }) => {
      const settings = healthChecksIndexLegacyTarget({ search });
      if (settings) return settings;
      const query = search.toString();
      const index = resolveRoute(healthcheckRoutes.routes.config);
      return query === "" ? index : `${index}?${query}`;
    },
  },
];
