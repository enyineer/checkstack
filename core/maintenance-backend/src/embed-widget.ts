import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

/**
 * The maintenance-owned embed widgets: the maintenance windows an entity's
 * systems are in or heading into (entity section), and the upcoming windows
 * across the viewer's systems (home). A list, distinct from the incident table.
 */

const windowsSchema = z.object({
  windows: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().min(1).max(200).optional(),
        tone: z.enum(["neutral", "info", "success", "warning", "danger"]),
      }),
    )
    .max(50),
});

async function resolveWindows(
  rpcClient: RpcClient,
  systemIds: readonly string[],
): Promise<z.infer<typeof windowsSchema>> {
  if (systemIds.length === 0) return { windows: [] };
  const { maintenances } = await rpcClient
    .forPlugin(MaintenanceApi)
    .getBulkMaintenancesForSystems({ systemIds: [...systemIds] });
  const active = Object.values(maintenances)
    .flat()
    .filter(
      (maintenance) =>
        maintenance.status === "in_progress" || maintenance.status === "scheduled",
    );
  return {
    windows: active.slice(0, 20).map((maintenance) => ({
      title: maintenance.title,
      subtitle: `${maintenance.status} · ${new Date(maintenance.startAt).toISOString()}`,
      tone: maintenance.status === "in_progress" ? "warning" : "info",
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
      type: "stack",
      children: [
        { type: "badge", text: "Maintenance", tone: "info" },
        { type: "list", items: { path: "windows" }, maxItems: 5 },
      ],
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
      type: "section",
      title: "Upcoming maintenance",
      children: [
        { type: "divider", label: "Windows" },
        { type: "list", items: { path: "windows" }, maxItems: 5 },
      ],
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
