/**
 * Pure logic of a saved check's status panel (final UX critique H3: after
 * "Save and start" the check page showed no status and no way to its runs):
 * one row per system the check runs on, with its current status, last run and
 * per-environment slices, and a one-line summary. See
 * `check-status.logic.test.ts`.
 */
import { STATUS_RANK, type StatusKind } from "@checkstack/common";
import { healthStatusToKind } from "@checkstack/healthcheck-common";
import type { HealthMatrix } from "../pages/healthChecksIndex.logic";

export interface CheckStatusRow {
  systemId: string;
  systemName: string;
  /** `nodata` until the check has run on this system. */
  kind: StatusKind;
  lastRunAt?: Date;
  environments: ReadonlyArray<{ id: string; name: string; kind: StatusKind }>;
}

export function checkStatusRows({
  configurationId,
  systems,
  matrix,
  environmentNames,
  paused,
}: {
  configurationId: string;
  /** The systems the check is assigned to, in display order. */
  systems: ReadonlyArray<{ id: string; name: string }>;
  matrix: HealthMatrix | undefined;
  environmentNames: ReadonlyMap<string, string>;
  paused: boolean;
}): CheckStatusRow[] {
  return systems.map((system) => {
    const slice = matrix?.[system.id];
    const entry = slice?.checkStatuses.find((candidate) => candidate.configurationId === configurationId);
    const environments = Object.entries(slice?.environments ?? {}).flatMap(([id, environment]) => {
      const found = environment.checkStatuses.find((candidate) => candidate.configurationId === configurationId);
      return found
        ? [{ id, name: environmentNames.get(id) ?? "Removed environment", kind: healthStatusToKind({ status: found.status, paused }) }]
        : [];
    });
    return {
      systemId: system.id,
      systemName: system.name,
      kind: healthStatusToKind({ status: entry?.status ?? "unknown", paused }),
      ...(entry?.lastRunAt ? { lastRunAt: entry.lastRunAt } : {}),
      environments: environments.toSorted((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

function systems(count: number): string {
  return `${count} system${count === 1 ? "" : "s"}`;
}

/** The panel's one-line summary: "Passing on checkout-api.", "Failing on 1 of 3 systems." */
export function checkStatusSummary({ rows, paused }: { rows: ReadonlyArray<CheckStatusRow>; paused: boolean }): string {
  if (rows.length === 0) return "Not running: assign a system to start it.";
  if (paused) return "Paused on every system.";
  const ran = rows.filter((row) => row.lastRunAt !== undefined);
  if (ran.length === 0) return "Waiting for the first run. This page updates when it lands.";
  const failing = rows.filter((row) => row.kind === "down" || row.kind === "degraded");
  if (failing.length === 0) {
    return ran.length === rows.length
      ? `Passing on ${rows.length === 1 ? rows[0]!.systemName : `all ${systems(rows.length)}`}.`
      : `Passing on ${ran.length} of ${systems(rows.length)}; the others have not run yet.`;
  }
  const worst = failing.toSorted((a, b) => STATUS_RANK[b.kind] - STATUS_RANK[a.kind])[0]!;
  const where = rows.length === 1 ? worst.systemName : `${failing.length} of ${systems(rows.length)}`;
  return `${worst.kind === "down" ? "Failing" : "Degraded"} on ${where}.`;
}
