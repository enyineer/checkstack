import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import { MaintenanceApi, maintenanceRoutes, pluginMetadata } from "@checkstack/maintenance-common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend-api";

/**
 * The maintenance-owned embed widgets: the maintenance windows an entity's
 * systems are in or heading into (entity section), and the upcoming windows
 * across the viewer's systems (home). Every cell is a HUMAN label: the window's
 * lifecycle word ("In progress", "Scheduled"), never the raw enum or an ISO
 * timestamp; the host formats the one time it shows (`relative-time`).
 */

/** The human word for a maintenance window's lifecycle status. */
const STATUS_WORD: Readonly<Record<string, string>> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Canceled",
};

/**
 * The windows the widgets list: `scheduled` and `in_progress` ones. The status
 * is the SERVICE's effective status (`effective-status.ts`, derived from the
 * window and the clock by `getBulkMaintenancesForSystems`), the single source:
 * a window whose start has passed already reads `in_progress` and an elapsed one
 * reads `completed`, so the widgets do not derive anything themselves.
 */
type ListedState = "scheduled" | "in_progress";

function listedState({ status }: { status: string }): ListedState | undefined {
  return status === "scheduled" || status === "in_progress" ? status : undefined;
}

const windowsSchema = z.object({
  windows: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        system: z.string().min(1).max(200),
        status: z.string().min(1).max(32),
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

export async function resolveWindows(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof windowsSchema>> {
  if (systemIds.length === 0) return { windows: [] };
  const [names, { maintenances }] = await Promise.all([
    systemNames({ rpcClient, systemIds }),
    rpcClient
      .forPlugin(MaintenanceApi)
      .getBulkMaintenancesForSystems({ systemIds: [...systemIds] }),
  ]);
  const active = Object.entries(maintenances)
    .flatMap(([systemId, list]) =>
      list.map((maintenance) => ({
        systemId,
        maintenance,
        state: listedState(maintenance),
      })),
    )
    .filter(
      (entry): entry is typeof entry & { state: ListedState } =>
        entry.state !== undefined,
    );
  return {
    windows: active.slice(0, 20).map(({ systemId, maintenance, state }) => ({
      title: maintenance.title,
      system: names.get(systemId) ?? "A system",
      status: STATUS_WORD[state] ?? "Planned",
      at: new Date(maintenance.startAt).toISOString(),
    })),
  };
}

const maintenanceSection = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "forEntity",
  surface: "entity-section",
  label: "Maintenance",
  description: "The maintenance windows on the systems this entity links to.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "maintenance.getBulkMaintenancesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "title", label: "Window" },
        { key: "status", label: "Status" },
        { key: "at", label: "Starts", format: "relative-time" },
      ],
      rows: { path: "windows" },
      maxRows: 5,
    },
    empty: { title: "No maintenance", text: "No window is planned or in progress." },
  },
  dtoSchema: windowsSchema,
  async resolve({ context }) {
    return resolveWindows(context.userClient, context.systemIds);
  },
});

const upcomingMaintenanceHome = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "upcomingHome",
  surface: "home",
  label: "Upcoming maintenance",
  description: "The maintenance windows on the systems you can read.",
  appliesTo: {},
  dataSource: {
    procedure: "maintenance.getBulkMaintenancesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "title", label: "Window" },
        { key: "system", label: "System" },
        { key: "at", label: "Starts", format: "relative-time" },
      ],
      rows: { path: "windows" },
      maxRows: 5,
    },
    empty: { title: "No upcoming maintenance", text: "Nothing is planned on your systems." },
  },
  dtoSchema: windowsSchema,
  async resolve({ context }) {
    return resolveWindows(context.userClient, context.systemIds);
  },
});

/** `getBulkMaintenancesForSystems` takes at most this many `systemIds` per call. */
export const MAINTENANCE_SYSTEM_ID_CHUNK = 1000;
/** The most windows the overview lists, and the most system names per window. */
export const MAINTENANCE_OVERVIEW_CAP = 50;
const MAINTENANCE_SYSTEMS_SHOWN = 5;

