import { resolveRoute } from "@checkstack/common";
import {
  deriveIncidentSignals,
  incidentAccess,
  incidentResourceTypes,
  incidentRoutes,
  incidentSeverityLabel,
  type IncidentWithSystems,
  pluginMetadata,
} from "@checkstack/incident-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
  type TriageSeverity,
} from "@checkstack/triage-common";
import {
  filterAccessibleIds,
  signalToDraft,
  type SystemAccessResolver,
  type TriageChangeNotifier,
  type TriageIssueSource,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend-api";

/**
 * The triage issue kind this plugin reports.
 * An open incident absorbs the system's check failures (they are its alerts),
 * and is the group's primary action.
 */
export const INCIDENT_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "incident",
  label: "Incident",
  reason: "Open incident",
  primaryActionLabel: "View incident",
  // healthcheck's kind: ignored when health checks are not installed.
  absorbs: ["healthcheck.check"],
  canReportDown: true,
  countsForVisitors: true,
  spansSystems: true,
});

/** Qualified ids of this plugin's triage issue and task sources. */
export const INCIDENT_TRIAGE_SOURCE_ID = "incident.issues";
export const INCIDENT_TASK_SOURCE_ID = "incident.tasks";

/** The "My tasks" kind of an open incident waiting for an update. */
export const INCIDENT_NEEDS_UPDATE_TASK_KIND = {
  id: "incident.needs-update",
  label: "Incident needs an update",
  actionLabel: "Post an update",
} as const;

/** The slice of `IncidentService` the triage sources need. */
export interface OpenIncidentReader {
  listOpenIncidentsBySystem(): Promise<Record<string, IncidentWithSystems[]>>;
}

/**
 * Incident severity -> triage severity. A critical incident is the only
 * `critical` issue kind on Home; a major one is an error (it folds unhealthy
 * check issues of its systems, rule 2); a minor one is informational.
 */
const SEVERITY: Record<IncidentWithSystems["severity"], TriageSeverity> = {
  critical: "critical",
  major: "error",
  minor: "info",
};

/**
 * Pure deriver: one triage issue per (open incident, affected system), keyed
 * by the incident id. Reuses the dashboard's `deriveIncidentSignals` for the
 * label / status / link, so Home and the dashboard agree.
 *
 * The gate resource is the INCIDENT id: incident team grants
 * (`incident.incident`) are keyed on incidents, not systems.
 */
export function deriveIncidentTriageDrafts({
  incidentsBySystem,
}: {
  incidentsBySystem: Record<string, IncidentWithSystems[]>;
}): TriageIssueDraft[] {
  const signals = deriveIncidentSignals({
    incidentsBySystem,
    systemIds: Object.keys(incidentsBySystem),
  });
  const drafts: TriageIssueDraft[] = [];
  for (const [systemId, list] of Object.entries(signals)) {
    const open = (incidentsBySystem[systemId] ?? []).filter(
      (incident) => incident.status !== "resolved",
    );
    // `deriveIncidentSignals` emits one signal per open incident, in order.
    for (const [index, incident] of open.entries()) {
      const signal = list[index];
      if (!signal) continue;
      drafts.push(
        signalToDraft({
          systemId,
          dedupeKey: incident.id,
          kind: INCIDENT_TRIAGE_KIND.id,
          severity: SEVERITY[incident.severity],
          signal: { ...signal, label: incident.title, detail: signal.label },
          extra: {
            relatedIncidentId: incident.id,
            gateResourceId: incident.id,
            reference: incident.reference,
            severityLabel: incidentSeverityLabel({ severity: incident.severity }),
            updatedAt: new Date(incident.updatedAt).toISOString(),
          },
        }),
      );
    }
  }
  return drafts;
}

/**
 * The incident triage source: every OPEN incident for every system, read from
 * the authoritative incident tables (identical on every pod). Triage gates it
 * on `incident.read` (global rule or a team grant on the incident).
 */
export function createIncidentTriageSource({
  service,
  notifier,
}: {
  service: OpenIncidentReader;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return {
    id: INCIDENT_TRIAGE_SOURCE_ID,
    label: "Incidents",
    kinds: [INCIDENT_TRIAGE_KIND],
    accessRule: incidentAccess.incident.read,
    readAll: async () =>
      deriveIncidentTriageDrafts({
        incidentsBySystem: await service.listOpenIncidentsBySystem(),
      }),
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}

/** An open incident without an update for this long needs one (My tasks). */
export const INCIDENT_STALE_AFTER_MS = 60 * 60 * 1000;

/**
 * Pure: open incidents whose last change is older than the stale threshold,
 * restricted to the given systems (`null` = any). One task per incident, oldest
 * first; the task carries the first in-scope affected system.
 */
export function deriveStaleIncidentTasks({
  incidentsBySystem,
  systemIds,
  now,
}: {
  incidentsBySystem: Record<string, IncidentWithSystems[]>;
  systemIds: string[] | null;
  now: Date;
}): Array<TriageTaskDraft & { incidentId: string }> {
  const inScope = systemIds ? new Set(systemIds) : null;
  const byId = new Map<string, { incident: IncidentWithSystems; systemId: string }>();
  for (const [systemId, list] of Object.entries(incidentsBySystem)) {
    if (inScope && !inScope.has(systemId)) continue;
    for (const incident of list) {
      if (incident.status === "resolved") continue;
      const age = now.getTime() - new Date(incident.updatedAt).getTime();
      if (age < INCIDENT_STALE_AFTER_MS) continue;
      if (!byId.has(incident.id)) byId.set(incident.id, { incident, systemId });
    }
  }
  return [...byId.values()]
    .toSorted(
      (a, b) =>
        new Date(a.incident.updatedAt).getTime() -
        new Date(b.incident.updatedAt).getTime(),
    )
    .map(({ incident, systemId }) => {
      const minutes = Math.floor(
        (now.getTime() - new Date(incident.updatedAt).getTime()) / 60_000,
      );
      const hours = Math.floor(minutes / 60);
      return {
        incidentId: incident.id,
        localId: incident.id,
        kind: INCIDENT_NEEDS_UPDATE_TASK_KIND.id,
        title: `Post an update: ${incident.title}`,
        detail:
          hours >= 1 ? `No update for ${hours} h` : `No update for ${minutes} min`,
        href: resolveRoute(incidentRoutes.routes.detail, {
          incidentId: incident.id,
        }),
        systemId,
      };
    });
}

/**
 * "My tasks" source: open incidents waiting for an update, for principals who
 * may MANAGE them (`incident.manage` globally, or a team grant on the
 * incident). Enforces its own access (triage passes the principal).
 */
export function createIncidentTaskSource({
  service,
  resolver,
  now = () => new Date(),
}: {
  service: OpenIncidentReader;
  resolver: SystemAccessResolver;
  now?: () => Date;
}): TriageTaskSource {
  return {
    id: INCIDENT_TASK_SOURCE_ID,
    label: "Incidents",
    kinds: [INCIDENT_NEEDS_UPDATE_TASK_KIND],
    readForPrincipal: async ({ principal, systemIds }) => {
      const candidates = deriveStaleIncidentTasks({
        incidentsBySystem: await service.listOpenIncidentsBySystem(),
        systemIds,
        now: now(),
      });
      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: incidentAccess.incident.operate,
        resourceType: incidentResourceTypes.incident,
        ids: candidates.map((t) => t.incidentId),
        resolver,
      });
      const allowed = new Set(ids);
      return {
        accessible,
        tasks: candidates
          .filter((t) => allowed.has(t.incidentId))
          .map(({ incidentId: _incidentId, ...task }) => task),
      };
    },
  };
}
