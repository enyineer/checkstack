import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import type { TableFrame } from "@checkstack/dashboards-common";
import { TriageApi, type TriageGroup } from "@checkstack/triage-common";
import type { DashboardWidgetSnapshotReader } from "./snapshots";

/**
 * Wall-screen forms of the core home widgets (the `DashboardSlot` sections
 * rendered by `dashboard-frontend`, which has no backend of its own).
 *
 * - `dashboard.system-health` has a reader: the fleet overview as a status
 *   list of the systems that need attention.
 * - `dashboard.welcome` and `dashboard.recent-activity` have NO wall form, for
 *   the reasons in {@link CORE_WIDGET_WALL_NOTES}.
 */

export const SYSTEM_HEALTH_WIDGET_ID = "dashboard.system-health";

/** Triage's `systemIds` filter takes at most this many ids per call. */
const TRIAGE_SYSTEM_ID_CHUNK = 500;

/** Why a core widget has no wall form (shown on its tile). */
export const CORE_WIDGET_WALL_NOTES: Readonly<Record<string, string>> = {
  "dashboard.welcome":
    "Not available on wall screens: the welcome tip, queue alert and getting-started checklist are personal to a signed-in user.",
  "dashboard.recent-activity":
    "Not available on wall screens: the activity feed is a live stream of check runs received in an open browser tab and keeps no history a snapshot could read.",
};

const STATUS_COLUMNS: TableFrame["columns"] = [
  { key: "system", label: "System", type: "string" },
  { key: "status", label: "Status", type: "status" },
  { key: "issues", label: "Issues", type: "number", unit: "count" },
];

/** PURE: the status list of the systems that need attention (or an all-clear row). */
export function buildSystemHealthFrame({
  groups,
  systemCount,
}: {
  groups: readonly TriageGroup[];
  systemCount: number;
}): { title: string; frame: TableFrame } {
  if (groups.length === 0) {
    return {
      title: "System health",
      frame: {
        kind: "table",
        columns: STATUS_COLUMNS,
        rows: [
          {
            system: `All ${systemCount} systems`,
            status: "up",
            issues: 0,
          },
        ],
      },
    };
  }
  return {
    title: `System health: ${groups.length} of ${systemCount} need attention`,
    frame: {
      kind: "table",
      columns: STATUS_COLUMNS,
      rows: groups.map((group) => ({
        system: group.systemName,
        // A system with only neutral issues carries no status: show it as
        // "no data" rather than a false "up".
        status: group.status ?? "nodata",
        // Counts only: an issue's title can name a source the creator may not
        // read (the triage read here is trusted), so no issue text is served.
        issues: group.issues.length,
      })),
    },
  };
}

async function readIssueGroups({
  rpcClient,
  systemIds,
}: {
  rpcClient: RpcClient;
  systemIds: readonly string[];
}): Promise<TriageGroup[]> {
  const client = rpcClient.forPlugin(TriageApi);
  const chunks: string[][] = [];
  for (let i = 0; i < systemIds.length; i += TRIAGE_SYSTEM_ID_CHUNK) {
    chunks.push(systemIds.slice(i, i + TRIAGE_SYSTEM_ID_CHUNK));
  }
  const answers = await Promise.all(
    chunks.map((chunk) =>
      client.getIssues({
        systemIds: chunk,
        includeAcknowledged: true,
        includeSnoozed: true,
      }),
    ),
  );
  return answers.flatMap((answer) => answer.groups);
}

/** `dashboard.system-health`: the systems the creator can read that need attention. */
export const systemHealthWidgetReader: DashboardWidgetSnapshotReader = {
  widgetId: SYSTEM_HEALTH_WIDGET_ID,
  async read({ readableSystemIds, rpcClient }) {
    const catalog = rpcClient.forPlugin(CatalogApi);
    const { systems } = await catalog.getEntities({});
    const readable = await readableSystemIds(systems.map((s) => s.id));
    const readableSet = new Set(readable);
    const answered =
      readable.length === 0
        ? []
        : await readIssueGroups({ rpcClient, systemIds: readable });
    // A trusted read may answer systems the creator cannot read: drop them.
    const groups = answered.filter((group) => readableSet.has(group.systemId));
    const { title, frame } = buildSystemHealthFrame({
      groups,
      systemCount: readable.length,
    });
    return {
      status: "ok",
      visualization: "dashboards.status",
      title,
      frames: [frame],
    };
  },
};
