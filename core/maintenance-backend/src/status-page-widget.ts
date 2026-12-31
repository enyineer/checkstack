import type { z } from "zod";
import { collectAllPages, Versioned } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi, assertCatalogResourcesReadable } from "@checkstack/catalog-common";
import {
  MaintenanceApi,
  type MaintenanceWithSystems,
  MAINTENANCE_MENTION_TYPE,
  MaintenanceConfigSchema,
  maintenanceResourceTypes,
} from "@checkstack/maintenance-common";
import {
  pluginMetadata as statusPagePluginMetadata,
  MaintenanceDtoSchema,
  type MaintenanceDtoItem,
  toPublicUpdate,
  resolveEventFeedScope,
  type InternalUpdate,
  type PublicUpdate,
} from "@checkstack/status-page-common";
import {
  defineWidgetType,
  type WidgetResolveContext,
  type StatusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";

type WidgetConfig = z.infer<typeof MaintenanceConfigSchema>;

const SYSTEM_TYPE = "catalog.system";
const GROUP_TYPE = "catalog.group";

/** Current membership of every catalog group, fetched once per page resolve. */
async function groupMembers(
  ctx: WidgetResolveContext,
): Promise<Map<string, string[]>> {
  const groups = await ctx.cache({ key: "catalog.groups", loader: async () => {
    const all = await ctx.rpcClient.forPlugin(CatalogApi).listGroups();
    return all.map((g) => ({ id: g.id, systemIds: g.systemIds }));
  } });
  return new Map(groups.map((g) => [g.id, g.systemIds] as const));
}

/**
 * Public updates, most-recent first. `max` caps the list for the summary BLOCK;
 * omit it (the detail page) to return ALL updates.
 */
function latestUpdates(
  updates: InternalUpdate[],
  max?: number,
): PublicUpdate[] {
  const sorted = updates
    // The public status page is anonymous: only `public`-visibility updates may
    // appear. `logged_in` / `internal` updates are filtered out here so they
    // never reach the unauthenticated projection (Item 3/5).
    .filter((u) => u.visibility === "public")
    .toSorted(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return (max === undefined ? sorted : sorted.slice(0, max)).map((u) =>
    toPublicUpdate(u),
  );
}

async function labelsFor(
  ctx: WidgetResolveContext,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const all = await ctx.cache({ key: "catalog.systemNames", loader: async () => {
    const { systems } = await ctx.rpcClient.forPlugin(CatalogApi).listSystems();
    return new Map(systems.map((s) => [s.id, s.name] as const));
  } });
  const out = new Map<string, string>();
  for (const id of ids) {
    const name = all.get(id);
    if (name !== undefined) out.set(id, name);
  }
  return out;
}

/**
 * The catalog system ids visible under the page's published-environment scope,
 * or null when the page publishes all environments (no filter). Resolved once
 * per page resolve (cache-keyed by the env set) from the catalog's own
 * env->systems mapping, so a system in NONE of the selected environments is
 * omitted from what the widget shows, offers for subscription, and emails about.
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
 * The CURRENT effective set of catalog system ids this maintenance config
 * surfaces: `(systemIds ∪ members(groupIds)) − excludedSystemIds`, expanded from
 * the SAME live catalog source (`groupMembers` via `listGroups`) the DTO resolve
 * uses, then INTERSECTED with the page's published-environment scope. Shared by
 * `resolvePublic` (what the widget shows) and `resolveScopedSystems` (what the
 * subscriber fan-out is allowed to email about) so the two can NEVER diverge.
 * Empty when nothing is bound (fail closed).
 */
async function effectiveScope(
  c: WidgetConfig,
  ctx: WidgetResolveContext,
): Promise<Set<string>> {
  if (c.systemIds.length === 0 && c.groupIds.length === 0) return new Set();
  const scope = resolveEventFeedScope({
    systemIds: c.systemIds,
    groupIds: c.groupIds,
    excludedSystemIds: c.excludedSystemIds,
    groupMembers: c.groupIds.length > 0 ? await groupMembers(ctx) : new Map(),
  });
  const visible = await envVisibleSystems(ctx);
  if (!visible) return scope;
  return new Set([...scope].filter((id) => visible.has(id)));
}

/**
 * Team-private maintenance ids, once per page resolve. The widget reads as a
 * trusted service (every maintenance), but a public page must never show a
 * maintenance a team marked private: the auth service's privacy set (cached
 * on the shared platform cache) is subtracted from every list it publishes.
 */
async function privateMaintenanceIds(
  ctx: WidgetResolveContext,
): Promise<Set<string>> {
  const ids = await ctx.cache({ key: "maintenance.privateIds", loader: () =>
    ctx.rpcClient.forPlugin(AuthApi).listPrivateObjectIds({
      objectType: maintenanceResourceTypes.maintenance,
    }) });
  return new Set(ids);
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * The maintenances among `ids` this config surfaces, past ones too: they affect a
 * bound system and no team keeps them private. Read by id, so a visitor who
 * names many ids never makes the page read all maintenances.
 */
async function surfaced({
  ids,
  config,
  ctx,
}: {
  ids: string[];
  config: WidgetConfig;
  ctx: WidgetResolveContext;
}): Promise<{ bound: Set<string>; items: MaintenanceWithSystems[] }> {
  const bound = await effectiveScope(config, ctx);
  if (bound.size === 0) return { bound, items: [] };
  const client = ctx.rpcClient.forPlugin(MaintenanceApi);
  const wanted = new Set(ids);
  const { items } = await collectAllPages({
    fetchPage: ({ limit, offset }) =>
      client.listMaintenances({ ids, includeCompleted: true, limit, offset }),
  });
  const hidden = await privateMaintenanceIds(ctx);
  return {
    bound,
    items: items.filter(
      (item) =>
        // Asked again: an instance of the release before ignores `ids`.
        wanted.has(item.id) &&
        !hidden.has(item.id) &&
        item.systemIds.some((systemId) => bound.has(systemId)),
    ),
  };
}

const maintenance = defineWidgetType({
  // Persisted page configs reference `statuspage.maintenance`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "maintenance",
  label: "Scheduled maintenance",
  // See the incidents widget: enables public resolution of `#` references to a
  // maintenance window this page surfaces.
  mentionType: MAINTENANCE_MENTION_TYPE,
  detailKind: "maintenance",
  // The renderer and the detail page ship in maintenance-frontend's lean
  // public remote, which the public (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/maintenance-frontend",
  description: "Upcoming and in-progress maintenance windows.",
  category: "Events",
  binding: "systems",
  config: new Versioned({ version: 1, schema: MaintenanceConfigSchema }),
  dtoSchema: MaintenanceDtoSchema,
  boundResources: (c) => {
    return [
      ...c.systemIds.map((id) => ({ resourceType: SYSTEM_TYPE, resourceId: id })),
      ...c.groupIds.map((id) => ({ resourceType: GROUP_TYPE, resourceId: id })),
    ];
  },
  assertBindingsReadable: async ({ userClient, config: c }) => {
    await assertCatalogResourcesReadable({
      client: userClient.forPlugin(CatalogApi),
      systemIds: c.systemIds,
      groupIds: c.groupIds,
    });
  },
  // This widget surfaces the MAINTENANCE category: a page emails maintenance
  // subscribers about a system only when this widget shows it.
  subscriptionCategory: { id: "maintenance", label: "Scheduled maintenance" },
  publicSystemLabels: ({ config }) => config.systemLabels,
  // Send-time scoping for the subscriber fan-out uses the SAME expansion as the
  // DTO resolve, so a page never emails about a system its widget does not show.
  resolveScopedSystems: ({ config, ctx }) => effectiveScope(config, ctx),
  // Same effective scope WITH public display names, so the subscribe form can
  // offer a per-system scope. Applies the same public label override the widget
  // renders with, so a name here never differs from what the page shows.
  async resolveScopedSystemsDetailed({ config: c, ctx }) {
    const bound = await effectiveScope(c, ctx);
    if (bound.size === 0) return [];
    const names = await labelsFor(ctx, [...bound]);
    // A system without a public name is left out: its id means nothing to a
    // visitor and is internal.
    return [...bound].flatMap((id) => {
      const name = c.systemLabels[id] ?? ctx.publicSystemLabels?.[id] ?? names.get(id);
      return name === undefined ? [] : [{ id, name }];
    });
  },
  async resolvePublic({ config: c, ctx }) {
    // FAIL CLOSED with NO read when nothing is bound (never "all maintenances").
    // The effective scope is resolved at read time (shared with
    // resolveScopedSystems) so group members added later are included.
    const bound = await effectiveScope(c, ctx);
    if (bound.size === 0) return { maintenances: [] };
    const mc = ctx.rpcClient.forPlugin(MaintenanceApi);
    const { items: all } = await collectAllPages({
      fetchPage: ({ limit, offset }) =>
        mc.listMaintenances({
          includeCompleted: c.includePast,
          limit,
          offset,
        }),
    });
    const hidden = await privateMaintenanceIds(ctx);
    const inScope = all.filter(
      (m) => !hidden.has(m.id) && m.systemIds.some((s) => bound.has(s)),
    );
    // Active (scheduled/in-progress) shown SOONEST-first (by start); recently
    // completed shown most-recent-first and age-filtered by window end. (Done
    // inline rather than via selectEvents because active and past sort on
    // different timestamps here.)
    const at = (v: string | Date) =>
      v instanceof Date ? v.getTime() : new Date(v).getTime();
    const active = inScope
      .filter((m) => m.status === "scheduled" || m.status === "in_progress")
      .toSorted((a, b) => at(a.startAt) - at(b.startAt))
      .slice(0, c.limit);
    const cutoff = Date.now() - c.pastMaxAgeDays * 86_400_000;
    const past = c.includePast
      ? inScope
          .filter((m) => m.status === "completed" && at(m.endAt) >= cutoff)
          .toSorted((a, b) => at(b.endAt) - at(a.endAt))
          .slice(0, c.limit)
      : [];
    // Bound-only labels; a per-system PUBLIC label override wins over the raw
    // catalog name (same override path as the system-health widget) so the public
    // detail page never leaks an internal name inconsistently with the page.
    const names = await labelsFor(ctx, [...bound]);
    const labelOf = (id: string): string | undefined =>
      bound.has(id) ? (c.systemLabels[id] ?? ctx.publicSystemLabels?.[id] ?? names.get(id)) : undefined;
    const selected = [...active, ...past];
    // ONE bulk fetch of every selected maintenance's update timeline, instead
    // of an N+1 fan-out of `getMaintenance` per row. showUpdates=false still
    // skips the fetch entirely (perf). Updates are keyed by maintenance id.
    const bulkUpdates = c.showUpdates
      ? await mc.getBulkMaintenanceUpdates({
          maintenanceIds: selected.map((m) => m.id),
        })
      : undefined;
    const updatesByMaintenance: Record<string, InternalUpdate[]> =
      bulkUpdates?.updates ?? {};
    const items = selected.map((m) => ({
      id: m.id,
      title: m.title,
      status: m.status,
      startAt: iso(m.startAt),
      endAt: iso(m.endAt),
      systems: m.systemIds
        .map((id) => labelOf(id))
        .filter((l): l is string => l !== undefined),
      updates: latestUpdates(updatesByMaintenance[m.id] ?? [], c.maxUpdates),
    }));
    return { maintenances: items };
  },
  // Full detail for the individual maintenance page: the ONE maintenance's ALL
  // public updates (no `maxUpdates` cap) + its description ("what the maintenance
  // involves"). Scope-checked like resolvePublic; null for out-of-scope/unknown.
  async resolveDetail({ id, config: c, ctx }) {
    const { bound, items } = await surfaced({ ids: [id], config: c, ctx });
    const [found] = items;
    if (!found) return null;
    const names = await labelsFor(ctx, [...bound]);
    const labelOf = (sid: string): string | undefined =>
      bound.has(sid) ? (c.systemLabels[sid] ?? ctx.publicSystemLabels?.[sid] ?? names.get(sid)) : undefined;
    const bulk = await ctx.rpcClient.forPlugin(MaintenanceApi).getBulkMaintenanceUpdates({ maintenanceIds: [id] });
    const updates = latestUpdates(bulk.updates?.[id] ?? []);
    const item: MaintenanceDtoItem = {
      id: found.id,
      title: found.title,
      status: found.status,
      startAt: iso(found.startAt),
      endAt: iso(found.endAt),
      systems: found.systemIds
        .map((sid) => labelOf(sid))
        .filter((l): l is string => l !== undefined),
      ...(found.description ? { description: found.description } : {}),
      updates,
    };
    return item;
  },
  async resolveSurfacedIds({ ids, config, ctx }) {
    const { items } = await surfaced({ ids, config, ctx });
    return items.map(({ id }) => id);
  },
});

/** Register the maintenance-owned status-page widget under `statuspage.*`. */
export function registerMaintenanceStatusWidgets(
  ext: StatusWidgetTypeExtensionPoint,
): void {
  ext.register(maintenance);
}
