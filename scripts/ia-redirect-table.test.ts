/**
 * The whole old -> new URL table (Porcelain IA, plan section 2.14 with the
 * P3 interim targets). Built from the REAL `*-common` route definitions, so a
 * change to a mount, a path or a `legacy` entry that breaks an old URL fails
 * here. Old URLs live forever in stored notification links and bookmarks:
 * never delete a row, only change its target deliberately.
 */
import { describe, expect, it } from "bun:test";
import type { PluginRoutes, RouteDefinition } from "../core/common/src/index.ts";
import {
  buildRedirectRules,
  resolveRedirect,
} from "../core/frontend-api/src/legacy-redirects.ts";
import { matchRouteId } from "../core/frontend-api/src/route-match.ts";
import { aboutRoutes } from "../core/about-common/src/routes.ts";
import { aiRoutes } from "../core/ai-common/src/routes.ts";
import { announcementRoutes } from "../core/announcement-common/src/routes.ts";
import { apiDocsRoutes } from "../core/api-docs-common/src/routes.ts";
import {
  authLegacyRedirects,
  authRoutes,
} from "../core/auth-common/src/routes.ts";
import { automationRoutes } from "../core/automation-common/src/routes.ts";
import {
  catalogLegacyRedirects,
  catalogRoutes,
} from "../core/catalog-common/src/routes.ts";
import { dashboardsRoutes } from "../core/dashboards-common/src/routes.ts";
import { dependencyRoutes } from "../core/dependency-common/src/routes.ts";
import {
  gitopsLegacyRedirects,
  gitopsRoutes,
} from "../core/gitops-common/src/routes.ts";
import {
  healthcheckLegacyRedirects,
  healthcheckRoutes,
} from "../core/healthcheck-common/src/routes.ts";
import { incidentRoutes } from "../core/incident-common/src/routes.ts";
import { integrationRoutes } from "../core/integration-common/src/routes.ts";
import { logstreamRoutes } from "../core/logstream-common/src/routes.ts";
import { maintenanceRoutes } from "../core/maintenance-common/src/routes.ts";
import { metricstreamRoutes } from "../core/metricstream-common/src/routes.ts";
import { notificationRoutes } from "../core/notification-common/src/routes.ts";
import { pluginManagerRoutes } from "../core/pluginmanager-common/src/routes.ts";
import {
  queueLegacyRedirects,
  queueRoutes,
} from "../core/queue-common/src/routes.ts";
import { satelliteRoutes } from "../core/satellite-common/src/routes.ts";
import { scriptPackagesRoutes } from "../core/script-packages-common/src/routes.ts";
import { secretsRoutes } from "../core/secrets-common/src/routes.ts";
import { sloRoutes } from "../core/slo-common/src/routes.ts";
import {
  statusPageRoutes,
  statusPublicRoutes,
} from "../core/status-page-common/src/routes.ts";
import { telemetryRoutes } from "../core/telemetry-common/src/routes.ts";
import {
  usageReportingLegacyRedirects,
  usageReportingRoutes,
} from "../core/usage-reporting-common/src/routes.ts";
import { updatesRoutes } from "../core/updates-common/src/routes.ts";
import {
  backstageLegacyRedirects,
  backstageRoutes,
} from "../plugins/backstage-common/src/routes.ts";
import { tracestreamRoutes } from "../core/tracestream-common/src/routes.ts";

const ALL: PluginRoutes[] = [
  aboutRoutes,
  aiRoutes,
  announcementRoutes,
  apiDocsRoutes,
  authRoutes,
  automationRoutes,
  catalogRoutes,
  dashboardsRoutes,
  dependencyRoutes,
  gitopsRoutes,
  healthcheckRoutes,
  incidentRoutes,
  integrationRoutes,
  logstreamRoutes,
  maintenanceRoutes,
  metricstreamRoutes,
  notificationRoutes,
  pluginManagerRoutes,
  queueRoutes,
  satelliteRoutes,
  scriptPackagesRoutes,
  secretsRoutes,
  sloRoutes,
  statusPageRoutes,
  statusPublicRoutes,
  telemetryRoutes,
  tracestreamRoutes,
  updatesRoutes,
  usageReportingRoutes,
  backstageRoutes,
];

