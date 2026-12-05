import {
  toDashboardStatus,
  type TableColumn,
  type TableFrame,
} from "@checkstack/dashboards-common";
import type { HealthStatusQuery } from "@checkstack/healthcheck-common";

/**
 * Pure mapping for the `healthcheck.status` dashboard data source:
 * `getSystemHealthStatus` -> one table frame (one row per check, optionally
 * led by a "System" rollup row). The status visualization colors rows by the
 * first `status` column and labels them by the first `string` column, so
 * `check` / `status` lead.
 */

export {
  HealthStatusQuerySchema,
  type HealthStatusQuery,
} from "@checkstack/healthcheck-common";

/** The subset of `getSystemHealthStatus`'s output the mapping reads. */
export interface HealthStatusInput {
  status: string;
  checkStatuses: Array<{
    configurationId: string;
    configurationName: string;
    status: string;
    lastRunAt?: Date | string;
    sliceCount: number;
    failingSliceCount: number;
  }>;
  override?: { source: string; reason: string } | null;
}

export const HEALTH_STATUS_COLUMNS: TableColumn[] = [
  { key: "check", label: "Check", type: "string" },
  { key: "status", label: "Status", type: "status" },
  { key: "lastRunAt", label: "Last run", type: "time" },
  { key: "failing", label: "Failing slices", type: "number", unit: "count" },
  { key: "slices", label: "Slices", type: "number", unit: "count" },
  { key: "detail", label: "Detail", type: "string" },
];

function toEpoch(value: Date | string | undefined): number | null {
  if (value === undefined) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function buildHealthStatusFrame({
  response,
  includeSystemRow,
}: {
  response: HealthStatusInput;
  includeSystemRow: boolean;
}): TableFrame {
  const checkRows = response.checkStatuses.map((check) => ({
    check: check.configurationName,
    status: toDashboardStatus(check.status),
    lastRunAt: toEpoch(check.lastRunAt),
    failing: check.failingSliceCount,
    slices: check.sliceCount,
    detail: null,
  }));

  if (!includeSystemRow) {
    return { kind: "table", columns: HEALTH_STATUS_COLUMNS, rows: checkRows };
  }

  const lastRuns = checkRows
    .map((r) => r.lastRunAt)
    .filter((t): t is number => t !== null);
  const systemRow = {
    check: "System",
    status: toDashboardStatus(response.status),
    lastRunAt: lastRuns.length > 0 ? Math.max(...lastRuns) : null,
    failing: checkRows.reduce((sum, r) => sum + r.failing, 0),
    slices: checkRows.reduce((sum, r) => sum + r.slices, 0),
    detail: response.override
      ? `Forced by ${response.override.source}: ${response.override.reason}`
      : null,
  };
  return {
    kind: "table",
    columns: HEALTH_STATUS_COLUMNS,
    rows: [systemRow, ...checkRows],
  };
}

export function describeStatusQuery({
  query,
}: {
  query: HealthStatusQuery;
}): string {
  return query.includeSystemRow
    ? "System + check statuses"
    : "Check statuses";
}
