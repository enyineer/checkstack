import { systemFilterHref, type StatusKind } from "@checkstack/common";
import type { SystemTabState } from "@checkstack/catalog-common";
import {
  healthcheckRoutes,
  healthStatusToKind,
  type HealthCheckStatus,
} from "@checkstack/healthcheck-common";

/** The minimum of a check the hub summaries need. */
export interface HubCheck {
  configurationId: string;
  configurationName: string;
  status: HealthCheckStatus;
  paused: boolean;
  /** The latest runs; empty until the check ran once on this system. */
  recentRuns: readonly unknown[];
}

/**
 * Checks tab state: total checks, red numerator = active checks that are not
 * healthy (a paused check is dormant, never a problem).
 */
export function checksTabState({
  checks,
  loading,
}: {
  checks: readonly HubCheck[] | undefined;
  loading: boolean;
}): SystemTabState {
  const list = checks ?? [];
  const problemCount = list.filter(
    (check) => !check.paused && check.status !== "healthy",
  ).length;
  return { visible: list.length > 0, count: list.length, problemCount, loading };
}

/** A check row of the Overview card. */
export interface HubCheckRow {
  id: string;
  name: string;
  status: StatusKind;
}

const ROW_RANK: Readonly<Record<StatusKind, number>> = {
  down: 0,
  degraded: 1,
  nodata: 2,
  maintenance: 3,
  paused: 4,
  up: 5,
};

/** Overview rows: worst first, then by name; at most `limit`. */
export function overviewCheckRows({
  checks,
  limit,
}: {
  checks: readonly HubCheck[];
  limit: number;
}): { rows: HubCheckRow[]; hidden: number } {
  const rows = checks
    .map((check) => ({
      id: check.configurationId,
      name: check.configurationName,
      // The backend answers "healthy" for a check that never ran: nothing said so.
      status: healthStatusToKind({
        status: check.recentRuns.length === 0 ? "unknown" : check.status,
        paused: check.paused,
      }),
    }))
    .toSorted(
      (a, b) =>
        ROW_RANK[a.status] - ROW_RANK[b.status] || a.name.localeCompare(b.name),
    );
  return { rows: rows.slice(0, limit), hidden: Math.max(0, rows.length - limit) };
}

/** Href of the new-check flow, pre-assigned to one system. */
export function addHealthCheckHref({ systemId }: { systemId: string }): string {
  return systemFilterHref({ route: healthcheckRoutes.routes.create, systemId });
}
