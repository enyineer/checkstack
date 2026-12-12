import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  STATUS_RANK,
  STATUS_WORD,
  type StatusKind,
} from "@checkstack/common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { resolveSystemStatus } from "@checkstack/triage-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

/**
 * The healthcheck-owned embed widgets:
 *
 *  - the entity-card "Health" summary and the entity-section "Health" tile show
 *    the LINKED SYSTEM's status (the same `resolveSystemStatus` the Systems list
 *    shows) plus its checks summary, never a fleet count;
 *  - the entity-section "Health checks" list shows each check's human result and
 *    last run;
 *  - the home "Recent runs" strip.
 *
 * Each resolves server-side AS the viewer over the systems `context.systemIds`
 * (the host entity's readable links), reading only the derived status enums -
 * never a check's internal config. Every DTO carries HUMAN labels, never a raw
 * enum, ISO timestamp or boolean (the host formats the one time it shows).
 */

/** A semantic tone the widget layout understands. */
type WidgetTone = "neutral" | "info" | "success" | "warning" | "danger";
const widgetToneSchema = z.enum([
  "neutral",
  "info",
  "success",
  "warning",
  "danger",
]);

/** The tone a resolved system status renders with. */
const TONE_BY_STATUS: Readonly<Record<StatusKind, WidgetTone>> = {
  down: "danger",
  degraded: "warning",
  nodata: "warning",
  maintenance: "info",
  paused: "neutral",
  up: "success",
};

/** The one-word human label of a check's health status (never the raw enum). */
const CHECK_RESULT_WORD: Readonly<Record<string, string>> = {
  healthy: "Healthy",
  degraded: "Degraded",
  unhealthy: "Unhealthy",
  unknown: "No data",
};

function statusKindFromHealth(
  status: "healthy" | "unhealthy" | "degraded" | "unknown",
): StatusKind {
  switch (status) {
    case "healthy": {
      return "up";
    }
    case "degraded": {
      return "degraded";
    }
    case "unhealthy": {
      return "down";
    }
    default: {
      return "nodata";
    }
  }
}

/** A bounded list of `{ badge, title, tone }` rows the layout renders. */
const healthSummarySchema = z.object({
  items: z
    .array(
      z.object({
        /** The status word, rendered as the toned badge. */
        badge: z.string().min(1).max(200),
        /** The detail line under the badge, e.g. "2 of 3 checks passing". */
        title: z.string().min(1).max(200),
        tone: widgetToneSchema,
      }),
    )
    .min(1)
    .max(4),
});
type HealthSummary = z.infer<typeof healthSummarySchema>;

/**
 * The linked system's status and checks summary: the WORST status across the
 * linked systems (one status, like the Systems list), with that system's
 * passing/total check count. No fleet counts, no raw enum.
 */
