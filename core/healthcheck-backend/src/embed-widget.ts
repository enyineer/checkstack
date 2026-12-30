import { z } from "zod";

import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import {
  RESULT_VERDICT_WORD,
  resolveRoute,
  STATUS_RANK,
  STATUS_WORD,
  type StatusKind,
} from "@checkstack/common";
import { HealthCheckApi, MAX_BULK_SYSTEM_IDS, pluginMetadata } from "@checkstack/healthcheck-common";
import {
  resolveSystemStatus,
  TriageApi,
  verdictReason,
  verdictsFromGroups,
  type TriageGroup,
} from "@checkstack/triage-common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
  clipLabel,
} from "@checkstack/embed-backend-api";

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

/** A check's CURRENT status in one word, as the app says it (Up / Down). */
const CHECK_STATUS_WORD: Readonly<Record<string, string>> = {
  healthy: STATUS_WORD.up,
  degraded: STATUS_WORD.degraded,
  unhealthy: STATUS_WORD.down,
};

/** The result of ONE run in one word, as the app says it (Passed / Failed). */
const RUN_RESULT_WORD: Readonly<Record<string, string>> = {
  healthy: RESULT_VERDICT_WORD.passed,
  degraded: RESULT_VERDICT_WORD.degraded,
  unhealthy: RESULT_VERDICT_WORD.failed,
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
  const statuses = await systemStatusKinds({ rpcClient, systemIds });
  const [worst] = [...statuses.values()].toSorted(
    (a, b) => STATUS_RANK[b.kind] - STATUS_RANK[a.kind],
  );

  if (!worst || (worst.kind === "nodata" && worst.total === 0)) {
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

  const checks =
    worst.total === 0
      ? "No checks configured"
      : `${worst.passing} of ${worst.total} checks passing`;
  // "Down" next to "3 of 3 checks passing" needs its reason.
  const title = worst.reason ? `${worst.reason}. ${checks}` : checks;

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
  plugin: pluginMetadata,
  id: "health",
  surface: "entity-card",
  label: "Health",
  description: "The status of the Checkstack system this page belongs to.",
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
      rpcClient: context.userClient,
      systemIds: context.systemIds,
    });
  },
});

const healthSectionWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "healthSection",
  surface: "entity-section",
  label: "Health",
  description: "The status of the systems this page belongs to, and their checks summary.",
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
      rpcClient: context.userClient,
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
        /** Absent for a check that has not run yet. */
        at: z.string().min(1).max(64).optional(),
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
  plugin: pluginMetadata,
  id: "checks",
  surface: "entity-section",
  label: "Health checks",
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
    const { statuses } = await context.userClient
      .forPlugin(HealthCheckApi)
      .getBulkSystemHealthStatus({ systemIds: [...context.systemIds] });
    const checks: Array<{ check: string; result: string; at?: string }> = [];
    for (const id of context.systemIds) {
      for (const check of statuses[id]?.checkStatuses ?? []) {
        checks.push({
          check: clipLabel({ text: check.configurationName }),
          result: CHECK_STATUS_WORD[check.status] ?? STATUS_WORD.nodata,
          ...(check.lastRunAt ? { at: check.lastRunAt.toISOString() } : {}),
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
  plugin: pluginMetadata,
  id: "recentRuns",
  surface: "home",
  label: "Recent runs",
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
    const client = context.userClient.forPlugin(HealthCheckApi);
    const names = await systemNames({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
    });
    const runs: Array<{ system: string; result: string; at: string }> = [];
    for (const systemId of context.systemIds.slice(0, 5)) {
      const { runs: history } = await client.getHistory({ systemId, limit: 5, sortOrder: "desc" });
      for (const run of history) {
        runs.push({
          system: names.get(run.systemId) ?? "A system",
          result: RUN_RESULT_WORD[run.status] ?? STATUS_WORD.nodata,
          at: new Date(run.timestamp).toISOString(),
        });
      }
    }
    runs.sort((a, b) => b.at.localeCompare(a.at));
    return { runs: runs.slice(0, 5) };
  },
});

// ---------------------------------------------------------------------------
// Instance-scope overview widgets (the whole instance the viewer may read)
// ---------------------------------------------------------------------------

/** The statuses a system can be rolled up to, in the order the page lists them. */
const OVERVIEW_STATUSES = ["up", "degraded", "down", "maintenance", "paused", "nodata"] as const;
const overviewStatusSchema = z.enum(OVERVIEW_STATUSES);

/** The most systems the systems list carries (the rest are counted). */
export const SYSTEMS_OVERVIEW_CAP = 200;

/** `triage.getIssues` takes at most this many system ids per call. */
const TRIAGE_SYSTEM_IDS_PER_CALL = 500;

/**
 * The open issues of `systemIds`, read AS the viewer. A viewer who may not read
 * issues at all gets the checks' health alone, as in the app; any other failure
 * is an error, because "no issue" would show a system that is down as up. That
 * includes an answer in which one source (e.g. incidents) could not be read.
 */
async function readIssueGroups({
  rpcClient,
  systemIds,
  environmentId,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
  environmentId: string | undefined;
}): Promise<TriageGroup[]> {
  const client = rpcClient.forPlugin(TriageApi);
  try {
    const pages = await Promise.all(
      chunkIds({ ids: systemIds, size: TRIAGE_SYSTEM_IDS_PER_CALL }).map((chunk) =>
        client.getIssues({
          systemIds: chunk,
          environmentId: environmentId ?? null,
          includeAcknowledged: true,
          includeSnoozed: true,
        }),
      ),
    );
    const failed = new Set(pages.flatMap((page) => page.failedSources));
    if (failed.size > 0) {
      throw new Error(`Open issues could not be read from: ${[...failed].join(", ")}`);
    }
    return pages.flatMap((page) => page.groups);
  } catch (error) {
    if (error instanceof ORPCError && error.code === "FORBIDDEN") return [];
    throw error;
  }
}

interface SystemStatusSummary {
  kind: StatusKind;
  /** The kind of issue that decides the status, when the checks alone do not. */
  reason: string | null;
  passing: number;
  total: number;
}

/**
 * Each system's rolled-up status over `systemIds`: its open issues (incidents,
 * maintenances, ...) and its checks' health, by the one status rule of the app.
 * Read set-based, one call per chunk of ids, never one per system. A system no
 * source answered for counts as `nodata`.
 */
async function systemStatusKinds({
  rpcClient,
  systemIds,
  environmentId,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
  /**
   * Read each system's status IN this environment (its own slice of the health
   * matrix) instead of the cross-environment rollup. A system the environment
   * has no slice for (no check runs there) reads as `nodata`.
   */
  environmentId?: string;
}): Promise<Map<string, SystemStatusSummary>> {
  const out = new Map<string, SystemStatusSummary>();
  const groups = await readIssueGroups({ rpcClient, systemIds, environmentId });
  const verdicts = verdictsFromGroups({ groups });
  const groupById = new Map(groups.map((group) => [group.systemId, group]));
  // A system whose only problem is one it depends on has no group of its own.
  const affectedByOther = new Set(
    groups.flatMap((group) => group.downstream.map((system) => system.systemId)),
  );
  const client = rpcClient.forPlugin(HealthCheckApi);
  for (const chunk of chunkIds({ ids: systemIds, size: MAX_BULK_SYSTEM_IDS })) {
    let statuses: Record<
      string,
      { status: "healthy" | "unhealthy" | "degraded" | "unknown"; checkStatuses: Array<{ status: string }> } | undefined
    >;
    if (environmentId === undefined) {
      const bulk = await client.getBulkSystemHealthStatus({ systemIds: chunk });
      statuses = bulk.statuses;
    } else {
      const matrix = await client.getBulkSystemHealthMatrix({ systemIds: chunk });
      statuses = Object.fromEntries(
        Object.entries(matrix.statuses).map(([id, entry]) => [id, entry.environments[environmentId]]),
      );
    }
    for (const id of chunk) {
      const entry = statuses[id];
      const healthStatus = entry && statusKindFromHealth(entry.status);
      const kind = resolveSystemStatus({
        issueStatus: verdicts.get(id) ?? null,
        healthStatus,
      });
      const checks = entry?.checkStatuses ?? [];
      out.set(id, {
        kind,
        reason:
          kind === (healthStatus ?? "nodata")
            ? null
            : (verdictReason({ group: groupById.get(id), includeTitle: false }) ??
              (affectedByOther.has(id) ? "Affected by another system" : null)),
        passing: checks.filter((check) => check.status === "healthy").length,
        total: checks.length,
      });
    }
  }
  return out;
}

const fleetHealthSchema = z.object({
  total: z.number().int().min(0),
  counts: z.object({
    up: z.number().int().min(0),
    degraded: z.number().int().min(0),
    down: z.number().int().min(0),
    maintenance: z.number().int().min(0),
    paused: z.number().int().min(0),
    nodata: z.number().int().min(0),
  }),
});

/** The fleet's status counts over `systemIds`. */
export async function resolveFleetHealth({
  rpcClient,
  systemIds,
  environmentId,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
  environmentId?: string;
}): Promise<z.infer<typeof fleetHealthSchema>> {
  const counts = { up: 0, degraded: 0, down: 0, maintenance: 0, paused: 0, nodata: 0 };
  if (systemIds.length === 0) return { total: 0, counts };
  const kinds = await systemStatusKinds({ rpcClient, systemIds, environmentId });
  for (const { kind } of kinds.values()) counts[kind] += 1;
  return { total: systemIds.length, counts };
}

const fleetHealthWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "fleetHealth",
  surface: "home",
  scope: "instance",
  label: "Fleet health",
  description: "How many of the systems you can read are up, degraded or down.",
  appliesTo: {},
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "section",
      title: "Fleet health",
      children: [
        { type: "stat", label: "Systems", value: { path: "total", format: "number" } },
        { type: "stat", label: STATUS_WORD.up, value: { path: "counts.up", format: "number" } },
        { type: "stat", label: "Degraded", value: { path: "counts.degraded", format: "number" } },
        { type: "stat", label: "Down", value: { path: "counts.down", format: "number" } },
      ],
    },
    empty: { title: "No systems", text: "No system you can read has a health status yet." },
  },
  dtoSchema: fleetHealthSchema,
  async resolve({ context }) {
    return resolveFleetHealth({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
      environmentId: context.environmentId,
    });
  },
});