const overviewSchema = z.object({
  active: z.number().int().min(0),
  upcoming: z.number().int().min(0),
  windows: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        status: z.enum(["In progress", "Scheduled"]),
        systems: z.array(z.string().min(1).max(200)).max(MAINTENANCE_SYSTEMS_SHOWN),
        startAt: z.string().min(1).max(64),
        endAt: z.string().min(1).max(64).optional(),
        href: z.string().min(1).max(512),
      }),
    )
    .max(MAINTENANCE_OVERVIEW_CAP),
});

/**
 * The in-progress and scheduled windows touching `systemIds`: in progress
 * first, then the soonest start. One bulk read per chunk of 1000 ids plus one
 * catalog read for names; a window on several systems is listed once and only
 * names systems in `systemIds` (its other systems may be unreadable).
 */
export async function resolveMaintenanceOverview({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<z.infer<typeof overviewSchema>> {
  if (systemIds.length === 0) return { active: 0, upcoming: 0, windows: [] };
  const allowed = new Set(systemIds);
  const client = rpcClient.forPlugin(MaintenanceApi);
  const byId = new Map<
    string,
    Awaited<ReturnType<typeof client.getBulkMaintenancesForSystems>>["maintenances"][string][number] & {
      state: "scheduled" | "in_progress";
    }
  >();
  for (const chunk of chunkIds({ ids: systemIds, size: MAINTENANCE_SYSTEM_ID_CHUNK })) {
    const { maintenances } = await client.getBulkMaintenancesForSystems({ systemIds: chunk });
    for (const list of Object.values(maintenances)) {
      for (const maintenance of list) {
        const state = listedState(maintenance);
        if (state !== undefined) {
          byId.set(maintenance.id, { ...maintenance, state });
        }
      }
    }
  }
  if (byId.size === 0) return { active: 0, upcoming: 0, windows: [] };
  const names = await systemNames({ rpcClient, systemIds });
  const sorted = [...byId.values()].toSorted(
    (a, b) =>
      Number(b.state === "in_progress") - Number(a.state === "in_progress") ||
      new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
  );
  const active = sorted.filter((window) => window.state === "in_progress").length;
  return {
    active,
    upcoming: sorted.length - active,
    windows: sorted.slice(0, MAINTENANCE_OVERVIEW_CAP).map((window) => ({
      title: window.title,
      status: window.state === "in_progress" ? ("In progress" as const) : ("Scheduled" as const),
      systems: window.systemIds
        .filter((id) => allowed.has(id))
        .map((id) => names.get(id))
        .filter((name): name is string => name !== undefined)
        .slice(0, MAINTENANCE_SYSTEMS_SHOWN),
      startAt: new Date(window.startAt).toISOString(),
      endAt: new Date(window.endAt).toISOString(),
      href: resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId: window.id }),
    })),
  };
}

const maintenanceOverview = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "overview",
  surface: "home",
  scope: "instance",
  label: "Maintenance",
  description: "The maintenance windows in progress or planned on the systems you can read.",
  appliesTo: {},
  dataSource: {
    procedure: "maintenance.getBulkMaintenancesForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "title", label: "Window" },
        { key: "status", label: "Status" },
        { key: "startAt", label: "Starts", format: "relative-time" },
      ],
      rows: { path: "windows" },
      maxRows: 10,
    },
    empty: { title: "No maintenance", text: "Nothing is planned on the systems you can read." },
  },
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveMaintenanceOverview({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
    });
  },
  isTruncated: (data) => data.active + data.upcoming > data.windows.length,
});

/** Register the maintenance-owned embed widgets. */
export function registerMaintenanceEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [maintenanceSection, upcomingMaintenanceHome, maintenanceOverview]) {
    ext.register(widget);
  }
}
