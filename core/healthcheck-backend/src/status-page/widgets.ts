import { CatalogApi, assertCatalogResourcesReadable } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import type { z } from "zod";
import {
  pluginMetadata as statusPagePluginMetadata,
  BannerDtoSchema,
  SystemHealthDtoSchema,
  GroupStatusDtoSchema,
  UptimeDtoSchema,
  rollupOverallStatus,
  type PublicStatus,
} from "@checkstack/status-page-common";
import {
  defineWidgetType,
  type WidgetResolveContext,
  type StatusWidgetTypeExtensionPoint,
  type WidgetSubscriptionCategory,
} from "@checkstack/status-page-backend-api";
import {
  HealthCheckApi,
  BannerConfigSchema,
  SystemHealthConfigSchema,
  GroupStatusConfigSchema,
  UptimeConfigSchema,
} from "@checkstack/healthcheck-common";
import type { RpcClient } from "@checkstack/backend-api";
import { TriageApi, type ScopedIssueStatus } from "@checkstack/triage-common";
import { STATUS_WORD, worstStatus, type StatusKind, Versioned } from "@checkstack/common";
import {
  healthToStatusKind,
  resolvePublicSystemStatus,
  statusBannerTitle,
  visitorIssues,
} from "./rollup";

const SYSTEM_TYPE = "catalog.system";
const GROUP_TYPE = "catalog.group";

/**
 * The catalog system ids visible under the page's published-environment scope,
 * or null when the page publishes all environments (no filter). Resolved once
 * per page resolve (cache-keyed by the env set) from the catalog's own
 * env->systems mapping, so a system in NONE of the selected environments is
 * omitted from every health widget.
 */
async function envVisibleSystems(
  ctx: WidgetResolveContext,
): Promise<Set<string> | null> {
  const envIds = ctx.publishedEnvironmentIds;
  if (!envIds || envIds.length === 0) return null;
  const key = `catalog.systemsInEnv:${[...envIds].toSorted().join(",")}`;
  const ids = await ctx.cache({ key, loader: async () => {
    const envs = await ctx.rpcClient
      .forPlugin(CatalogApi)
      .resolveEnvironments({ environmentIds: envIds });
    const set = new Set<string>();
    for (const env of envs) for (const s of env.systemIds) set.add(s);
    return [...set];
  } });
  return new Set(ids);
}

/**
 * Restrict a widget's configured system ids to those visible under the page's
 * published-environment scope. Returns the ids unchanged when the page publishes
 * all environments.
 */
