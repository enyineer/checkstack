import { collectAllPages } from "@checkstack/common";
import type { DashboardWidgetSnapshotReader } from "@checkstack/dashboards-backend";
import type { TableFrame } from "@checkstack/dashboards-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  MaintenanceApi,
  maintenanceAccess,
  maintenanceResourceTypes,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";

/**
 * Wall-screen form of the `maintenance.dashboard.upcoming` widget (see
 * `dashboardWidgetSnapshotExtensionPoint`): the soonest scheduled windows as a
 * table of title, start and the affected systems.
 *
 * Access: every maintenance id is gated with the creator's global
 * `maintenance.maintenance.read` rule or a team grant on that maintenance
 * BEFORE it is shown, and the affected systems are narrowed to the ones the
 * creator may read (a system the creator cannot see is not named, though the
 * window itself still appears).
 */
export const UPCOMING_MAINTENANCE_WIDGET_ID = "maintenance.dashboard.upcoming";

/** Rows the wall shows, like the signed-in section. */
export const WALL_MAX_UPCOMING_MAINTENANCES = 5;

const COLUMNS: TableFrame["columns"] = [
  { key: "title", label: "Maintenance", type: "string" },
  { key: "startAt", label: "Starts", type: "time" },
  { key: "endAt", label: "Ends", type: "time" },
  { key: "systems", label: "Systems", type: "string" },
];

/**
 * PURE: the soonest `scheduled` windows (in-progress ones are already per-system
 * issues), as a table frame. `systemNames` holds only systems the creator may
 * read; others are left out of the list.
 */
export function buildUpcomingMaintenanceFrame({
  maintenances,
  systemNames,
  limit = WALL_MAX_UPCOMING_MAINTENANCES,
}: {
  maintenances: readonly MaintenanceWithSystems[];
  systemNames: ReadonlyMap<string, string>;
  limit?: number;
}): TableFrame {
  const rows = maintenances
    .filter((m) => m.status === "scheduled")
    .toSorted(
      (a, b) =>
        new Date(a.startAt).getTime() - new Date(b.startAt).getTime() ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit)
    .map((m) => ({
      title: m.title,
      startAt: new Date(m.startAt).getTime(),
      endAt: new Date(m.endAt).getTime(),
      systems: m.systemIds
        .flatMap((id) => {
          const name = systemNames.get(id);
          return name ? [name] : [];
        })
        .join(", "),
    }));
  return { kind: "table", columns: COLUMNS, rows };
}

export const upcomingMaintenanceWidgetReader: DashboardWidgetSnapshotReader = {
  widgetId: UPCOMING_MAINTENANCE_WIDGET_ID,
  async read({ gate, readableSystemIds, rpcClient }) {
    const maintenanceClient = rpcClient.forPlugin(MaintenanceApi);
    const { items: maintenances } = await collectAllPages({
      fetchPage: ({ limit, offset }) =>
        maintenanceClient.listMaintenances({
          includeCompleted: false,
          limit,
          offset,
        }),
    });
    const allowed = new Set(
      await gate({
        accessRule: maintenanceAccess.maintenance.read,
        resourceType: maintenanceResourceTypes.maintenance,
        ids: maintenances.map((m) => m.id),
      }),
    );
    const visible = maintenances.filter((m) => allowed.has(m.id));
    const readable = new Set(
      await readableSystemIds([...new Set(visible.flatMap((m) => m.systemIds))]),
    );
    const { systems } =
      readable.size > 0
        ? await rpcClient.forPlugin(CatalogApi).getEntities({})
        : { systems: [] };
    const systemNames = new Map(
      systems.filter((s) => readable.has(s.id)).map((s) => [s.id, s.name]),
    );
    return {
      status: "ok",
      visualization: "dashboards.table",
      title: "Planned maintenances",
      frames: [buildUpcomingMaintenanceFrame({ maintenances: visible, systemNames })],
    };
  },
};
