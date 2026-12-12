import { z } from "zod";

import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

/**
 * The healthcheck-owned embed widgets: the entity-card "Health" summary and the
 * home "Recent runs" strip. Each resolves server-side AS the viewer over the
 * systems `context.systemIds` (the host entity's readable links), reading only
 * the derived status enums - never a check's internal config.
 */

const systemHealthSchema = z.object({
  total: z.number().int().min(0),
  unhealthy: z.number().int().min(0),
  degraded: z.number().int().min(0),
});

const healthWidget = defineEmbedWidget({
  id: "healthcheck.health",
  surface: "entity-card",
  title: "Health",
  description: "A one-line health summary of the systems this entity links to.",
  appliesTo: { entityKinds: ["component"] },
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "row",
      wrap: true,
      children: [
        { type: "statusDot", tone: "success", label: "Health" },
        {
          type: "keyValue",
          items: [
            { key: "Systems", value: { path: "total", format: "number" } },
            {
              key: "Unhealthy",
              value: { path: "unhealthy", format: "number" },
              tone: "danger",
            },
            {
              key: "Degraded",
              value: { path: "degraded", format: "number" },
              tone: "warning",
            },
          ],
        },
      ],
    },
    empty: { title: "No health data", text: "No health checks answered for the linked systems." },
  },
  dtoSchema: systemHealthSchema,
  async resolve({ context }) {
    if (context.systemIds.length === 0) {
      return { total: 0, unhealthy: 0, degraded: 0 };
    }
    const { statuses } = await context.rpcClient
      .forPlugin(HealthCheckApi)
      .getBulkSystemHealthStatus({ systemIds: [...context.systemIds] });
    let unhealthy = 0;
    let degraded = 0;
    for (const id of context.systemIds) {
      const status = statuses[id]?.status;
      if (status === "unhealthy") unhealthy += 1;
      else if (status === "degraded") degraded += 1;
    }
    return { total: context.systemIds.length, unhealthy, degraded };
  },
});

const recentRunsSchema = z.object({
  runs: z
    .array(
      z.object({
        system: z.string().min(1).max(200),
        status: z.string().min(1).max(32),
        at: z.string().min(1).max(64),
      }),
    )
    .max(50),
});

const recentRunsWidget = defineEmbedWidget({
  id: "healthcheck.recentRuns",
  surface: "home",
  title: "Recent runs",
  description: "The latest health-check runs across the systems you can read.",
  appliesTo: {},
  dataSource: {
    procedure: "healthcheck.getHistory",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "system", label: "System" },
        { key: "status", label: "Status" },
        { key: "at", label: "When", format: "relative-time" },
      ],
      rows: { path: "runs" },
      maxRows: 5,
    },
    empty: { title: "No recent runs", text: "No health-check runs in the recent window." },
  },
  dtoSchema: recentRunsSchema,
  async resolve({ context }) {
    const client = context.rpcClient.forPlugin(HealthCheckApi);
    const runs: Array<{ system: string; status: string; at: string }> = [];
    for (const systemId of context.systemIds.slice(0, 5)) {
      const { runs: history } = await client.getHistory({ systemId, limit: 5, sortOrder: "desc" });
      for (const run of history) {
        runs.push({
          system: run.systemId,
          status: run.status,
          at: new Date(run.timestamp).toISOString(),
        });
      }
    }
    runs.sort((a, b) => b.at.localeCompare(a.at));
    return { runs: runs.slice(0, 5) };
  },
});

/** Register the healthcheck-owned embed widgets. */
export function registerHealthcheckEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [healthWidget, recentRunsWidget]) ext.register(widget);
}