const systemsOverviewSchema = z.object({
  total: z.number().int().min(0),
  systems: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().min(1).max(200),
        status: overviewStatusSchema,
        statusLabel: z.string().min(1).max(32),
        tone: widgetToneSchema,
        checksPassing: z.number().int().min(0),
        checksTotal: z.number().int().min(0),
        href: z.string().min(1).max(512),
      }),
    )
    .max(SYSTEMS_OVERVIEW_CAP),
});

/**
 * The systems over `systemIds` with their status, worst first then by name,
 * cut to {@link SYSTEMS_OVERVIEW_CAP} (`total` still counts every system).
 */
export async function resolveSystemsOverview({
  rpcClient,
  systemIds,
  environmentId,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
  environmentId?: string;
}): Promise<z.infer<typeof systemsOverviewSchema>> {
  if (systemIds.length === 0) return { total: 0, systems: [] };
  const [kinds, names] = await Promise.all([
    systemStatusKinds({ rpcClient, systemIds, environmentId }),
    systemNames({ rpcClient, systemIds }),
  ]);
  const rows = systemIds.map((id) => {
    const status = kinds.get(id) ?? { kind: "nodata" as const, reason: null, passing: 0, total: 0 };
    return {
      id,
      name: names.get(id) ?? "A system",
      status: status.kind,
      statusLabel: STATUS_WORD[status.kind],
      tone: TONE_BY_STATUS[status.kind],
      checksPassing: status.passing,
      checksTotal: status.total,
      href: resolveRoute(catalogRoutes.routes.systemDetail, { systemId: id }),
    };
  });
  rows.sort(
    (a, b) =>
      STATUS_RANK[b.status] - STATUS_RANK[a.status] || a.name.localeCompare(b.name),
  );
  return { total: systemIds.length, systems: rows.slice(0, SYSTEMS_OVERVIEW_CAP) };
}

const systemsOverviewWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "systemsOverview",
  surface: "home",
  scope: "instance",
  label: "Systems",
  description: "The systems you can read with their health status, worst first.",
  appliesTo: {},
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "name", label: "System" },
        { key: "statusLabel", label: "Status" },
      ],
      rows: { path: "systems" },
      maxRows: 10,
    },
    empty: { title: "No systems", text: "No system you can read yet." },
  },
  dtoSchema: systemsOverviewSchema,
  async resolve({ context }) {
    return resolveSystemsOverview({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
      environmentId: context.environmentId,
    });
  },
  isTruncated: (data) => data.total > data.systems.length,
});