const routes: RouteDefinition[] = ALL.flatMap((group) =>
  Object.values(group.routes),
);
const rules = buildRedirectRules({
  routes: routes.map((route) => ({
    id: route.id,
    pluginId: route.pluginId,
    path: route.fullPath,
    legacy: route.legacy,
  })),
  // Query-aware function redirects the frontend plugins register.
  pluginRedirects: [
    ...authLegacyRedirects.map((redirect) => ({ pluginId: "auth", redirect })),
    ...queueLegacyRedirects.map((redirect) => ({ pluginId: "queue", redirect })),
    ...gitopsLegacyRedirects.map((redirect) => ({
      pluginId: "gitops",
      redirect,
    })),
    ...catalogLegacyRedirects.map((redirect) => ({
      pluginId: "catalog",
      redirect,
    })),
    ...usageReportingLegacyRedirects.map((redirect) => ({
      pluginId: "usage-reporting",
      redirect,
    })),
    ...backstageLegacyRedirects.map((redirect) => ({
      pluginId: "backstage",
      redirect,
    })),
    ...healthcheckLegacyRedirects.map((redirect) => ({
      pluginId: "healthcheck",
      redirect,
    })),
  ],
});
// `/settings/<page>/:section` catches every name; the settings shell passes one
// that is no section on to these rules, so it does not make a path canonical.
const canonicalPaths = routes
  .map((route) => route.fullPath)
  .filter((path) => !path.endsWith("/:section"));
const matchable = routes.map((route) => ({ id: route.id, path: route.fullPath }));

/** Resolve an old URL (path + optional query) the way the shell does. */
function follow(url: string): string | undefined {
  const [pathname, query = ""] = url.split("?");
  return resolveRedirect({
    pathname,
    search: query === "" ? "" : `?${query}`,
    rules,
    canonicalPaths,
  });
}

