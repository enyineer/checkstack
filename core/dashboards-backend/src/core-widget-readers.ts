import { CatalogApi } from "@checkstack/catalog-common";
import { countLabel } from "@checkstack/common";
import type { TableFrame } from "@checkstack/dashboards-common";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import type { TriageGroup } from "@checkstack/triage-common";
import type { DashboardWidgetSnapshotReader } from "@checkstack/dashboards-backend-api";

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
  { key: "issues", label: "Problems", type: "number", unit: "count" },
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
            system: `All ${countLabel({ count: systemCount, singular: "system" })}`,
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
        // Kind and count only: the issues are read as the creator (so a source
        // they cannot read never shapes this), and no title or detail text is
        // served to an anonymous screen.
        issues: group.issues.length,
      })),
    },
  };
}

/** Issue groups of `systemIds`, read AS the creator in chunks (triage caps the ids per call). */
async function readIssueGroups({
  readIssues,
  systemIds,
}: {
  readIssues: TriageCreatorIssueReader;
  systemIds: readonly string[];
}): Promise<TriageGroup[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < systemIds.length; i += TRIAGE_SYSTEM_ID_CHUNK) {
    chunks.push(systemIds.slice(i, i + TRIAGE_SYSTEM_ID_CHUNK));
  }
  const answers = await Promise.all(
    chunks.map((chunk) => readIssues({ systemIds: chunk })),
  );
  return answers.flat();
}

/** `dashboard.system-health`: the systems the creator can read that need attention. */
export const systemHealthWidgetReader: DashboardWidgetSnapshotReader = {
  async read({ readableSystemIds, readIssues, rpcClient }) {
    const catalog = rpcClient.forPlugin(CatalogApi);
    const { systems } = await catalog.getEntities({});
    const readable = await readableSystemIds(systems.map((s) => s.id));
    const readableSet = new Set(readable);
    const answered =
      readable.length === 0
        ? []
        : await readIssueGroups({ readIssues, systemIds: readable });
    // Defence in depth: keep only systems the creator may read.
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