async function scopeToEnv(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<string[]> {
  const visible = await envVisibleSystems(ctx);
  if (!visible) return ids;
  return ids.filter((id) => visible.has(id));
}

/*
 * The CURRENT set of catalog system ids each health widget surfaces, resolved
 * from the SAME config the DTO resolve reads and intersected with the page's
 * published-environment scope. Shared by `resolvePublic` (what the widget shows)
 * and `resolveScopedSystems` / `resolveScopedSystemsDetailed` (what the
 * subscriber fan-out may email about), so the shown set and the emailed-about set
 * can never drift.
 */

type BannerConfig = z.infer<typeof BannerConfigSchema>;
type SystemHealthConfig = z.infer<typeof SystemHealthConfigSchema>;
type GroupStatusConfig = z.infer<typeof GroupStatusConfigSchema>;
type UptimeConfig = z.infer<typeof UptimeConfigSchema>;

async function bannerScopedIds(
  config: BannerConfig,
  ctx: WidgetResolveContext,
): Promise<string[]> {
  return scopeToEnv(ctx, config.systemIds);
}

async function systemHealthScopedItems(
  config: SystemHealthConfig,
  ctx: WidgetResolveContext,
) {
  const visible = await envVisibleSystems(ctx);
  return visible
    ? config.items.filter((i) => visible.has(i.systemId))
    : config.items;
}

async function groupStatusScopedIds(
  config: GroupStatusConfig,
  ctx: WidgetResolveContext,
): Promise<string[]> {
  const groups = await allGroups(ctx);
  const group = groups.find((g) => g.id === config.groupId);
  return scopeToEnv(ctx, group?.systemIds ?? []);
}

async function uptimeScopedIds(
  config: UptimeConfig,
  ctx: WidgetResolveContext,
): Promise<string[]> {
  return scopeToEnv(ctx, [config.systemId]);
}

function uptimeToStatus(pct: number): PublicStatus {
  if (pct >= 99.5) return "operational";
  if (pct >= 95) return "degraded";
  return "major_outage";
}

/** All systems' id -> name, fetched once per page resolve. */
function systemNames(ctx: WidgetResolveContext): Promise<Map<string, string>> {
  return ctx.cache({ key: "catalog.systemNames", loader: async () => {
    const { systems } = await ctx.rpcClient.forPlugin(CatalogApi).listSystems();
    return new Map(systems.map((s) => [s.id, s.name]));
  } });
}

/** All catalog groups, fetched once per page resolve. */
function allGroups(
  ctx: WidgetResolveContext,
): Promise<Array<{ id: string; name: string; systemIds: string[] }>> {
  return ctx.cache({ key: "catalog.groups", loader: async () => {
    const groups = await ctx.rpcClient.forPlugin(CatalogApi).listGroups();
    return groups.map((g) => ({ id: g.id, name: g.name, systemIds: g.systemIds }));
  } });
}

/**
 * The systems of `ids` that have a public name. One without a name (deleted
 * from the catalog) is left out: a visitor never sees an internal id.
 */
async function namedSystems({
  ctx,
  ids,
  labelOf,
}: {
  ctx: WidgetResolveContext;
  ids: string[];
  /** The name this block gives a system, which wins. */
  labelOf?: (id: string) => string | undefined;
}): Promise<Array<{ id: string; name: string }>> {
  const names = await labelsFor(ctx, ids);
  return ids.flatMap((id) => {
    const name = labelOf?.(id) ?? ctx.publicSystemLabels?.[id] ?? names.get(id);
    return name === undefined ? [] : [{ id, name }];
  });
}

async function labelsFor(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Map<string, string>> {
  const all = await systemNames(ctx);
  const out = new Map<string, string>();
  for (const id of ids) {
    const name = all.get(id);
    if (name !== undefined) out.set(id, name);
  }
  return out;
}

async function inMaintenance(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { maintenances } = await ctx.rpcClient
    .forPlugin(MaintenanceApi)
    .getBulkMaintenancesForSystems({ systemIds: ids });
  const out = new Set<string>();
  for (const id of ids) {
    if ((maintenances[id] ?? []).some((m) => m.status === "in_progress")) {
      out.add(id);
    }
  }
  return out;
}

/**
 * Per-system MEASURED health in the app's status vocabulary (what the checks
 * report, before any issue verdict).
 *
 * - Page publishes ALL environments: the cross-environment rollup via
 *   `getBulkSystemHealthStatus`, which folds active incident overrides into the
 *   status.
 * - Page publishes a SPECIFIC environment set: the per-environment matrix over
 *   ONLY the selected environments (worst wins), then the whole-system incident
 *   override folded IN. Overrides are whole-system (not env-scoped), so a system
 *   whose checks are green in the selected env but which is under an active
 *   incident-forced outage still reads as an outage.
 *
 * In BOTH modes only the derived status enum is read - never `override.reason`
 * (the incident TITLE) or per-check detail - so no internal name reaches a
 * public widget DTO. A system no health source answered for is absent.
 */
async function measuredHealth(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Map<string, StatusKind>> {
  const out = new Map<string, StatusKind>();
  if (ids.length === 0) return out;
  const envIds = ctx.publishedEnvironmentIds;
  if (envIds && envIds.length > 0) {
    const client = ctx.rpcClient.forPlugin(HealthCheckApi);
    const [matrixRes, bulkRes] = await Promise.all([
      client.getBulkSystemHealthMatrix({ systemIds: ids }),
      client.getBulkSystemHealthStatus({ systemIds: ids }),
    ]);
    for (const id of ids) {
      const environments = matrixRes.statuses[id]?.environments ?? {};
      const overrideStatus = bulkRes.statuses[id]?.override?.status;
      const worst = worstStatus({
        statuses: [
          ...envIds.flatMap((envId) => {
            const slice = environments[envId];
            return slice ? [healthToStatusKind(slice.status)] : [];
          }),
          overrideStatus ? healthToStatusKind(overrideStatus) : undefined,
        ],
      });
      if (worst) out.set(id, worst);
    }
    return out;
  }
  const { statuses } = await ctx.rpcClient
    .forPlugin(HealthCheckApi)
    .getBulkSystemHealthStatus({ systemIds: ids });
  for (const [systemId, value] of Object.entries(statuses)) {
    if (value) out.set(systemId, healthToStatusKind(value.status));
  }
  return out;
}

/** `getIssues` takes at most this many system ids per call. */
const TRIAGE_BATCH = 500;

/**
 * Per-system triage issues (scope + status only), read as the trusted service
 * so nothing is missing. Only issues whose kind counts for visitors are kept
 * (`countsForVisitors`): an internal problem, such as a missed SLO, never
 * changes a public page. Of those only the status enum and the environment id
 * are kept: no title, no kind reason, nothing internal.
 * Snoozes and acknowledgements are per-person triage state and never hide a
 * problem from the public page.
 *
 * When triage cannot answer, the in-progress maintenances are still read, so
 * the page shows what is known. `complete` is false then, and also when a source
 * that counts for visitors failed: no issue is no proof that a system works.
 */
async function triageIssues(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<{ issues: Map<string, ScopedIssueStatus[]>; complete: boolean }> {
  const out = new Map<string, ScopedIssueStatus[]>();
  let complete = true;
  if (ids.length === 0) return { issues: out, complete };
  try {
    const client = ctx.rpcClient.forPlugin(TriageApi);
    for (let index = 0; index < ids.length; index += TRIAGE_BATCH) {
      const { groups, failedSourcesForVisitors } = await client.getIssues({
        systemIds: ids.slice(index, index + TRIAGE_BATCH),
        includeAcknowledged: true,
        includeSnoozed: true,
      });
      if (failedSourcesForVisitors?.length) complete = false;
      for (const group of groups) {
        out.set(
          group.systemId,
          visitorIssues({ issues: group.issues }),
        );
        // A system that is only affected by another one has no group of its
        // own. A dependency problem counts in every environment.
        for (const system of group.downstream) {
          out.set(system.systemId, [
            { environmentId: null, status: system.visitorStatus },
          ]);
        }
      }
    }
    return { issues: out, complete };
  } catch {
    const maint = await inMaintenance(ctx, ids);
    for (const id of maint) {
      // What an earlier batch already told about the system stays.
      out.set(id, [
        ...(out.get(id) ?? []),
        { environmentId: null, status: "maintenance" },
      ]);
    }
    return { issues: out, complete: false };
  }
}

/**
 * Every listed system's PUBLIC status, by the app's one status rule
 * (`resolvePublicSystemStatus`): triage verdict + measured health. Resolved
 * once per page resolve for a given id set.
 */
async function systemPublicStatuses(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Map<string, PublicStatus>> {
  const key = `healthcheck.publicStatuses:${[...ids].toSorted().join(",")}`;
  const entries = await ctx.cache({ key, loader: async () => {
    const [health, { issues, complete }] = await Promise.all([
      measuredHealth(ctx, ids),
      triageIssues(ctx, ids),
    ]);
    return ids.map(
      (id) =>
        [
          id,
          resolvePublicSystemStatus({
            health: health.get(id),
            issues: issues.get(id) ?? [],
            issuesComplete: complete,
            publishedEnvironmentIds: ctx.publishedEnvironmentIds,
          }),
        ] as const,
    );
  } });
  return new Map(entries);
}

function publicStatus({
  systemId,
  statuses,
}: {
  systemId: string;
  statuses: Map<string, PublicStatus>;
}): PublicStatus {
  return statuses.get(systemId) ?? "unknown";
}

/** assertBindingsReadable for system-bound widgets. */
const assertSystems =
  <TConfig>(
    getIds: (config: TConfig) => { systemIds?: string[]; groupIds?: string[] },
  ) =>
  async ({ userClient, config }: { userClient: RpcClient; config: TConfig }) => {
    const { systemIds, groupIds } = getIds(config);
    await assertCatalogResourcesReadable({
      client: userClient.forPlugin(CatalogApi),
      systemIds,
      groupIds,
    });
  };

/**
 * What a visitor who subscribed to status changes is told. The notification for
 * signed-in people names the check, the environment and the failure; the page
 * shows none of that, so neither does the email.
 */
export const HEALTH_SUBSCRIPTION: WidgetSubscriptionCategory = {
  id: "health",
  label: "Status changes",
  defaultEnabled: false,
  publicMessage: ({ systemName, status }) => {
    if (status === "healthy") {
      // One problem is over. Another one can still be open, so this does not
      // say that the system works again.
      return {
        title: `A problem with ${systemName} is resolved`,
        body: `A problem with **${systemName}** is resolved.`,
      };
    }
    const word = STATUS_WORD[healthToStatusKind(status)].toLowerCase();
    return {
      title: `${systemName} is ${word}`,
      body: `**${systemName}** is ${word}.`,
    };
  },
};

const banner = defineWidgetType({
  // Persisted page configs reference `statuspage.<id>`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "banner",
  // Rendered by healthcheck-frontend's lean public remote, which the public
  // (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/healthcheck-frontend",
  label: "Status banner",
  description: "Overall status rolled up from the selected systems.",
  category: "Status",
  binding: "systems",
  config: new Versioned({ version: 1, schema: BannerConfigSchema }),
  dtoSchema: BannerDtoSchema,
  boundResources: (config) =>
    config.systemIds.map((id) => ({
      resourceType: SYSTEM_TYPE,
      resourceId: id,
    })),
  assertBindingsReadable: assertSystems((c: BannerConfig) => ({
    systemIds: c.systemIds,
  })),
  subscriptionCategory: HEALTH_SUBSCRIPTION,
  resolveScopedSystems: async ({ config, ctx }) =>
    new Set(await bannerScopedIds(config, ctx)),
  async resolveScopedSystemsDetailed({ config, ctx }) {
    return namedSystems({ ctx, ids: await bannerScopedIds(config, ctx) });
  },
  async resolvePublic({ config: c, ctx }) {
    // Omit systems outside the page's published environments before rolling up.
    const ids = await bannerScopedIds(c, ctx);
    const statuses = await systemPublicStatuses(ctx, ids);
    const status = rollupOverallStatus(
      ids.map((systemId) => publicStatus({ systemId, statuses })),
    );
    return { status, title: c.title ?? statusBannerTitle(status) };
  },
});

/**
 * The public label of each system a system-health widget shows: the page
 * author's own label for the row, never the catalog name. Only items that carry
 * a label appear. Registered as the widget's `publicSystemLabels` hook, so the
 * status page shows the same public name in every block (never a system id).
 */
export function systemHealthPublicLabels({
  config,
}: {
  config: SystemHealthConfig;
}): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const item of config.items) {
    if (item.label) labels[item.systemId] = item.label;
  }
  return labels;
}

/** The page author's name per system of a system-health block. */
function labelOfItems(
  items: SystemHealthConfig["items"],
): (id: string) => string | undefined {
  const labels = new Map(items.map((item) => [item.systemId, item.label]));
  return (id) => labels.get(id) || undefined;
}

const systemHealth = defineWidgetType({
  // Persisted page configs reference `statuspage.<id>`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "systemHealth",
  // Rendered by healthcheck-frontend's lean public remote, which the public
  // (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/healthcheck-frontend",
  label: "System health",
  description: "A status row per selected system.",
  category: "Status",
  binding: "systems",
  config: new Versioned({ version: 1, schema: SystemHealthConfigSchema }),
  dtoSchema: SystemHealthDtoSchema,
  boundResources: (config) =>
    config.items.map((i) => ({
      resourceType: SYSTEM_TYPE,
      resourceId: i.systemId,
    })),
  assertBindingsReadable: assertSystems((c: SystemHealthConfig) => ({
    systemIds: c.items.map((i) => i.systemId),
  })),
  subscriptionCategory: HEALTH_SUBSCRIPTION,
  publicSystemLabels: ({ config }) => systemHealthPublicLabels({ config }),
  async resolveScopedSystems({ config, ctx }) {
    const items = await systemHealthScopedItems(config, ctx);
    return new Set(items.map((i) => i.systemId));
  },
  async resolveScopedSystemsDetailed({ config, ctx }) {
    const items = await systemHealthScopedItems(config, ctx);
    return namedSystems({
      ctx,
      ids: items.map((i) => i.systemId),
      labelOf: labelOfItems(items),
    });
  },
  async resolvePublic({ config: c, ctx }) {
    // Drop rows for systems outside the page's published environments.
    const items = await systemHealthScopedItems(c, ctx);
    const ids = items.map((i) => i.systemId);
    const statuses = await systemPublicStatuses(ctx, ids);
    const named = await namedSystems({ ctx, ids, labelOf: labelOfItems(items) });
    const uptime = c.showUptime ? await uptimeMap(ctx, ids) : undefined;
    const systems = named.map(({ id, name }) => {
      const pct = uptime?.get(id);
      return {
        label: name,
        status: publicStatus({ systemId: id, statuses }),
        ...(pct === undefined ? {} : { uptimePct: pct }),
      };
    });
    return { systems, ...(uptime ? { uptimeDays: UPTIME_DAYS } : {}) };
  },
});

/** The time the uptime next to a system covers. It is sent with the number. */
const UPTIME_DAYS = 30;

async function uptimeMap(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const end = new Date();
  const start = new Date(end.getTime() - UPTIME_DAYS * 86_400_000);
  // ONE bulk call for every system's uptime, instead of an N+1 fan-out of
  // per-system `getRunStats` (each holding a pooled connection). Systems with
  // no runs are omitted from `stats`, so they never enter the map - preserving
  // the previous "no runs => no misleading 0.00%" behavior exactly. When the
  // page publishes a specific environment set, uptime counts only runs in those
  // environments (env-less runs excluded).
  const { stats } = await ctx.rpcClient
    .forPlugin(HealthCheckApi)
    .getBulkRunStats({
      systemIds: ids,
      startDate: start,
      endDate: end,
      ...(ctx.publishedEnvironmentIds
        ? { environmentIds: ctx.publishedEnvironmentIds }
        : {}),
      maxBuckets: 1,
      // Only the uptime is shown.
      percentiles: false,
    });
  for (const systemId of ids) {
    const s = stats[systemId];
    if (s && s.total.runCount > 0) out.set(systemId, s.total.uptimePct);
  }
  return out;
}

const groupStatus = defineWidgetType({
  // Persisted page configs reference `statuspage.<id>`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "groupStatus",
  // Rendered by healthcheck-frontend's lean public remote, which the public
  // (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/healthcheck-frontend",
  label: "Group status",
  description: "Rolled-up status of every system in a catalog group.",
  category: "Status",
  binding: "group",
  config: new Versioned({ version: 1, schema: GroupStatusConfigSchema }),
  dtoSchema: GroupStatusDtoSchema,
  boundResources: (config) => [
    { resourceType: GROUP_TYPE, resourceId: config.groupId },
  ],
  assertBindingsReadable: assertSystems((c: GroupStatusConfig) => ({
    groupIds: [c.groupId],
  })),
  subscriptionCategory: HEALTH_SUBSCRIPTION,
  resolveScopedSystems: async ({ config, ctx }) =>
    new Set(await groupStatusScopedIds(config, ctx)),
  async resolveScopedSystemsDetailed({ config, ctx }) {
    return namedSystems({ ctx, ids: await groupStatusScopedIds(config, ctx) });
  },
  async resolvePublic({ config: c, ctx }) {
    const groups = await allGroups(ctx);
    const group = groups.find((g) => g.id === c.groupId);
    // Omit group members outside the page's published environments.
    const ids = await groupStatusScopedIds(c, ctx);
    const statuses = await systemPublicStatuses(ctx, ids);
    const members = await namedSystems({ ctx, ids });
    const systems = members.map(({ id, name }) => ({
      label: name,
      status: publicStatus({ systemId: id, statuses }),
    }));
    return {
      label: c.label ?? group?.name ?? "Group",
      // The same rule as the page header: down only when every member is down.
      status: rollupOverallStatus(systems.map((s) => s.status)),
      systems,
      collapseWhenHealthy: c.collapseWhenHealthy,
    };
  },
});

const uptime = defineWidgetType({
  // Persisted page configs reference `statuspage.<id>`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "uptime",
  // Rendered by healthcheck-frontend's lean public remote, which the public
  // (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/healthcheck-frontend",
  label: "Uptime history",
  description: "A daily uptime bar chart for one system.",
  category: "Status",
  binding: "system",
  config: new Versioned({ version: 1, schema: UptimeConfigSchema }),
  dtoSchema: UptimeDtoSchema,
  boundResources: (config) => [
    { resourceType: SYSTEM_TYPE, resourceId: config.systemId },
  ],
  assertBindingsReadable: assertSystems((c: UptimeConfig) => ({
    systemIds: [c.systemId],
  })),
  subscriptionCategory: HEALTH_SUBSCRIPTION,
  publicSystemLabels: ({ config }) =>
    config.label ? { [config.systemId]: config.label } : {},
  resolveScopedSystems: async ({ config, ctx }) =>
    new Set(await uptimeScopedIds(config, ctx)),
  async resolveScopedSystemsDetailed({ config: c, ctx }) {
    return namedSystems({
      ctx,
      ids: await uptimeScopedIds(c, ctx),
      labelOf: () => c.label,
    });
  },
  async resolvePublic({ config: c, ctx }) {
    const names = await labelsFor(ctx, [c.systemId]);
    // A deleted system has no name: the block then says what it shows, never the id.
    const label = c.label ??
      ctx.publicSystemLabels?.[c.systemId] ??
      names.get(c.systemId) ??
      "Uptime";
    // Omit this system's uptime when it is outside the page's published
    // environments: emit the blank empty-state DTO (empty bars) the sibling
    // health widgets use for out-of-scope systems, so the single-system uptime
    // widget never shows misleading or stale-environment uptime. Gated on the
    // CURRENT catalog env membership (`envVisibleSystems`), NOT on "getRunStats
    // returned nothing" - so a system removed from the published env but still
    // carrying old env-tagged runs is correctly blanked. No env filter (visible
    // is null) leaves behavior unchanged.
    const visible = await envVisibleSystems(ctx);
    if (visible && !visible.has(c.systemId)) {
      return { label, uptimePct: 0, bars: [] };
    }
    // Whole UTC days, today included, so one bar is one day and carries its name.
    const end = new Date(ctx.now);
    end.setUTCHours(24, 0, 0, 0);
    const start = new Date(end.getTime() - c.days * 86_400_000);
    const stats = await ctx.rpcClient.forPlugin(HealthCheckApi).getRunStats({
      systemId: c.systemId,
      startDate: start,
      endDate: end,
      // Scope uptime to the page's published environments when set.
      ...(ctx.publishedEnvironmentIds
        ? { environmentIds: ctx.publishedEnvironmentIds }
        : {}),
      maxBuckets: c.days,
    });
    const statuses = await systemPublicStatuses(ctx, [c.systemId]);
    return {
      label,
      currentStatus: publicStatus({ systemId: c.systemId, statuses }),
      uptimePct: stats.total.uptimePct,
      bars: stats.buckets.map((b) => ({
        date: b.start,
        uptimePct: b.uptimePct,
        status: uptimeToStatus(b.uptimePct),
      })),
    };
  },
});

/** Register the health-owned status-page widgets under the `statuspage.*` namespace. */
export function registerHealthcheckStatusWidgets(
  ext: StatusWidgetTypeExtensionPoint,
): void {
  for (const w of [banner, systemHealth, groupStatus, uptime]) ext.register(w);
}