/** [old URL, new URL] - every old route of the pre-IA app. */
const TABLE: ReadonlyArray<readonly [string, string]> = [
  ["/about/", "/settings/about"],
  ["/ai/chat", "/assistant"],
  ["/ai/memories", "/automations/assistant/memory"],
  ["/ai/skills", "/automations/assistant/skills"],
  ["/announcement/manage", "/settings/announcements"],
  ["/api-docs/", "/settings/developer"],
  // The auth settings page split into Teams and access and Sign-in; `?tab=`
  // picks the page and section (function redirect, `authLegacyRedirects`).
  ["/auth/settings", "/settings/access"],
  ["/auth/settings?tab=roles", "/settings/access/roles"],
  ["/auth/settings?tab=applications", "/settings/access/applications"],
  ["/auth/settings?tab=strategies", "/settings/sign-in/strategies"],
  ["/auth/settings?tab=mcp&x=1", "/settings/ai-tools?x=1"],
  // "MCP server" moved out of Sign-in to its own page.
  ["/settings/sign-in/mcp", "/settings/ai-tools"],
  ["/auth/settings?tab=users", "/settings/access/users"],
  ["/auth/settings?tab=teams", "/settings/access/teams"],
  ["/auth/settings?tab=registration", "/settings/sign-in/registration"],
  // An unknown tab opens the default section of Teams and access.
  ["/auth/settings?tab=bogus", "/settings/access"],
  ["/auth/teams?team=t1", "/settings/access/teams?team=t1"],
  ["/auth/profile", "/settings/profile"],
  ["/auth/change-password", "/settings/profile/password"],
  ["/automation/", "/automations"],
  // The template picker became the Automations page's Templates tab (P5f).
  ["/automation/new", "/automations/templates"],
  ["/automations/new", "/automations/templates"],
  ["/automation/new/blank?template=x", "/automations/new/blank?template=x"],
  ["/automation/playground", "/automations/playground"],
  ["/automation/a1", "/automations/a1"],
  ["/automation/a1/runs", "/automations/a1/runs"],
  ["/automation/a1/runs/r1", "/automations/a1/runs/r1"],
  ["/catalog/", "/systems"],
  // Interim (P3): management stays its own page until it merges into /systems.
  // The management page folded into the Systems landing's configure mode;
  // `?tab=` picks Groups / Environments (function redirect,
  // `catalogLegacyRedirects`).
  ["/catalog/config", "/systems?configure=1"],
  ["/catalog/config?tab=groups", "/systems/groups"],
  ["/catalog/config?tab=environments", "/systems/environments"],
  ["/catalog/config?action=create", "/systems/new"],
  ["/systems/config", "/systems?configure=1"],
  ["/systems/config?tab=groups", "/systems/groups"],
  ["/catalog/system/s1", "/systems/s1"],
  ["/dependency/map", "/systems/map"],
  ["/dependency/system/s1", "/systems/s1/dependencies"],
  ["/gitops/", "/settings/gitops"],
  // GitOps tabs became sections; GitOps secrets moved to Settings > Secrets
  // and the kind registry to Settings > Developer tools.
  ["/gitops/providers", "/settings/gitops/providers"],
  ["/gitops/secrets", "/settings/secrets?usedBy=gitops"],
  ["/gitops/status", "/settings/gitops/status"],
  ["/gitops/kinds", "/settings/developer/kind-registry"],
  ["/settings/kind-registry", "/settings/developer/kind-registry"],
  ["/healthcheck/config?action=create", "/health-checks?action=create"],
  // The former Configure tab (platform notification defaults) moved to
  // Settings > Platform > Health checks (function redirect,
  // `healthcheckLegacyRedirects`; the index page forwards its own
  // `/health-checks?tab=configure`).
  ["/healthcheck/config?tab=configure", "/settings/health-checks"],
  [
    "/healthcheck/config/create?strategy=http&systemId=s1",
    "/health-checks/new?strategy=http&systemId=s1",
  ],
  ["/healthcheck/config/c1/edit", "/health-checks/c1"],
  ["/healthcheck/history", "/health-checks/runs"],
  ["/healthcheck/history/s1/c1", "/health-checks/c1/systems/s1"],
  ["/healthcheck/history/s1/c1/r1", "/health-checks/c1/systems/s1/runs/r1"],
  // The run history moved from under the system to under the check (UX
  // re-check N6); the query string survives.
  ["/systems/s1/health-checks/c1", "/health-checks/c1/systems/s1"],
  ["/systems/s1/health-checks/c1/runs/r1", "/health-checks/c1/systems/s1/runs/r1"],
  ["/systems/s1/health-checks/c1?page=2", "/health-checks/c1/systems/s1?page=2"],
  ["/incident/", "/incidents"],
  // The manage page folded into the index; the query (`systemId`, `action`)
  // is kept so the create editor still opens.
  [
    "/incident/config?action=create&systemId=s1",
    "/incidents?action=create&systemId=s1",
  ],
  [
    "/incidents/config?action=create&systemId=s1",
    "/incidents?action=create&systemId=s1",
  ],
  ["/maintenance/config?action=create", "/maintenance?action=create"],
  ["/incident/i1?from=s1", "/incidents/i1?from=s1"],
  ["/incident/system/s1/incidents", "/systems/s1/incidents"],
  ["/infrastructure/config", "/settings/queue-and-cache"],
  ["/infrastructure/config?tab=cache", "/settings/queue-and-cache/cache"],
  [
    "/infrastructure/config?tab=queue.infrastructure.tab",
    "/settings/queue-and-cache/queue",
  ],
  ["/infrastructure/config?tab=queue", "/settings/queue-and-cache/queue"],
  // An unknown extension tab opens the page itself; other params are kept.
  ["/infrastructure/config?tab=bogus&x=1", "/settings/queue-and-cache?x=1"],
  ["/integration/", "/settings/integrations"],
  ["/integration/connections/jira", "/settings/integrations/provider/jira"],
  ["/settings/integrations/jira", "/settings/integrations/provider/jira"],
  ["/settings/integrations/jira/new", "/settings/integrations/provider/jira/new"],
  ["/settings/integrations/jira/c1?x=1", "/settings/integrations/provider/jira/c1?x=1"],
  // D13: stream lists are Settings > Telemetry sections.
  ["/logstream/", "/settings/telemetry/log-streams"],
  ["/signals/logs/streams", "/settings/telemetry/log-streams"],
  ["/logstream/l1?tab=explore", "/signals/logs/streams/l1?tab=explore"],
  // Interim (P3): its own system sub-page until the Incidents tab gains a
  // maintenance filter.
  // The per-system history pages became the system hub's Incidents tab.
  ["/maintenance/system/s1/history", "/systems/s1/incidents?kind=maintenance"],
  ["/systems/s1/maintenance", "/systems/s1/incidents?kind=maintenance"],
  ["/metricstream/", "/settings/telemetry/metric-streams"],
  ["/signals/metrics/streams", "/settings/telemetry/metric-streams"],
  ["/metricstream/m1", "/signals/metrics/streams/m1"],
  ["/notification/", "/notifications"],
  ["/notifications/teams/t1/channels/new", "/settings/team-channels/t1/new"],
  ["/notifications/teams/t1/channels/c1", "/settings/team-channels/t1/c1"],
  ["/notification/settings", "/settings/notifications"],
  ["/notification/settings?linked=slack", "/settings/notifications?linked=slack"],
  ["/notification/subscriptions", "/settings/notifications/subscriptions"],
  ["/notification/delivery-attempts", "/settings/notification-routing/attempts"],
  ["/pluginmanager/", "/settings/plugins"],
  ["/pluginmanager/install", "/settings/plugins/install"],
  ["/pluginmanager/events", "/settings/plugins/events"],
  ["/satellite/", "/settings/satellites"],
  ["/script-packages/", "/settings/script-packages"],
  ["/script-packages/sandbox", "/settings/script-packages/sandbox"],
  ["/secrets/", "/settings/secrets"],
  ["/settings/secrets/JIRA_TOKEN?tab=usage", "/settings/secrets/secret/JIRA_TOKEN?tab=usage"],
  // Sent in "update available" and usage-report notifications.
  ["/settings/updates", "/settings/about/updates"],
  ["/settings/updates/check", "/settings/about/updates"],
  ["/settings/usage-reporting", "/settings/about/usage-reports"],
  ["/settings/usage-reporting/level?x=1", "/settings/about/usage-reports?x=1#section-level"],
  ["/settings/backstage-links", "/settings/backstage/links"],
  ["/settings/backstage-links/review", "/settings/backstage/links"],
  ["/settings/backstage-setup", "/settings/backstage/setup"],
  ["/settings/backstage-setup/import", "/settings/backstage/setup#section-import"],
  ["/slo/", "/slos"],
  ["/slo/config?action=create", "/slos?action=create"],
  ["/slos/config?action=create", "/slos?action=create"],
  ["/slo/config/o1", "/slos/o1"],
  ["/slo/o1", "/slos/o1"],
  ["/statuspage/", "/status-pages"],
  ["/statuspage/p1", "/status-pages/p1"],
  ["/telemetry/sources", "/settings/telemetry"],
  ["/settings/telemetry-sources", "/settings/telemetry"],
  ["/tracestream/", "/settings/telemetry/trace-streams"],
  ["/signals/traces/streams", "/settings/telemetry/trace-streams"],
  [
    "/tracestream/t1?tab=traces&trace=x&service=y",
    "/signals/traces/streams/t1?tab=traces&trace=x&service=y",
  ],
];