async function resolveHealthSummary({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<HealthSummary> {
  if (systemIds.length === 0) {
    return {
      items: [
        {
          badge: "No linked system",
          title: "Link this component to a Checkstack system to see its health.",
          tone: "neutral",
        },
      ],
    };
  }
  const { statuses } = await rpcClient
    .forPlugin(HealthCheckApi)
    .getBulkSystemHealthStatus({ systemIds: [...systemIds] });

  let worst:
    | {
        kind: StatusKind;
        entry: (typeof statuses)[string];
      }
    | undefined;
  for (const id of systemIds) {
    const entry = statuses[id];
    if (!entry) continue;
    const kind = resolveSystemStatus({
      issueStatus: null,
      healthStatus: statusKindFromHealth(entry.status),
    });
    if (!worst || STATUS_RANK[kind] > STATUS_RANK[worst.kind]) {
      worst = { kind, entry };
    }
  }

  if (!worst) {
    return {
      items: [
        {
          badge: "No data",
          title: "No health source answered for the linked system.",
          tone: "neutral",
        },
      ],
    };
  }

  const checks = worst.entry.checkStatuses;
  const total = checks.length;
  const passing = checks.filter((check) => check.status === "healthy").length;
  const title =
    total === 0 ? "No checks configured" : `${passing} of ${total} checks passing`;

  return {
    items: [
      {
        badge: STATUS_WORD[worst.kind],
        title,
        tone: TONE_BY_STATUS[worst.kind],
      },
    ],
  };
}

const healthCardWidget = defineEmbedWidget({
  id: "healthcheck.health",
  surface: "entity-card",
  title: "Health",
  description: "The status of the Checkstack system this entity links to.",
  appliesTo: { entityKinds: ["component"] },
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    // The status IS the toned badge (rendered from the item's `badge` + `tone`),
    // never a neutral "Health" badge above a separate status line.
    root: {
      type: "list",
      items: { path: "items" },
      maxItems: 1,
    },
    empty: { title: "No health data", text: "No health checks answered for the linked system." },
  },
  dtoSchema: healthSummarySchema,
  async resolve({ context }) {
    return resolveHealthSummary({
      rpcClient: context.rpcClient,
      systemIds: context.systemIds,
    });
  },
});

const healthSectionWidget = defineEmbedWidget({
  id: "healthcheck.healthSection",
  surface: "entity-section",
  title: "Health",
  description: "The status of the systems this entity links to, and their checks summary.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    // The status IS the toned badge (rendered from the item's `badge` + `tone`),
    // never a neutral "Health" badge above a separate status line.
    root: {
      type: "list",
      items: { path: "items" },
      maxItems: 1,
    },
    empty: { title: "No health data", text: "No health checks answered for the linked systems." },
  },
  dtoSchema: healthSummarySchema,
  async resolve({ context }) {
    return resolveHealthSummary({
      rpcClient: context.rpcClient,
      systemIds: context.systemIds,
    });
  },
});

const checksSchema = z.object({
  checks: z
    .array(
      z.object({
        check: z.string().min(1).max(200),
        result: z.string().min(1).max(32),
        at: z.string().min(1).max(64),
      }),
    )
    .max(50),
});

/** Map each linked system id to its readable name (never a raw UUID). */
async function systemNames({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (systemIds.length === 0) return names;
  const wanted = new Set(systemIds);
  const { systems } = await rpcClient.forPlugin(CatalogApi).listSystems();
  for (const system of systems) {
    if (wanted.has(system.id)) names.set(system.id, system.name);
  }
  return names;
}

const checksWidget = defineEmbedWidget({
  id: "healthcheck.checks",
  surface: "entity-section",
  title: "Health checks",
  description: "Each check of the linked systems, with its human result and last run.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "check", label: "Check" },
        { key: "result", label: "Result" },
        { key: "at", label: "Ran", format: "relative-time" },
      ],
      rows: { path: "checks" },
      maxRows: 6,
    },
    empty: { title: "No checks", text: "No check is configured on the linked systems." },
  },
  dtoSchema: checksSchema,
  async resolve({ context }) {
    if (context.systemIds.length === 0) return { checks: [] };
    const { statuses } = await context.rpcClient
      .forPlugin(HealthCheckApi)
      .getBulkSystemHealthStatus({ systemIds: [...context.systemIds] });
    const checks: Array<{ check: string; result: string; at: string }> = [];
    for (const id of context.systemIds) {
      for (const check of statuses[id]?.checkStatuses ?? []) {
        checks.push({
          check: check.configurationName,
          result: CHECK_RESULT_WORD[check.status] ?? "No data",
          at: (check.lastRunAt ?? new Date(0)).toISOString(),
        });
      }
    }
    return { checks: checks.slice(0, 6) };
  },
});

const recentRunsSchema = z.object({
  runs: z
    .array(
      z.object({
        system: z.string().min(1).max(200),
        result: z.string().min(1).max(32),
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
        { key: "result", label: "Result" },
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
    const names = await systemNames({
      rpcClient: context.rpcClient,
      systemIds: context.systemIds,
    });
    const runs: Array<{ system: string; result: string; at: string }> = [];
    for (const systemId of context.systemIds.slice(0, 5)) {
      const { runs: history } = await client.getHistory({ systemId, limit: 5, sortOrder: "desc" });
      for (const run of history) {
        runs.push({
          system: names.get(run.systemId) ?? "A system",
          result: CHECK_RESULT_WORD[run.status] ?? "No data",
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
  for (const widget of [
    healthCardWidget,
    healthSectionWidget,
    checksWidget,
    recentRunsWidget,
  ]) {
    ext.register(widget);
  }
}
