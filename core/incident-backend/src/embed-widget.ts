import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import { IncidentApi, incidentRoutes, pluginMetadata } from "@checkstack/incident-common";
import {
  chunkIds,
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend-api";

/**
 * The incident-owned embed widget: open incidents on the systems an entity
 * links to, as a table. Reads only the incident's public summary fields, and
 * every cell is a HUMAN label: the lifecycle word ("Investigating") and the
 * severity word ("Major"), never the raw enum, with the one time it shows
 * formatted by the host (`relative-time`).
 */

/** The human word for an incident's lifecycle status. */
const STATUS_WORD: Readonly<Record<string, string>> = {
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

/** The human word for an incident's severity. */
const SEVERITY_WORD: Readonly<Record<string, string>> = {
  minor: "Minor",
  major: "Major",
  critical: "Critical",
};

const incidentsSchema = z.object({
  incidents: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        severity: z.string().min(1).max(32),
        status: z.string().min(1).max(32),
        at: z.string().min(1).max(64),
      }),
    )
    .max(50),
});

const incidentsWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "open",
  surface: "entity-section",
  title: "Incidents",
  description: "The open incidents on the systems this entity links to.",
  appliesTo: { entityKinds: ["component", "system"] },
  dataSource: {
    procedure: "incident.getBulkIncidentsForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "title", label: "Incident" },
        { key: "status", label: "Status" },
        { key: "at", label: "Opened", format: "relative-time" },
      ],
      rows: { path: "incidents" },
      maxRows: 5,
    },
    empty: { title: "No open incidents", text: "Nothing is open on the linked systems." },
  },
  dtoSchema: incidentsSchema,
  async resolve({ context }) {
    if (context.systemIds.length === 0) return { incidents: [] };
    const { incidents } = await context.userClient
      .forPlugin(IncidentApi)
      .getBulkIncidentsForSystems({ systemIds: [...context.systemIds] });
    const open = Object.values(incidents)
      .flat()
      .filter((incident) => incident.status !== "resolved")
      .map((incident) => ({
        title: incident.title,
        severity: SEVERITY_WORD[incident.severity] ?? "Unknown",
        status: STATUS_WORD[incident.status] ?? "Open",
        at: new Date(incident.createdAt).toISOString(),
      }));
    return { incidents: open.slice(0, 20) };
  },
});

/** `getBulkIncidentsForSystems` takes at most this many `systemIds` per call. */
export const INCIDENT_SYSTEM_ID_CHUNK = 1000;
/** The most incidents the overview lists, and the most system names per incident. */
export const INCIDENTS_OVERVIEW_CAP = 50;
const INCIDENT_SYSTEMS_SHOWN = 5;

const SEVERITY_RANK: Readonly<Record<string, number>> = { critical: 3, major: 2, minor: 1 };

const overviewSchema = z.object({
  active: z.number().int().min(0),
  incidents: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        severity: z.string().min(1).max(32),
        status: z.string().min(1).max(32),
        systems: z.array(z.string().min(1).max(200)).max(INCIDENT_SYSTEMS_SHOWN),
        at: z.string().min(1).max(64),
        href: z.string().min(1).max(512),
      }),
    )
    .max(INCIDENTS_OVERVIEW_CAP),
});

/**
 * The unresolved incidents touching `systemIds`, worst severity first then
 * newest. One bulk read per chunk of 1000 ids plus one catalog read for names;
 * an incident on several systems is listed once, and ONLY the names of systems
 * in `systemIds` are shown (an incident's other systems may be unreadable).
 */
export async function resolveIncidentsOverview({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<z.infer<typeof overviewSchema>> {
  if (systemIds.length === 0) return { active: 0, incidents: [] };
  const allowed = new Set(systemIds);
  const client = rpcClient.forPlugin(IncidentApi);
  const byId = new Map<
    string,
    Awaited<ReturnType<typeof client.getBulkIncidentsForSystems>>["incidents"][string][number]
  >();
  for (const chunk of chunkIds({ ids: systemIds, size: INCIDENT_SYSTEM_ID_CHUNK })) {
    const { incidents } = await client.getBulkIncidentsForSystems({ systemIds: chunk });
    for (const list of Object.values(incidents)) {
      for (const incident of list) {
        if (incident.status !== "resolved") byId.set(incident.id, incident);
      }
    }
  }
  if (byId.size === 0) return { active: 0, incidents: [] };
  const { systems } = await rpcClient.forPlugin(CatalogApi).listSystems();
  const names = new Map(
    systems.filter((system) => allowed.has(system.id)).map((system) => [system.id, system.name]),
  );
  const sorted = [...byId.values()].toSorted(
    (a, b) =>
      (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0) ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  return {
    active: sorted.length,
    incidents: sorted.slice(0, INCIDENTS_OVERVIEW_CAP).map((incident) => ({
      title: incident.title,
      severity: SEVERITY_WORD[incident.severity] ?? "Unknown",
      status: STATUS_WORD[incident.status] ?? "Open",
      systems: incident.systemIds
        .filter((id) => allowed.has(id))
        .map((id) => names.get(id))
        .filter((name): name is string => name !== undefined)
        .slice(0, INCIDENT_SYSTEMS_SHOWN),
      at: new Date(incident.createdAt).toISOString(),
      href: resolveRoute(incidentRoutes.routes.detail, { incidentId: incident.id }),
    })),
  };
}

const incidentsOverviewWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "activeOverview",
  surface: "home",
  scope: "instance",
  title: "Active incidents",
  description: "The unresolved incidents on the systems you can read.",
  appliesTo: {},
  dataSource: {
    procedure: "incident.getBulkIncidentsForSystems",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: {
    version: 1,
    root: {
      type: "table",
      columns: [
        { key: "title", label: "Incident" },
        { key: "severity", label: "Severity" },
        { key: "status", label: "Status" },
        { key: "at", label: "Opened", format: "relative-time" },
      ],
      rows: { path: "incidents" },
      maxRows: 10,
    },
    empty: { title: "No active incidents", text: "Nothing is open on the systems you can read." },
  },
  dtoSchema: overviewSchema,
  async resolve({ context }) {
    return resolveIncidentsOverview({
      rpcClient: context.userClient,
      systemIds: context.systemIds,
    });
  },
  isTruncated: (data) => data.active > data.incidents.length,
});

/** Register the incident-owned embed widget. */
export function registerIncidentEmbedWidgets(ext: WidgetExtensionPoint): void {
  ext.register(incidentsWidget);
  ext.register(incidentsOverviewWidget);
}
