import { and, desc, eq, inArray, isNotNull, lt, max } from "drizzle-orm";
import {
  filterReadableObjectIds,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { resolveRoute, type StatusKind } from "@checkstack/common";
import {
  defineSystemHubChangeHook,
  type SystemHubContributor,
  type SystemSituationPart,
} from "@checkstack/catalog-backend-api";
import type {
  SystemActivityItem,
  SystemSituationIncident,
} from "@checkstack/catalog-common";
import {
  formatIncidentReference,
  incidentAccess,
  incidentHooks,
  incidentResourceTypes,
  incidentRoutes,
  INCIDENT_STATUS_LABELS,
  systemIdsOfIncidentEvent,
  type IncidentHealthOverride,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import * as schema from "./schema";
import { keepReadableIncidents } from "./system-read-filter";

export const INCIDENT_HUB_SOURCE_ID = "incident";

const OVERRIDE_TO_STATUS: Record<IncidentHealthOverride, StatusKind> = {
  degraded: "degraded",
  unhealthy: "down",
};

/** The reader-facing word of a stored incident status. */
function incidentStatusWord(status: string): string {
  return (
    (INCIDENT_STATUS_LABELS as Readonly<Record<string, string>>)[status] ??
    status
  );
}

function incidentHref(incidentId: string): string {
  return resolveRoute(incidentRoutes.routes.detail, { incidentId });
}

/**
 * Pure: the incident slice of a system's situation. Open incidents become
 * `response.incidents`; an active incident with a health override also
 * contributes the forced status (the same rule system health applies).
 */
export function buildIncidentSituation({
  incidents,
  lastUpdateAt,
}: {
  incidents: IncidentWithSystems[];
  lastUpdateAt: Map<string, Date>;
}): SystemSituationPart {
  const items: SystemSituationIncident[] = incidents.map((incident) => ({
    id: incident.id,
    reference: incident.reference,
    title: incident.title,
    status: incident.status,
    statusLabel: INCIDENT_STATUS_LABELS[incident.status],
    severity: incident.severity,
    forcesStatus: incident.healthOverride !== null,
    lastUpdateAt: lastUpdateAt.get(incident.id) ?? incident.updatedAt,
    href: incidentHref(incident.id),
  }));

  const forcing = incidents
    .filter((incident) => incident.healthOverride !== null)
    .map((incident) => ({
      status: OVERRIDE_TO_STATUS[incident.healthOverride ?? "degraded"],
      since: incident.createdAt,
    }));
  if (forcing.length === 0) return { incidents: items };

  const worst = forcing.some((f) => f.status === "down") ? "down" : "degraded";
  const since = forcing
    .filter((f) => f.status === worst)
    .map((f) => f.since)
    .toSorted((a, b) => a.getTime() - b.getTime())[0];
  return {
    incidents: items,
    status: {
      status: worst,
      since: since ?? null,
      sinceEnvironmentId: null,
      environments: [],
    },
  };
}

interface ActivityRows {
  opened: Array<{ id: string; number: number; title: string; createdAt: Date }>;
  statusChanges: Array<{
    updateId: string;
    incidentId: string;
    number: number;
    title: string;
    statusChange: string;
    createdAt: Date;
  }>;
}

/** Pure: incident rows to hub activity entries (newest first, capped). */
export function buildIncidentActivity({
  rows,
  limit,
}: {
  rows: ActivityRows;
  limit: number;
}): SystemActivityItem[] {
  const opened: SystemActivityItem[] = rows.opened.map((row) => ({
    id: `${INCIDENT_HUB_SOURCE_ID}:opened:${row.id}`,
    sourceId: INCIDENT_HUB_SOURCE_ID,
    kind: "incident",
    at: row.createdAt,
    title: `Incident ${formatIncidentReference({ number: row.number })} opened: ${row.title}`,
    status: null,
    actor: null,
    href: incidentHref(row.id),
  }));
  const changes: SystemActivityItem[] = rows.statusChanges.map((row) => ({
    id: `${INCIDENT_HUB_SOURCE_ID}:update:${row.updateId}`,
    sourceId: INCIDENT_HUB_SOURCE_ID,
    kind: "incident",
    at: row.createdAt,
    title:
      row.statusChange === "resolved"
        ? `Incident ${formatIncidentReference({ number: row.number })} resolved: ${row.title}`
        : `Incident status changed to ${incidentStatusWord(row.statusChange)}: ${row.title}`,
    status: row.statusChange === "resolved" ? "up" : null,
    actor: null,
    href: incidentHref(row.incidentId),
  }));
  return [...opened, ...changes]
    .toSorted((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}

/**
 * The incident plugin's system hub contributor. Access follows the system's
 * own readability, like `incident.getIncidentsForSystem` (parent on
 * `catalog.system`). Every read is an indexed per-system query on the shared
 * incident tables (`incident_systems_system_idx`,
 * `incident_updates_incident_created_idx`).
 */
export function createIncidentHubContributor({
  db,
  getIncidentsForSystem,
}: {
  db: SafeDatabase<typeof schema>;
  getIncidentsForSystem: (systemId: string) => Promise<IncidentWithSystems[]>;
}): SystemHubContributor {
  return {
    id: INCIDENT_HUB_SOURCE_ID,
    label: "incidents",
    feedsReach: false,
    access: { kind: "system", rule: incidentAccess.incident.read },
    readSituation: async ({ systemId, user, auth }) => {
      // Private incidents stay hidden from callers who cannot read them.
      const open = await keepReadableIncidents({
        user,
        auth,
        incidents: await getIncidentsForSystem(systemId),
      });
      const lastUpdateAt = new Map<string, Date>();
      if (open.length > 0) {
        const rows = await db
          .select({
            incidentId: schema.incidentUpdates.incidentId,
            at: max(schema.incidentUpdates.createdAt),
          })
          .from(schema.incidentUpdates)
          .where(
            inArray(
              schema.incidentUpdates.incidentId,
              open.map((incident) => incident.id),
            ),
          )
          .groupBy(schema.incidentUpdates.incidentId);
        for (const row of rows) {
          if (row.at) lastUpdateAt.set(row.incidentId, row.at);
        }
      }
      return {
        accessible: true,
        value: buildIncidentSituation({ incidents: open, lastUpdateAt }),
      };
    },
    readActivity: async ({ systemId, before, limit, user, auth }) => {
      const [openedRows, statusChangeRows] = await Promise.all([
        db
          .select({
            id: schema.incidents.id,
            number: schema.incidents.number,
            title: schema.incidents.title,
            createdAt: schema.incidents.createdAt,
          })
          .from(schema.incidents)
          .innerJoin(
            schema.incidentSystems,
            eq(schema.incidentSystems.incidentId, schema.incidents.id),
          )
          .where(
            and(
              eq(schema.incidentSystems.systemId, systemId),
              lt(schema.incidents.createdAt, before),
            ),
          )
          .orderBy(desc(schema.incidents.createdAt))
          .limit(limit),
        db
          .select({
            updateId: schema.incidentUpdates.id,
            incidentId: schema.incidents.id,
            number: schema.incidents.number,
            title: schema.incidents.title,
            statusChange: schema.incidentUpdates.statusChange,
            createdAt: schema.incidentUpdates.createdAt,
          })
          .from(schema.incidentUpdates)
          .innerJoin(
            schema.incidents,
            eq(schema.incidents.id, schema.incidentUpdates.incidentId),
          )
          .innerJoin(
            schema.incidentSystems,
            eq(schema.incidentSystems.incidentId, schema.incidents.id),
          )
          .where(
            and(
              eq(schema.incidentSystems.systemId, systemId),
              isNotNull(schema.incidentUpdates.statusChange),
              lt(schema.incidentUpdates.createdAt, before),
            ),
          )
          .orderBy(desc(schema.incidentUpdates.createdAt))
          .limit(limit),
      ]);
      // Titles of private incidents stay hidden too: one batched check over
      // every incident the page names.
      const readable = await filterReadableObjectIds({
        user,
        auth,
        objectType: incidentResourceTypes.incident,
        rule: incidentAccess.incident.read,
        ids: [
          ...openedRows.map((row) => row.id),
          ...statusChangeRows.map((row) => row.incidentId),
        ],
      });
      const opened = openedRows.filter((row) => readable.has(row.id));
      const statusChanges = statusChangeRows.filter((row) =>
        readable.has(row.incidentId),
      );
      return {
        accessible: true,
        value: buildIncidentActivity({
          rows: {
            opened,
            statusChanges: statusChanges.flatMap((row) =>
              row.statusChange ? [{ ...row, statusChange: row.statusChange }] : [],
            ),
          },
          limit,
        }),
      };
    },
    changeHooks: Object.values(incidentHooks).map((hook) =>
      defineSystemHubChangeHook({
        hook,
        systemIds: systemIdsOfIncidentEvent,
      }),
    ),
  };
}