// ---------------------------------------------------------------------------
// healthcheck.checkHistory: a compact run history per check (entity section)
// ---------------------------------------------------------------------------

/** The most runs per check, and checks, the history lists. */
export const CHECK_HISTORY_RUNS = 30;
export const CHECK_HISTORY_CHECKS = 20;
/** At most this many of an entity's systems are read (one history read each). */
const CHECK_HISTORY_SYSTEMS = 5;

const checkHistorySchema = z.object({
  checks: z
    .array(
      z.object({
        check: z.string().min(1).max(200),
        runs: z
          .array(
            z.object({
              result: z.string().min(1).max(32),
              at: z.string().min(1).max(64),
            }),
          )
          .max(CHECK_HISTORY_RUNS),
      }),
    )
    .max(CHECK_HISTORY_CHECKS),
});

/**
 * Each check's recent runs, oldest first. Read AS the viewer: the run history
 * applies the health plugin's own row rule (a team-private check the viewer
 * holds no grant on contributes no rows), and one `getHistory` call per system
 * (at most five) returns the newest 100 runs of ALL its checks, grouped here,
 * never one query per check. A check's name comes from the system's status
 * read; a check with no readable runs is not listed.
 */
export async function resolveCheckHistory({
  client,
  systemIds,
}: {
  client: RpcClient;
  systemIds: readonly string[];
}): Promise<z.infer<typeof checkHistorySchema>> {
  if (systemIds.length === 0) return { checks: [] };
  const health = client.forPlugin(HealthCheckApi);
  const wanted = systemIds.slice(0, CHECK_HISTORY_SYSTEMS);
  const [{ statuses }, pages] = await Promise.all([
    health.getBulkSystemHealthStatus({ systemIds: [...wanted] }),
    Promise.all(
      wanted.map((systemId) =>
        health.getHistory({ systemId, limit: 100, sortOrder: "desc" }),
      ),
    ),
  ]);
  const names = new Map<string, string>();
  for (const id of wanted) {
    for (const check of statuses[id]?.checkStatuses ?? []) {
      names.set(check.configurationId, check.configurationName);
    }
  }
  const byCheck = new Map<string, Array<{ result: string; at: Date }>>();
  for (const page of pages) {
    for (const run of page.runs) {
      const list = byCheck.get(run.configurationId) ?? [];
      list.push({ result: RUN_RESULT_WORD[run.status] ?? STATUS_WORD.nodata, at: new Date(run.timestamp) });
      byCheck.set(run.configurationId, list);
    }
  }
  const checks = [...byCheck.entries()]
    .map(([configurationId, runs]) => ({
      check: clipLabel({ text: names.get(configurationId) ?? "A check" }),
      latest: Math.max(...runs.map((run) => run.at.getTime())),
      runs: runs
        .toSorted((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, CHECK_HISTORY_RUNS)
        .toReversed()
        .map((run) => ({ result: run.result, at: run.at.toISOString() })),
    }))
    .toSorted((a, b) => b.latest - a.latest || a.check.localeCompare(b.check))
    .slice(0, CHECK_HISTORY_CHECKS)
    .map(({ check, runs }) => ({ check, runs }));
  return { checks };
}

const checkHistoryWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "checkHistory",
  surface: "entity-section",
  label: "Check history",
  description: "The recent runs of each check on the systems this page belongs to.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: { procedure: "healthcheck.getHistory", inputMapping: { systemIds: "systemIds" } },
  layout: {
    version: 1,
    root: { type: "list", items: { path: "checks" }, maxItems: 6 },
    empty: { title: "No runs yet", text: "No check has run on the linked systems." },
  },
  dtoSchema: checkHistorySchema,
  async resolve({ context }) {
    return resolveCheckHistory({ client: context.userClient, systemIds: context.systemIds });
  },
});

/** Register the healthcheck-owned embed widgets. */
export function registerHealthcheckEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [
    healthCardWidget,
    healthSectionWidget,
    checksWidget,
    recentRunsWidget,
    fleetHealthWidget,
    systemsOverviewWidget,
    checkHistoryWidget,
  ]) {
    ext.register(widget);
  }
}
