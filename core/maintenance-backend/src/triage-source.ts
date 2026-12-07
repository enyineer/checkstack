import { resolveRoute } from "@checkstack/common";
import {
  deriveMaintenanceSignals,
  maintenanceAccess,
  maintenanceResourceTypes,
  maintenanceRoutes,
  MAINTENANCE_SIGNAL_SOURCE,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import {
  filterAccessibleIds,
  signalToDraft,
  type SystemAccessResolver,
  type TriageChangeNotifier,
  type TriageIssueSource,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend";

/** The slice of `MaintenanceService` the issue source needs. */
export interface ActiveMaintenanceReader {
  getActiveMaintenancesBySystem(): Promise<
    Record<string, MaintenanceWithSystems[]>
  >;
}

/** The slice of `MaintenanceService` the task source needs. */
export interface ScheduledMaintenanceReader {
  listMaintenances(filters: {
    status: "scheduled";
  }): Promise<MaintenanceWithSystems[]>;
}

/**
 * Pure deriver: one informational `maintenance` issue per in-progress window
 * and affected system, keyed by the maintenance id. Triage uses these issues
 * to mark the system's failing checks as expected (aggregation rule 4).
 *
 * The gate resource is the MAINTENANCE id: maintenance team grants
 * (`maintenance.maintenance`) are keyed on windows, not systems.
 */
export function deriveMaintenanceTriageDrafts({
  maintenancesBySystem,
}: {
  maintenancesBySystem: Record<string, MaintenanceWithSystems[]>;
}): TriageIssueDraft[] {
  const signals = deriveMaintenanceSignals({ maintenancesBySystem });
  const drafts: TriageIssueDraft[] = [];
  for (const [systemId, list] of Object.entries(signals)) {
    const active = (maintenancesBySystem[systemId] ?? []).filter(
      (m) => m.status === "in_progress",
    );
    // `deriveMaintenanceSignals` emits one signal per active window, in order.
    for (const [index, maintenance] of active.entries()) {
      const signal = list[index];
      if (!signal) continue;
      drafts.push(
        signalToDraft({
          systemId,
          dedupeKey: maintenance.id,
          kind: "maintenance",
          severity: "info",
          signal: { ...signal, label: maintenance.title, detail: signal.label },
          extra: { gateResourceId: maintenance.id },
        }),
      );
    }
  }
  return drafts;
}

/**
 * The maintenance triage source: every in-progress window, read globally from
 * the shared maintenance tables. Triage gates it on `maintenance.read` (global
 * rule or a team grant on the window).
 */
export function createMaintenanceTriageSource({
  service,
  notifier,
}: {
  service: ActiveMaintenanceReader;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return {
    sourceId: MAINTENANCE_SIGNAL_SOURCE,
    kind: "maintenance",
    accessRule: maintenanceAccess.maintenance.read,
    readAll: async () =>
      deriveMaintenanceTriageDrafts({
        maintenancesBySystem: await service.getActiveMaintenancesBySystem(),
      }),
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}

/** A scheduled window starting within this horizon is a "My tasks" item. */
export const MAINTENANCE_SOON_MS = 24 * 60 * 60 * 1000;

/**
 * Pure: scheduled windows starting within {@link MAINTENANCE_SOON_MS},
 * restricted to the given systems (`null` = any), soonest first.
 */
export function deriveMaintenanceSoonTasks({
  maintenances,
  systemIds,
  now,
}: {
  maintenances: MaintenanceWithSystems[];
  systemIds: string[] | null;
  now: Date;
}): Array<TriageTaskDraft & { maintenanceId: string }> {
  const inScope = systemIds ? new Set(systemIds) : null;
  const tasks: Array<TriageTaskDraft & { maintenanceId: string }> = [];
  for (const m of maintenances) {
    if (m.status !== "scheduled") continue;
    const startsIn = new Date(m.startAt).getTime() - now.getTime();
    if (startsIn < 0 || startsIn > MAINTENANCE_SOON_MS) continue;
    const systemId = inScope
      ? m.systemIds.find((id) => inScope.has(id))
      : m.systemIds[0];
    if (inScope && !systemId) continue;
    const task: TriageTaskDraft & { maintenanceId: string } = {
      maintenanceId: m.id,
      localId: m.id,
      kind: "maintenance_soon",
      title: `Maintenance starts soon: ${m.title}`,
      detail:
        m.systemIds.length === 1
          ? "Affects 1 system"
          : `Affects ${m.systemIds.length} systems`,
      dueAt: new Date(m.startAt).toISOString(),
      href: resolveRoute(maintenanceRoutes.routes.detail, {
        maintenanceId: m.id,
      }),
    };
    if (systemId) task.systemId = systemId;
    tasks.push(task);
  }
  return tasks.toSorted((a, b) => (a.dueAt ?? "").localeCompare(b.dueAt ?? ""));
}

/**
 * "My tasks" source: maintenance windows starting within 24 h, for principals
 * who may MANAGE them (`maintenance.manage` globally, or a team grant on the
 * window). Enforces its own access (triage passes the principal).
 */
export function createMaintenanceTaskSource({
  service,
  resolver,
  now = () => new Date(),
}: {
  service: ScheduledMaintenanceReader;
  resolver: SystemAccessResolver;
  now?: () => Date;
}): TriageTaskSource {
  return {
    sourceId: MAINTENANCE_SIGNAL_SOURCE,
    readForPrincipal: async ({ principal, systemIds }) => {
      const candidates = deriveMaintenanceSoonTasks({
        maintenances: await service.listMaintenances({ status: "scheduled" }),
        systemIds,
        now: now(),
      });
      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: maintenanceAccess.maintenance.manage,
        resourceType: maintenanceResourceTypes.maintenance,
        ids: candidates.map((t) => t.maintenanceId),
        resolver,
      });
      const allowed = new Set(ids);
      return {
        accessible,
        tasks: candidates
          .filter((t) => allowed.has(t.maintenanceId))
          .map(({ maintenanceId: _maintenanceId, ...task }) => task),
      };
    },
  };
}