/** URLs that must NOT move (public pages, sign-in flows, unchanged paths). */
const UNCHANGED: readonly string[] = [
  "/auth/login",
  "/auth/register",
  "/auth/error",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/onboarding",
  "/auth/oauth-consent",
  "/dashboards",
  "/dashboards/d1",
  "/dashboards/public/d1",
  "/maintenance",
  "/maintenance/m1",
  "/statuspage/view/acme",
  "/statuspage/view/acme/incident/i1",
  "/statuspage/view/acme/maintenance/m1",
];

describe("old URL redirect table", () => {
  it.each(TABLE)("%s -> %s", (oldUrl, newUrl) => {
    expect(follow(oldUrl)).toBe(newUrl);
    // The target is a live canonical page.
    expect(
      matchRouteId({ pathname: newUrl.split(/[?#]/)[0], routes: matchable }),
    ).toBeDefined();
  });

  it.each(UNCHANGED)("%s stays a live page and never redirects", (url) => {
    expect(follow(url)).toBeUndefined();
    expect(matchRouteId({ pathname: url, routes: matchable })).toBeDefined();
  });

  it("covers every declared legacy path", () => {
    const covered = new Set(
      TABLE.map(([oldUrl]) => oldUrl.split("?")[0].replace(/\/$/, "")),
    );
    const uncovered = routes
      .flatMap((route) => route.legacy ?? [])
      .filter((legacy) => {
        // A legacy pattern is covered when some table row matches it.
        const pattern = legacy.replace(/\/$/, "");
        return ![...covered].some(
          (url) =>
            url.split("/").length === pattern.split("/").length &&
            pattern
              .split("/")
              .every(
                (segment, index) =>
                  segment.startsWith(":") || segment === url.split("/")[index],
              ),
        );
      });
    expect(uncovered).toEqual([]);
  });

  it("every legacy target resolves to a live page", () => {
    for (const route of routes) {
      for (const legacy of route.legacy ?? []) {
        const sample = legacy.replaceAll(/:[^/]+/g, "x1");
        const target = follow(sample);
        expect(target).toBeDefined();
        expect(
          matchRouteId({ pathname: target!.split("?")[0], routes: matchable })
            ?.routeId,
        ).toBe(route.id);
      }
    }
  });
});
