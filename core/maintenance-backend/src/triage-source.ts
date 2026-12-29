import { countLabel, resolveRoute } from "@checkstack/common";
import { credentialCoversRule } from "@checkstack/backend-api";
import { catalogAccess } from "@checkstack/catalog-common";
import {
  deriveMaintenanceSignals,
  maintenanceAccess,
  maintenanceResourceTypes,
  maintenanceRoutes,
  type MaintenanceWithSystems,
  pluginMetadata,
} from "@checkstack/maintenance-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
} from "@checkstack/triage-common";
import {
  filterAccessibleIds,
  isGuestPrincipal,
  signalToDraft,
  type SystemAccessResolver,
  type TriageChangeNotifier,
  type TriageIssueSource,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend-api";
import { readableMaintenanceIds } from "./system-read-filter";

/**
 * The triage issue kind this plugin reports.
 * While a maintenance is in progress, the system's check failures are
 * expected: triage demotes them instead of raising them.
 */
export const MAINTENANCE_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "maintenance",
  label: "Maintenance",
  reason: "Maintenance",
  // healthcheck's kind: ignored when health checks are not installed.
  demotes: ["healthcheck.check"],
  // Demoted failures read as "in maintenance", not as a neutral dip.
  demotedStatus: "maintenance",
  countsForVisitors: true,
});

/** Qualified ids of this plugin's triage issue and task sources. */
export const MAINTENANCE_TRIAGE_SOURCE_ID = "maintenance.issues";
export const MAINTENANCE_TASK_SOURCE_ID = "maintenance.tasks";

/** "My tasks" kinds: a window that needs action soon, and one that is coming. */
export const MAINTENANCE_SOON_TASK_KIND = {
  id: "maintenance.soon",
  label: "Maintenance soon",
  actionLabel: "View maintenance",
  rank: 1,
  dueNoun: "Maintenance",
} as const;
export const MAINTENANCE_UPCOMING_TASK_KIND = {
  id: "maintenance.upcoming",
  label: "Upcoming maintenance",
  actionLabel: "View maintenance",
  rank: 2,
  dueNoun: "Maintenance",
} as const;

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
          kind: MAINTENANCE_TRIAGE_KIND.id,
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
    id: MAINTENANCE_TRIAGE_SOURCE_ID,
    label: "Maintenance",
    kinds: [MAINTENANCE_TRIAGE_KIND],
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
      kind: MAINTENANCE_SOON_TASK_KIND.id,
      title: `${m.title}`,
      detail:
        m.systemIds.length === 1
          ? "Affects 1 system"
          : `Affects ${countLabel({ count: m.systemIds.length, singular: "system" })}`,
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

/** The "Upcoming maintenance" horizon of the Home strip. */
export const MAINTENANCE_UPCOMING_MS = 7 * 24 * 60 * 60 * 1000;

/** At most this many upcoming windows enter the strip. */
export const MAX_UPCOMING_TASKS = 3;

/**
 * Pure: the next scheduled windows within {@link MAINTENANCE_UPCOMING_MS} that
 * touch one of `readableSystemIds`, soonest first, as `maintenance_upcoming`
 * tasks. Windows listed in `excludeIds` (already shown as "needs action") are
 * skipped. `systemIds` is the Home scope/environment (`null` = any).
 */
