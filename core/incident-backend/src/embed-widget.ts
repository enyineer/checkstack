import { z } from "zod";

import { IncidentApi } from "@checkstack/incident-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
} from "@checkstack/embed-backend";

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
  id: "incident.open",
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
    const { incidents } = await context.rpcClient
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

/** Register the incident-owned embed widget. */
export function registerIncidentEmbedWidgets(ext: WidgetExtensionPoint): void {
  ext.register(incidentsWidget);
}
