import type { z } from "zod";
import {
  collectAllPages,
  statusKindOrUndefined,
  Versioned,
} from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi, assertCatalogResourcesReadable } from "@checkstack/catalog-common";
import {
  IncidentApi,
  type IncidentWithSystems,
  INCIDENT_MENTION_TYPE,
  incidentSeverityLabel,
  incidentSeverityToKind,
  type IncidentSeverity,
  IncidentsConfigSchema,
  incidentResourceTypes,
} from "@checkstack/incident-common";
import {
  pluginMetadata as statusPagePluginMetadata,
  IncidentsDtoSchema,
  type IncidentDtoItem,
  type PublicStatus,
  statusKindToPublic,
  toPublicUpdate,
  selectEvents,
  resolveEventFeedScope,
  type InternalUpdate,
  type PublicUpdate,
} from "@checkstack/status-page-common";
import {
  defineWidgetType,
  type WidgetResolveContext,
  type StatusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";

type WidgetConfig = z.infer<typeof IncidentsConfigSchema>;

/**
 * The public status an OPEN incident gives the systems it affects: the same
 * severity -> status rule the app's triage verdict uses (`incidentSeverityToKind`:
 * critical = down, major = degraded, minor = neutral), on the public vocabulary.
 * `undefined` for a neutral incident.
 */
export function incidentPublicImpact({
  severity,
}: {
  severity: IncidentSeverity;
}): PublicStatus | undefined {
  const kind = statusKindOrUndefined(incidentSeverityToKind({ severity }));
  return kind ? statusKindToPublic({ kind }) : undefined;
}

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
 * The CURRENT effective set of catalog system ids this incidents config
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
 * Team-private incident ids, once per page resolve. The widget reads as a
 * trusted service (every incident), but a public page must never show an
 * incident a team marked private: the auth service's privacy set (cached on
 * the shared platform cache) is subtracted from every list it publishes.
 */
