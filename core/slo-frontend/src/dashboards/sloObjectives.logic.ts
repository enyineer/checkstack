import type {
  DashboardStatus,
  TableColumn,
  TableFrame,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";
import {
  SLO_MODE_LABELS,
  type SloQueryMode,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";
import { classifySloStatus } from "../components/sloDisplay.logic";

/**
 * Pure mapping for the `slo.objectives` dashboard data source:
 * `getObjectivesForSystem` -> status table, `getDailySnapshots` -> per-
 * objective availability / budget time series. All percentages are already
 * on a 0..100 scale in the SLO API.
 */

export {
  SloQueryModeSchema,
  SloObjectivesQuerySchema,
  SLO_MODE_LABELS,
  type SloQueryMode,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";

/** The subset of a `getObjectivesForSystem` item the mapping reads. */
export interface SloItem {
  objective: { id: string; target: number; windowDays: number };
  status: {
    currentAvailability: number | null;
    errorBudgetRemainingPercent: number;
    burnRate: number | null;
    isBreaching: boolean;
    hasOpenDowntime: boolean;
  };
}

/** Objectives carry no name of their own; label them by target + window. */
export function objectiveLabel({
  target,
  windowDays,
}: {
  target: number;
  windowDays: number;
}): string {
  return `${target}% / ${windowDays}d`;
}

/** Keep all objectives for "", else only the selected one. */
export function filterObjectives<T extends SloItem>({
  items,
  objectiveId,
}: {
  items: T[];
  objectiveId: string;
}): T[] {
  if (objectiveId === "") return items;
  return items.filter((item) => item.objective.id === objectiveId);
}

/**
 * SLO tier -> dashboard status: breaching -> unhealthy, degraded (open
 * downtime) and at risk (low budget) -> degraded, else healthy.
 */
export function sloDashboardStatus({
  status,
}: {
  status: SloItem["status"];
}): DashboardStatus {
  const tier = classifySloStatus(status);
  switch (tier) {
    case "breaching": {
      return "unhealthy";
    }
    case "degraded":
    case "at-risk": {
      return "degraded";
    }
    default: {
      return "healthy";
    }
  }
}

export const SLO_STATUS_COLUMNS: TableColumn[] = [
  { key: "objective", label: "Objective", type: "string" },
  { key: "status", label: "Status", type: "status" },
  { key: "availability", label: "Availability", type: "number", unit: "percent" },
  { key: "target", label: "Target", type: "number", unit: "percent" },
  {
    key: "budgetRemaining",
    label: "Budget remaining",
    type: "number",
    unit: "percent",
  },
  { key: "burnRate", label: "Burn rate", type: "number", unit: "x" },
];

export function buildSloStatusFrame({ items }: { items: SloItem[] }): TableFrame {
  return {
    kind: "table",
    columns: SLO_STATUS_COLUMNS,
    rows: items.map((item) => ({
      objective: objectiveLabel(item.objective),
      status: sloDashboardStatus({ status: item.status }),
      availability: item.status.currentAvailability,
      target: item.objective.target,
      budgetRemaining: item.status.errorBudgetRemainingPercent,
      burnRate: item.status.burnRate,
    })),
  };
}

/** The subset of a daily snapshot the mapping reads. */
export interface SnapshotPoint {
  date: Date | string;
  availabilityPercent: number;
  budgetRemainingPercent: number;
}

export interface ObjectiveSnapshots {
  objectiveId: string;
  name: string;
  snapshots: SnapshotPoint[];
}

/** One series per objective (availability or budget remaining, percent). */
export function buildSloSeriesFrame({
  objectives,
  mode,
}: {
  objectives: ObjectiveSnapshots[];
  mode: Exclude<SloQueryMode, "status">;
}): TimeSeriesFrame {
  return {
    kind: "timeseries",
    series: objectives.map((o) => ({
      id: o.objectiveId,
      name: o.name,
      unit: "percent",
      points: o.snapshots
        .map((s) => ({
          t: new Date(s.date).getTime(),
          v:
            mode === "availability"
              ? s.availabilityPercent
              : s.budgetRemainingPercent,
        }))
        .filter((p) => Number.isFinite(p.t))
        .toSorted((a, b) => a.t - b.t),
    })),
  };
}

const DAY_MS = 86_400_000;

/**
 * Snapshots are daily (stamped at the start of their UTC day), so a short
 * range such as "last 6h" would otherwise contain none. Widen the start to
 * the beginning of its UTC day so the snapshot covering `from` is included.
 */
export function snapshotRangeStart({ from }: { from: Date }): Date {
  return new Date(Math.floor(from.getTime() / DAY_MS) * DAY_MS);
}

export function describeSloQuery({
  query,
}: {
  query: SloObjectivesQuery;
}): string {
  const target = query.objectiveId === "" ? "All SLOs" : "1 SLO";
  return `${SLO_MODE_LABELS[query.mode]} - ${target}`;
}
