import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import type {
  SystemHubContributor,
  SystemSituationPart,
} from "@checkstack/catalog-backend-api";
import {
  SYSTEM_SITUATION_CHANGED,
  type SystemActivityItem,
} from "@checkstack/catalog-common";
import {
  MAINTENANCE_UPDATED,
  maintenanceAccess,
  maintenanceRoutes,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import type { Signal, SignalService } from "@checkstack/signal-common";
import * as schema from "./schema";
import {
  keepReadableMaintenances,
  readableMaintenanceIds,
} from "./system-read-filter";

export const MAINTENANCE_HUB_SOURCE_ID = "maintenance";

function maintenanceHref(maintenanceId: string): string {
  return resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId });
}

/**
 * Pure: the maintenance slice of a system's situation. Scheduled and running
 * windows become `response.maintenances` (soonest first is the hub's merge
 * job); a RUNNING window also reports the `maintenance` status since it began.
 */
export function buildMaintenanceSituation({
  maintenances,
}: {
  maintenances: MaintenanceWithSystems[];
}): SystemSituationPart {
  const items = maintenances.map((maintenance) => ({
    id: maintenance.id,
    title: maintenance.title,
    status: maintenance.status,
    startsAt: maintenance.startAt,
    endsAt: maintenance.endAt,
    href: maintenanceHref(maintenance.id),
  }));
  const runningSince = maintenances
    .filter((maintenance) => maintenance.status === "in_progress")
    .map((maintenance) => maintenance.startAt)
    .toSorted((a, b) => a.getTime() - b.getTime())[0];
  if (!runningSince) return { maintenances: items };
  return {
    maintenances: items,
    status: {
      status: "maintenance",
      since: runningSince,
      sinceEnvironmentId: null,
      environments: [],
    },
  };
}

const STATUS_CHANGE_VERB: Record<string, string> = {
  scheduled: "scheduled",
  in_progress: "started",
  completed: "completed",
  cancelled: "cancelled",
};

