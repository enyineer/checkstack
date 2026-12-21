import {
  toDashboardStatus,
  type TableColumn,
  type TableFrame,
} from "@checkstack/dashboards-common";
import type { StatusKind } from "@checkstack/common";
import { resolveSystemStatus } from "@checkstack/triage-common";
import type { HealthStatusQuery } from "./dashboard-data-sources";
import type { SystemHealthStatus } from "./schemas";
import { healthStatusToKind } from "./status-kind";

/**
 * Pure mapping for the `healthcheck.status` dashboard data source:
 * `getSystemHealthStatus` -> one table frame (one row per check, optionally
 * led by a "System" rollup row). The status visualization colors rows by the
 * first `status` column and labels them by the first `string` column, so
 * `check` / `status` lead.
 */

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

/**
 * The rolled-up "System" row status: the ONE system status model, i.e. the
 * worst of the triage verdict (open major incident, breaching SLO, ...) and the
 * checks' health. Without a verdict (`undefined`: triage did not answer, or the
 * caller may not read it) it is the checks' health alone.
 */
export function resolveSystemRowStatus({
  response,
  verdict,
}: {
  response: HealthStatusInput;
  verdict: StatusKind | null | undefined;
}): string {
  if (verdict === undefined) return response.status;
  const resolved = resolveSystemStatus({
    issueStatus: verdict,
    healthStatus: healthStatusToKind({
      status: response.status as SystemHealthStatus,
    }),
  });
  return resolved;
}

/**
 * The "System" row's detail text. When the TRIAGE verdict made the status (it
 * is worse than the checks report), the reason is the verdict's own
 * (`verdictReason`, e.g. "Open incident: Checkout outage"); otherwise a health
 * override explains it ("Forced by ..."). Never both: the status has one
 * cause, and the text names it.
 */
export function systemRowDetail({
  response,
  verdict,
  verdictReason,
}: {
  response: HealthStatusInput;
  verdict: StatusKind | null | undefined;
  verdictReason: string | null | undefined;
}): string | null {
  const healthKind = healthStatusToKind({
    status: response.status as SystemHealthStatus,
  });
  const verdictDrives =
    verdict !== undefined &&
    resolveSystemStatus({ issueStatus: verdict, healthStatus: healthKind }) !==
      healthKind;
  if (verdictDrives && verdictReason) return verdictReason;
  return response.override
    ? `Forced by ${response.override.source}: ${response.override.reason}`
    : null;
}

/**
 * The label of the rolled-up row: the system's own name ("Checkout API
 * (overall)") so it reads as a name beside the check names, never the bare
 * word "System". Without a known name it is "Overall status".
 */
export function systemRowLabel({
  systemName,
}: {
  systemName?: string | null;
}): string {
  const name = systemName?.trim();
  return name ? `${name} (overall)` : "Overall status";
}

export function buildHealthStatusFrame({
  response,
  includeSystemRow,
  verdict,
  verdictReason,
  systemName,
}: {
  response: HealthStatusInput;
  includeSystemRow: boolean;
  /**
   * The system's triage verdict (`triage.getIssues` group status; `null` =
   * only neutral issues). Folded into the "System" row only: the check rows
   * deliberately stay per-check. `undefined` = not known.
   */
  verdict?: StatusKind | null;
  /**
   * Why the verdict is what it is (the top issue, see `verdictReason` in
   * `@checkstack/triage-common`). Shown as the "System" row's detail when the
   * verdict, not the checks, decided the status.
   */
  verdictReason?: string | null;
  /** The system's display name, used to label the rolled-up row. */
  systemName?: string | null;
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
    check: systemRowLabel({ systemName }),
    status: toDashboardStatus(resolveSystemRowStatus({ response, verdict })),
    lastRunAt: lastRuns.length > 0 ? Math.max(...lastRuns) : null,
    failing: checkRows.reduce((sum, r) => sum + r.failing, 0),
    slices: checkRows.reduce((sum, r) => sum + r.slices, 0),
    detail: systemRowDetail({ response, verdict, verdictReason }),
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
