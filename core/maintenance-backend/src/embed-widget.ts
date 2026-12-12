import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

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
  cancelled: "Cancelled",
};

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

async function resolveWindows(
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
    .flatMap(([systemId, list]) => list.map((maintenance) => ({ systemId, maintenance })))
    .filter(
      ({ maintenance }) =>
        maintenance.status === "in_progress" || maintenance.status === "scheduled",
    );
  return {
    windows: active.slice(0, 20).map(({ systemId, maintenance }) => ({
      title: maintenance.title,
      system: names.get(systemId) ?? "A system",
      status: STATUS_WORD[maintenance.status] ?? "Planned",
      at: new Date(maintenance.startAt).toISOString(),
    })),
  };
}

const maintenanceSection = defineEmbedWidget({
  id: "maintenance.forEntity",
  surface: "entity-section",
  title: "Maintenance",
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
    return resolveWindows(context.rpcClient, context.systemIds);
  },
});

const upcomingMaintenanceHome = defineEmbedWidget({
  id: "maintenance.upcomingHome",
  surface: "home",
  title: "Upcoming maintenance",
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
    return resolveWindows(context.rpcClient, context.systemIds);
  },
});

/** Register the maintenance-owned embed widgets. */
export function registerMaintenanceEmbedWidgets(ext: WidgetExtensionPoint): void {
  for (const widget of [maintenanceSection, upcomingMaintenanceHome]) {
    ext.register(widget);
  }
}