/** Pure: maintenance rows to hub activity entries (newest first, capped). */
export function buildMaintenanceActivity({
  created,
  statusChanges,
  limit,
}: {
  created: Array<{ id: string; title: string; createdAt: Date }>;
  statusChanges: Array<{
    updateId: string;
    maintenanceId: string;
    title: string;
    statusChange: string;
    createdAt: Date;
  }>;
  limit: number;
}): SystemActivityItem[] {
  const createdItems: SystemActivityItem[] = created.map((row) => ({
    id: `${MAINTENANCE_HUB_SOURCE_ID}:created:${row.id}`,
    sourceId: MAINTENANCE_HUB_SOURCE_ID,
    kind: "maintenance",
    at: row.createdAt,
    title: `Maintenance scheduled: ${row.title}`,
    status: null,
    actor: null,
    href: maintenanceHref(row.id),
  }));
  const changeItems: SystemActivityItem[] = statusChanges.map((row) => ({
    id: `${MAINTENANCE_HUB_SOURCE_ID}:update:${row.updateId}`,
    sourceId: MAINTENANCE_HUB_SOURCE_ID,
    kind: "maintenance",
    at: row.createdAt,
    title: `Maintenance ${STATUS_CHANGE_VERB[row.statusChange] ?? row.statusChange}: ${row.title}`,
    status: row.statusChange === "in_progress" ? "maintenance" : null,
    actor: null,
    href: maintenanceHref(row.maintenanceId),
  }));
  return [...createdItems, ...changeItems]
    .toSorted((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}

/**
 * The maintenance plugin's system hub contributor. Access follows the system's
 * own readability, like `maintenance.getMaintenancesForSystem` (parent on
 * `catalog.system`). Reads are indexed per-system queries on the shared
 * maintenance tables (`maintenance_systems_system_idx`,
 * `maintenance_updates` (maintenance_id, created_at)).
 */
export function createMaintenanceHubContributor({
  db,
  getMaintenancesForSystem,
}: {
  db: SafeDatabase<typeof schema>;
  getMaintenancesForSystem: (
    systemId: string,
  ) => Promise<MaintenanceWithSystems[]>;
}): SystemHubContributor {
  return {
    id: MAINTENANCE_HUB_SOURCE_ID,
    label: "maintenance windows",
    feedsReach: false,
    access: { kind: "system", rule: maintenanceAccess.maintenance.read },
    readSituation: async ({ systemId, user, auth }) => ({
      accessible: true,
      value: buildMaintenanceSituation({
        // Private maintenances stay hidden from callers who cannot read them.
        maintenances: await keepReadableMaintenances({
          user,
          auth,
          maintenances: await getMaintenancesForSystem(systemId),
        }),
      }),
    }),
    readActivity: async ({ systemId, before, limit, user, auth }) => {
      const [createdRows, statusChangeRows] = await Promise.all([
        db
          .select({
            id: schema.maintenances.id,
            title: schema.maintenances.title,
            createdAt: schema.maintenances.createdAt,
          })
          .from(schema.maintenances)
          .innerJoin(
            schema.maintenanceSystems,
            eq(schema.maintenanceSystems.maintenanceId, schema.maintenances.id),
          )
          .where(
            and(
              eq(schema.maintenanceSystems.systemId, systemId),
              lt(schema.maintenances.createdAt, before),
            ),
          )
          .orderBy(desc(schema.maintenances.createdAt))
          .limit(limit),
        db
          .select({
            updateId: schema.maintenanceUpdates.id,
            maintenanceId: schema.maintenances.id,
            title: schema.maintenances.title,
            statusChange: schema.maintenanceUpdates.statusChange,
            createdAt: schema.maintenanceUpdates.createdAt,
          })
          .from(schema.maintenanceUpdates)
          .innerJoin(
            schema.maintenances,
            eq(schema.maintenances.id, schema.maintenanceUpdates.maintenanceId),
          )
          .innerJoin(
            schema.maintenanceSystems,
            eq(schema.maintenanceSystems.maintenanceId, schema.maintenances.id),
          )
          .where(
            and(
              eq(schema.maintenanceSystems.systemId, systemId),
              isNotNull(schema.maintenanceUpdates.statusChange),
              lt(schema.maintenanceUpdates.createdAt, before),
            ),
          )
          .orderBy(desc(schema.maintenanceUpdates.createdAt))
          .limit(limit),
      ]);
      // Titles of private maintenances stay hidden too (one batched check).
      const readable = await readableMaintenanceIds({
        user,
        auth,
        ids: [
          ...createdRows.map((row) => row.id),
          ...statusChangeRows.map((row) => row.maintenanceId),
        ],
      });
      const created = createdRows.filter((row) => readable.has(row.id));
      const statusChanges = statusChangeRows.filter((row) =>
        readable.has(row.maintenanceId),
      );
      return {
        accessible: true,
        value: buildMaintenanceActivity({
          created,
          statusChanges: statusChanges.flatMap((row) =>
            row.statusChange
              ? [{ ...row, statusChange: row.statusChange }]
              : [],
          ),
          limit,
        }),
      };
    },
  };
}

/**
 * Wrap the signal service so every `maintenance.updated` broadcast also
 * announces `catalog.system.situation_changed` for each affected system. The
 * maintenance plugin has no lifecycle hook to hand the hub, and every write
 * path (UI, AI tools, the start/complete scheduler via RPC) already funnels
 * through this one broadcast.
 */
export function relaySystemSituationChanges(
  signalService: SignalService,
): SignalService {
  const broadcast = async <T>({
    signal,
    payload,
  }: {
    signal: Signal<T>;
    payload: T;
  }): Promise<void> => {
    await signalService.broadcast({ signal, payload });
    if (signal.id !== MAINTENANCE_UPDATED.id) return;
    const parsed = MAINTENANCE_UPDATED.payloadSchema.safeParse(payload);
    if (!parsed.success) return;
    await Promise.all(
      [...new Set(parsed.data.systemIds)].map((systemId) =>
        signalService.broadcast({
          signal: SYSTEM_SITUATION_CHANGED,
          payload: {
            systemId,
            sourceId: MAINTENANCE_HUB_SOURCE_ID,
          },
        }),
      ),
    );
  };
  return new Proxy(signalService, {
    get(target, property, receiver) {
      if (property === "broadcast") return broadcast;
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
