import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  resolveRoute,
  settingsRouteMap,
} from "@checkstack/common";
import type { LegacyRedirect } from "@checkstack/frontend-api";
import { healthCheckSettingsPage } from "./settings";

/**
 * Route definitions for the healthcheck plugin. Every health check page lives
 * at `/health-checks` (Monitors > Health checks): the index, the editor, a
 * check's runs and one check's run history on one system
 * (`/health-checks/:configId/systems/:systemId`), so opening a run never moves
 * the user to the Systems area (UX re-check N6). The platform defaults live at
 * `/settings/health-checks` (from `healthCheckSettingsPage`).
 */
export const healthcheckRoutes = mergeRoutes(
    createRoutes({
      plugin: pluginMetadata,
      mount: "/health-checks",
      routes: {
        config: {
          path: "/",
          ia: {
            parent: IaNodes.monitors,
            icon: "Activity",
            label: "Health checks",
            description: "The probes that test your systems, and where they run.",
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
        // One check's run history on one system, and a run selected in it.
        // Old URLs (under the system, and the pre-IA ones) name the check
        // `configurationId`, so they redirect through `healthcheckLegacyRedirects`.
        historyDetail: {
          path: "/:configId/systems/:systemId",
          ia: { parentRoute: "edit", label: "Runs" },
        },
        historyRun: {
          path: "/:configId/systems/:systemId/runs/:runId",
          ia: { parentRoute: "historyDetail", label: "Run" },
        },
      },
    }),
  settingsRouteMap(healthCheckSettingsPage),
);

/**
 * Where a health checks index URL with the old `?tab=configure` goes: the
 * platform notification defaults moved to Settings > Platform > Health check settings.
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

/** Old run-history URLs: they named the check `configurationId`. */
const runHistoryRedirect = ({
  from,
  withRun,
}: {
  from: string;
  withRun: boolean;
}): LegacyRedirect => ({
  from,
  to: ({ params, search }) => {
    const base = {
      configId: params.configurationId ?? "",
      systemId: params.systemId ?? "",
    };
    const path = withRun
      ? resolveRoute(healthcheckRoutes.routes.historyRun, {
          ...base,
          runId: params.runId ?? "",
        })
      : resolveRoute(healthcheckRoutes.routes.historyDetail, base);
    const query = search.toString();
    return query === "" ? path : `${path}?${query}`;
  },
});

/**
 * Query-aware redirects of old health check URLs (registered by
 * healthcheck-frontend as `FrontendPlugin.redirects`, checked by
 * `scripts/ia-redirect-table`). The pre-IA index keeps its plain rename
 * except for `?tab=configure`, which now lives in Settings; the run-history
 * pages moved from under the system to under the check.
 */
export const healthcheckLegacyRedirects: readonly LegacyRedirect[] = [
  runHistoryRedirect({
    from: "/systems/:systemId/health-checks/:configurationId",
    withRun: false,
  }),
  runHistoryRedirect({
    from: "/systems/:systemId/health-checks/:configurationId/runs/:runId",
    withRun: true,
  }),
  runHistoryRedirect({
    from: "/healthcheck/history/:systemId/:configurationId",
    withRun: false,
  }),
  runHistoryRedirect({
    from: "/healthcheck/history/:systemId/:configurationId/:runId",
    withRun: true,
  }),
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
