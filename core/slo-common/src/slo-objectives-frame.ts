import type { TableColumn, TableFrame, TimeSeriesFrame } from "@checkstack/dashboards-common";
import {
  SLO_MODE_LABELS,
  type SloQueryMode,
  type SloObjectivesQuery,
} from "./dashboard-data-source";
import {
  describeSloPace,
  describeSloTarget,
  formatAvailability,
  sloDowntimeLeftPercent,
} from "./describe";
import { SLO_TIER_LABEL, classifySloStatus, type SloStatusTier } from "./status-kind";

/**
 * Pure mapping for the `slo.objectives` dashboard data source:
 * `getObjectivesForSystem` -> status table, `getDailySnapshots` -> per-
 * objective availability / budget time series. All percentages are already
 * on a 0..100 scale in the SLO API.
 */

/** The subset of a `getObjectivesForSystem` item the mapping reads. */
export interface SloItem {
  objective: {
    id: string;
    target: number;
    windowDays: number;
    healthCheckConfigurationId?: string | null;
  };
  status: {
    currentAvailability: number | null;
    errorBudgetRemainingPercent: number;
    burnRate: number | null;
    isBreaching: boolean;
    hasOpenDowntime: boolean;
    healthCheckConfigurationName?: string | null;
  };
}

/** An SLO has no name of its own: its target and window, and the check if it measures one. */
export function objectiveLabel({ objective, status }: SloItem): string {
  return describeSloTarget({
    target: objective.target,
    windowDays: objective.windowDays,
    healthCheckConfigurationId: objective.healthCheckConfigurationId,
    healthCheckConfigurationName: status.healthCheckConfigurationName,
  });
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
 * The status sign of a row on a dashboard. A missed SLO is `degraded` there,
 * like on the system it belongs to: it looks back over days, so it is no
 * outage. The words next to the sign tell the tiers apart.
 */
const FRAME_STATUS: Readonly<Record<SloStatusTier, "healthy" | "degraded">> = {
  healthy: "healthy",
  "at-risk": "degraded",
  degraded: "degraded",
  breaching: "degraded",
};

export const SLO_STATUS_COLUMNS: TableColumn[] = [
  { key: "objective", label: "SLO", type: "string" },
  { key: "status", label: "Status", type: "status", labelKey: "statusText" },
  { key: "availability", label: "Up", type: "number", unit: "percent" },
  { key: "target", label: "Target", type: "number", unit: "percent" },
  {
    key: "budgetRemaining",
    label: "Downtime left",
    type: "number",
    unit: "percent",
  },
  { key: "pace", label: "Pace", type: "string" },
];

export function buildSloStatusFrame({ items }: { items: SloItem[] }): TableFrame {
  return {
    kind: "table",
    columns: SLO_STATUS_COLUMNS,
    rows: items.map((item) => {
      const { status, objective } = item;
      const hasData = status.currentAvailability !== null;
      const tier = classifySloStatus(status);
      return {
        objective: objectiveLabel(item),
        status: hasData ? FRAME_STATUS[tier] : "nodata",
        statusText: hasData ? SLO_TIER_LABEL[tier] : "No data",
        availability:
          status.currentAvailability === null
            ? null
            : Number(
                formatAvailability({
                  value: status.currentAvailability,
                  target: objective.target,
                }),
              ),
        target: objective.target,
        budgetRemaining: hasData
          ? sloDowntimeLeftPercent({ remainingPercent: status.errorBudgetRemainingPercent })
          : null,
        pace: hasData ? describeSloPace({ burnRate: status.burnRate }) : "No data yet",
      };
    }),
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

/** One series per objective (availability or downtime left, percent). */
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
