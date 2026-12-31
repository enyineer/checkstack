import { createORPCClient } from "@orpc/client";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import type { CheckstackClient } from "@checkstack/sdk";
import type { InferClient } from "@checkstack/common";
import {
  DASHBOARD_WALL_VIEW,
  DashboardsApi,
  type Panel,
} from "@checkstack/dashboards-common";
import { REST_URL } from "../config.ts";
import type { SeedRefs } from "./types.ts";

/**
 * The dashboards plugin is not part of `@checkstack/sdk`, so the seed talks to
 * it through its own contract over the same REST surface and session cookie.
 */
function createDashboardsClient({
  cookie,
}: {
  cookie: string;
}): InferClient<typeof DashboardsApi> {
  const link = new OpenAPILink(
    { dashboards: DashboardsApi.contract },
    { url: REST_URL, headers: () => ({ cookie }) },
  );
  const root = createORPCClient(link) as unknown as {
    dashboards: InferClient<typeof DashboardsApi>;
  };
  return root.dashboards;
}

/**
 * The panels of the seeded "Production overview" dashboard. Only data sources
 * with a wall snapshot reader are used (health status, health metrics, SLO
 * objectives), so every panel renders on the wall instead of showing a
 * "Not available on wall screens" tile.
 */
export function buildWallDashboardPanels({
  systemId,
  paymentsSystemId,
}: {
  systemId: string;
  paymentsSystemId: string;
}): Panel[] {
  return [
    {
      id: "checkout-status",
      type: "dashboards.status",
      title: "Checkout API checks",
      gridPos: { x: 0, y: 0, w: 8, h: 8 },
      queries: [
        {
          refId: "A",
          dataSourceId: "healthcheck.status",
          systemId,
          query: { includeSystemRow: true },
          hidden: false,
        },
      ],
      options: { layout: "list" },
    },
    {
      id: "payments-status",
      type: "dashboards.status",
      title: "Payments service checks",
      gridPos: { x: 8, y: 0, w: 8, h: 8 },
      queries: [
        {
          refId: "A",
          dataSourceId: "healthcheck.status",
          systemId: paymentsSystemId,
          query: { includeSystemRow: true },
          hidden: false,
        },
      ],
      options: { layout: "list" },
    },
    {
      id: "checkout-slo",
      type: "dashboards.table",
      title: "Checkout SLO",
      gridPos: { x: 16, y: 0, w: 8, h: 8 },
      queries: [
        {
          refId: "A",
          dataSourceId: "slo.objectives",
          systemId,
          query: { mode: "status", objectiveId: "" },
          hidden: false,
        },
      ],
      options: {},
    },
    {
      id: "checkout-latency",
      type: "dashboards.timeseries",
      title: "Checkout latency",
      gridPos: { x: 0, y: 8, w: 16, h: 9 },
      queries: [
        {
          refId: "A",
          dataSourceId: "healthcheck.metrics",
          systemId,
          query: { configurationId: "", metric: "latencyAvg" },
          hidden: false,
        },
      ],
      options: { style: "area", unit: "ms" },
    },
    {
      id: "checkout-success",
      type: "dashboards.gauge",
      title: "Checkout success rate",
      gridPos: { x: 16, y: 8, w: 8, h: 9 },
      queries: [
        {
          refId: "A",
          dataSourceId: "healthcheck.metrics",
          systemId,
          query: { configurationId: "", metric: "successRate" },
          hidden: false,
        },
      ],
      options: {
        unit: "percent",
        min: 0,
        max: 100,
        thresholds: {
          mode: "absolute",
          base: "down",
          steps: [
            { value: 95, color: "warn" },
            { value: 99, color: "ok" },
          ],
        },
      },
    },
  ];
}

/**
 * Seed one realistic dashboard and a dashboard wall link to it, so the
 * wall-link create dialog and the public dashboard wall can be captured.
 */
export async function seedDashboardWall({
  client,
  cookie,
  systemId,
  paymentsSystemId,
}: {
  client: CheckstackClient;
  cookie: string;
  systemId: string;
  paymentsSystemId: string;
}): Promise<Pick<SeedRefs, "dashboardId" | "wallToken">> {
  const dashboards = createDashboardsClient({ cookie });
  const dashboard = await dashboards.createDashboard({
    title: "Production overview",
    description: "Checkout and payments health for the lobby screen.",
    tags: ["production"],
    visibility: "authenticated",
    visibleRoleIds: [],
    panels: buildWallDashboardPanels({ systemId, paymentsSystemId }),
    settings: { timeRange: { from: "now-24h", to: "now" }, refreshSeconds: 0 },
  });
  const link = await client.triage.createWallLink({
    name: "Lobby TV",
    view: DASHBOARD_WALL_VIEW,
    scope: { kind: "dashboard", dashboardId: dashboard.id },
  });
  return { dashboardId: dashboard.id, wallToken: link.token };
}