async function privateIncidentIds(ctx: WidgetResolveContext): Promise<Set<string>> {
  const ids = await ctx.cache({ key: "incident.privateIds", loader: () =>
    ctx.rpcClient
      .forPlugin(AuthApi)
      .listPrivateObjectIds({ objectType: incidentResourceTypes.incident }) });
  return new Set(ids);
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Public updates, most-recent first (the current progress at the top). `max`
 * caps the list for the summary BLOCK; omit it (the detail page) to return ALL
 * updates.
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
 * The incidents among `ids` this config surfaces, past ones too: they affect a
 * bound system and no team keeps them private. Read by id, so a visitor who
 * names many ids never makes the page read all incidents.
 */
async function surfaced({
  ids,
  config,
  ctx,
}: {
  ids: string[];
  config: WidgetConfig;
  ctx: WidgetResolveContext;
}): Promise<{ bound: Set<string>; items: IncidentWithSystems[] }> {
  const bound = await effectiveScope(config, ctx);
  if (bound.size === 0) return { bound, items: [] };
  const client = ctx.rpcClient.forPlugin(IncidentApi);
  const wanted = new Set(ids);
  const { items } = await collectAllPages({
    fetchPage: ({ limit, offset }) =>
      client.listIncidents({ ids, includeResolved: true, limit, offset }),
  });
  const hidden = await privateIncidentIds(ctx);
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

const incidents = defineWidgetType({
  // Persisted page configs reference `statuspage.incidents`.
  idNamespace: statusPagePluginMetadata.pluginId,
  id: "incidents",
  label: "Incidents",
  // Lets a public page turn a `#` reference to an incident into a link to its
  // public detail page - but only for an incident THIS page surfaces, which is
  // the same gate `resolveDetail` below enforces.
  mentionType: INCIDENT_MENTION_TYPE,
  detailKind: "incident",
  // The renderer and the detail page ship in incident-frontend's lean public
  // remote, which the public (custom-domain) bundle loads on demand.
  rendererRemote: "@checkstack/incident-frontend",
  description: "Recent unresolved incidents with their update timeline.",
  category: "Events",
  binding: "systems",
  config: new Versioned({ version: 1, schema: IncidentsConfigSchema }),
  dtoSchema: IncidentsDtoSchema,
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
  // This widget surfaces the INCIDENT category: a page emails incident
  // subscribers about a system only when this widget shows it.
  subscriptionCategory: { id: "incident", label: "Incidents" },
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
    // FAIL CLOSED with NO read when nothing is bound: never fall back to "all
    // incidents" (that would be a trusted-service read of every incident). The
    // effective scope is resolved at read time (shared with resolveScopedSystems)
    // so group members added later are included.
    const bound = await effectiveScope(c, ctx);
    if (bound.size === 0) return { incidents: [] };
    const inc = ctx.rpcClient.forPlugin(IncidentApi);
    const { items: all } = await collectAllPages({
      fetchPage: ({ limit, offset }) =>
        inc.listIncidents({ includeResolved: c.includePast, limit, offset }),
    });
    const hidden = await privateIncidentIds(ctx);
    const inScope = all.filter(
      (i) => !hidden.has(i.id) && i.systemIds.some((s) => bound.has(s)),
    );
    // Active first, then recently-resolved within the configured max age.
    const { active, past } = selectEvents({
      items: inScope,
      isPast: (i) => i.status === "resolved",
      timestampOf: (i) => i.resolvedAt ?? i.updatedAt,
      includePast: c.includePast,
      pastMaxAgeDays: c.pastMaxAgeDays,
      limit: c.limit,
      now: Date.now(),
    });
    // Only label BOUND systems; an unbound co-affected system must not leak.
    // A per-system PUBLIC label override wins over the raw catalog name (same
    // override path as the system-health widget), so the public detail page never
    // leaks an internal name inconsistently with the rest of the page.
    const names = await labelsFor(ctx, [...bound]);
    const labelOf = (id: string): string | undefined =>
      bound.has(id) ? (c.systemLabels[id] ?? ctx.publicSystemLabels?.[id] ?? names.get(id)) : undefined;
    const selected = [...active, ...past];
    // ONE bulk fetch of every selected incident's update timeline, instead of
    // an N+1 fan-out of `getIncident` per row. showUpdates=false still skips
    // the fetch entirely (perf). Each incident's updates are keyed by its id.
    const bulkUpdates = c.showUpdates
      ? await inc.getBulkIncidentUpdates({
          incidentIds: selected.map((i) => i.id),
        })
      : undefined;
    const updatesByIncident: Record<string, InternalUpdate[]> =
      bulkUpdates?.updates ?? {};
    const items = selected.map((i) => {
      const updates = latestUpdates(
        updatesByIncident[i.id] ?? [],
        c.maxUpdates,
      );
      const resolved = i.status === "resolved";
      const impact = resolved ? undefined : incidentPublicImpact(i);
      return {
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        severityLabel: incidentSeverityLabel({ severity: i.severity }),
        ...(impact ? { impact } : {}),
        systems: i.systemIds
          .map((id) => labelOf(id))
          .filter((l): l is string => l !== undefined),
        startedAt: iso(i.createdAt),
        ...(resolved ? { resolvedAt: iso(i.resolvedAt ?? i.updatedAt) } : {}),
        updates,
      };
    });
    return { incidents: items };
  },
  // Full detail for the individual incident page: the ONE incident's ALL public
  // updates (no `maxUpdates` cap) + its description. Scope-checked the same way
  // as resolvePublic; returns null for an out-of-scope / unknown id.
  async resolveDetail({ id, config: c, ctx }) {
    const { bound, items } = await surfaced({ ids: [id], config: c, ctx });
    const [found] = items;
    if (!found) return null;
    const names = await labelsFor(ctx, [...bound]);
    const labelOf = (sid: string): string | undefined =>
      bound.has(sid) ? (c.systemLabels[sid] ?? ctx.publicSystemLabels?.[sid] ?? names.get(sid)) : undefined;
    const bulk = await ctx.rpcClient.forPlugin(IncidentApi).getBulkIncidentUpdates({ incidentIds: [id] });
    const updates = latestUpdates(bulk.updates?.[id] ?? []);
    const resolved = found.status === "resolved";
    const impact = resolved ? undefined : incidentPublicImpact(found);
    const item: IncidentDtoItem = {
      id: found.id,
      title: found.title,
      status: found.status,
      severity: found.severity,
      severityLabel: incidentSeverityLabel({ severity: found.severity }),
      ...(impact ? { impact } : {}),
      systems: found.systemIds
        .map((sid) => labelOf(sid))
        .filter((l): l is string => l !== undefined),
      startedAt: iso(found.createdAt),
      ...(resolved
        ? { resolvedAt: iso(found.resolvedAt ?? found.updatedAt) }
        : {}),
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

/** Register the incident-owned status-page widget under the `statuspage.*` namespace. */
export function registerIncidentStatusWidgets(
  ext: StatusWidgetTypeExtensionPoint,
): void {
  ext.register(incidents);
}