export function deriveUpcomingMaintenanceTasks({
  maintenances,
  systemIds,
  readableSystemIds,
  excludeIds,
  now,
}: {
  maintenances: MaintenanceWithSystems[];
  systemIds: string[] | null;
  readableSystemIds: ReadonlySet<string>;
  excludeIds: ReadonlySet<string>;
  now: Date;
}): TriageTaskDraft[] {
  const inScope = systemIds ? new Set(systemIds) : null;
  const tasks: TriageTaskDraft[] = [];
  const sorted = maintenances
    .filter((m) => m.status === "scheduled" && !excludeIds.has(m.id))
    .toSorted(
      (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
    );
  for (const m of sorted) {
    const startsIn = new Date(m.startAt).getTime() - now.getTime();
    if (startsIn < 0 || startsIn > MAINTENANCE_UPCOMING_MS) continue;
    const affected = m.systemIds.filter(
      (id) => readableSystemIds.has(id) && (!inScope || inScope.has(id)),
    );
    if (affected.length === 0) continue;
    tasks.push({
      localId: `upcoming:${m.id}`,
      kind: MAINTENANCE_UPCOMING_TASK_KIND.id,
      title: m.title,
      detail:
        affected.length === 1
          ? "Affects 1 system"
          : `Affects ${countLabel({ count: affected.length, singular: "system" })}`,
      dueAt: new Date(m.startAt).toISOString(),
      systemId: affected[0],
      href: resolveRoute(maintenanceRoutes.routes.detail, {
        maintenanceId: m.id,
      }),
    });
    if (tasks.length >= MAX_UPCOMING_TASKS) break;
  }
  return tasks;
}

/**
 * "My tasks" source. Two kinds:
 * - `maintenance.soon` ("needs action"): windows starting within 24 h, for
 *   principals who may MANAGE them (`maintenance.manage` globally, or a team
 *   grant on the window);
 * - `maintenance.upcoming`: the next windows within 7 days on systems the
 *   principal can READ (global `catalog.system.read` or a team grant), so
 *   everyone sees what is coming, not only the managers.
 * Both leave out a window the principal may not read itself: a team can make
 * a window private on a system everybody sees.
 * Triage hands in the Home scope and environment as `systemIds` (maintenance
 * windows have no environment of their own: a window applies wherever one of
 * its systems exists). Enforces its own access (triage passes the principal).
 */
export function createMaintenanceTaskSource({
  service,
  resolver,
  auth,
  now = () => new Date(),
}: {
  service: ScheduledMaintenanceReader;
  resolver: SystemAccessResolver;
  auth: Parameters<typeof readableMaintenanceIds>[0]["auth"];
  now?: () => Date;
}): TriageTaskSource {
  return {
    id: MAINTENANCE_TASK_SOURCE_ID,
    label: "Maintenance",
    kinds: [MAINTENANCE_SOON_TASK_KIND, MAINTENANCE_UPCOMING_TASK_KIND],
    readForPrincipal: async ({ principal, systemIds }) => {
      const at = now();
      const all = await service.listMaintenances({ status: "scheduled" });
      const scheduled = all.filter((m) => {
        const startsIn = new Date(m.startAt).getTime() - at.getTime();
        return startsIn >= 0 && startsIn <= MAINTENANCE_UPCOMING_MS;
      });
      const readableIds = credentialCoversRule({
        user: principal,
        rule: maintenanceAccess.maintenance.read.qualifiedId,
      })
        ? await readableMaintenanceIds({
            // The guest is an anonymous visitor, not an account.
            user: isGuestPrincipal(principal) ? undefined : principal,
            auth,
            ids: scheduled.map((m) => m.id),
          })
        : new Set<string>();
      const maintenances = scheduled.filter((m) => readableIds.has(m.id));
      const candidates = deriveMaintenanceSoonTasks({
        maintenances,
        systemIds,
        now: at,
      });
      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: maintenanceAccess.maintenance.manage,
        resourceType: maintenanceResourceTypes.maintenance,
        ids: candidates.map((t) => t.maintenanceId),
        resolver,
      });
      const allowed = new Set(ids);
      const soon = candidates
        .filter((t) => allowed.has(t.maintenanceId))
        .map(({ maintenanceId: _maintenanceId, ...task }) => task);

      // Upcoming windows for readers of the affected systems.
      const readable = await filterAccessibleIds({
        principal,
        accessRule: catalogAccess.system.read,
        ids: [...new Set(maintenances.flatMap((m) => m.systemIds))],
        resolver,
      });
      const upcoming = deriveUpcomingMaintenanceTasks({
        maintenances,
        systemIds,
        readableSystemIds: new Set(readable.ids),
        excludeIds: new Set(soon.map((t) => t.localId)),
        now: at,
      });
      return {
        accessible: accessible || readable.accessible,
        tasks: [...soon, ...upcoming],
      };
    },
  };
}
