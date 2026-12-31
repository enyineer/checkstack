import { countLabel, type StatusKind } from "@checkstack/common";
import type { SloStatus } from "@checkstack/slo-common";
import { formatRelativeTime } from "@checkstack/ui";
import { sloRowView } from "../pages/sloIndex.logic";

/** SLO rows shown before "N more". */
export const HOME_SLO_LIMIT = 5;
/** Recurring problems shown. */
export const HOME_RECURRING_LIMIT = 3;
/** Upcoming maintenance windows shown. */
export const HOME_MAINTENANCE_LIMIT = 2;

/** The recurring-problem window Home asks about. */
export const RECURRING_WINDOW_DAYS = 7;
/** A problem that opened at least this often in the window recurs. */
export const RECURRING_MIN_OPENS = 3;
/** How far ahead "next maintenance" looks. */
export const MAINTENANCE_LOOKAHEAD_DAYS = 30;

/** Is the budget being consumed faster, slower or at the allowed pace. */
export type BurnDirection = "faster" | "slower" | "steady";

/**
 * The direction of a burn rate: above 1 the budget is consumed faster than
 * the window allows, below 1 slower. A band around 1 reads steady so noise
 * does not flip the arrow. Null (no data yet) has no direction.
 */
export function burnDirection({
  burnRate,
}: {
  burnRate: number | null;
}): BurnDirection | null {
  if (burnRate === null) return null;
  if (burnRate > 1.05) return "faster";
  if (burnRate < 0.95) return "slower";
  return "steady";
}

/**
 * The burn rate in words, not only an arrow: "2.7x too fast" when the allowed
 * downtime is used up before its time, "Within pace" otherwise, "No data" without one.
 */
export function burnWords({
  direction,
  burnRateText,
}: {
  direction: BurnDirection | null;
  burnRateText: string;
}): string {
  if (direction === null) return "No data";
  return direction === "faster" ? `${burnRateText} too fast` : "Within pace";
}

export interface HomeSloRow {
  objectiveId: string;
  systemId: string;
  systemName: string;
  kind: StatusKind;
  /** 0..100, null without data. */
  remainingPercent: number | null;
  direction: BurnDirection | null;
  /** "1.4x" or "-". */
  burnRateText: string;
  /** "99.9% over 28d". */
  targetText: string;
}

/** A listed objective with its status, as `slo.listObjectives` returns it. */
export interface HomeSloInput {
  objective: { id: string; systemId: string; target: number; windowDays: number };
  status: Pick<
    SloStatus,
    | "isBreaching"
    | "hasOpenDowntime"
    | "errorBudgetRemainingPercent"
    | "currentAvailability"
    | "burnRate"
  >;
}

/**
 * The SLO rows by downtime left, least first (no data last, then by
 * system name), the count of those already missed, and the count of those at
 * risk (losing time now or low on downtime). `rows` holds at most `limit`;
 * `more` is the rest.
 */
export function rankHomeSlos({
  objectives,
  systemNames,
  limit = HOME_SLO_LIMIT,
}: {
  objectives: readonly HomeSloInput[];
  systemNames: ReadonlyMap<string, string>;
  limit?: number;
}): { rows: HomeSloRow[]; more: number; total: number; missed: number; atRisk: number } {
  const all = objectives.map<HomeSloRow>(({ objective, status }) => {
    const view = sloRowView({ status });
    return {
      objectiveId: objective.id,
      systemId: objective.systemId,
      systemName: systemNames.get(objective.systemId) ?? "Unknown system",
      kind: view.kind,
      remainingPercent: view.remainingPercent,
      direction: burnDirection({ burnRate: status.burnRate }),
      burnRateText: view.burnRateText,
      targetText: `${objective.target}% over ${countLabel({ count: objective.windowDays, singular: "day" })}`,
    };
  });
  all.sort(
    (a, b) =>
      (a.remainingPercent ?? 101) - (b.remainingPercent ?? 101) ||
      a.systemName.localeCompare(b.systemName),
  );
  return {
    rows: all.slice(0, limit),
    more: Math.max(0, all.length - limit),
    total: all.length,
    missed: all.filter((row) => row.kind === "down").length,
    atRisk: all.filter((row) => row.kind === "degraded").length,
  };
}

/** A recurring problem as `problems.listRecurringProblems` returns it. */
export interface RecurringInput {
  key: string;
  title: string;
  opens: number;
  lastOpenedAt: string | Date;
  href: string;
}

/** "Opened 5x · checkout-db latency". */
export function recurringText({ item }: { item: Pick<RecurringInput, "opens" | "title"> }): string {
  return `Opened ${item.opens}x · ${item.title}`;
}

/** The most frequent recurring problems, then the most recent; at most `limit`. */
export function topRecurring<T extends RecurringInput>({
  items,
  limit = HOME_RECURRING_LIMIT,
}: {
  items: readonly T[];
  limit?: number;
}): T[] {
  return items
    .toSorted(
      (a, b) =>
        b.opens - a.opens ||
        new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime(),
    )
    .slice(0, limit);
}

/** A maintenance window as the range read returns it. */
export interface MaintenanceInput {
  id: string;
  title: string;
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  startAt: Date | string;
  endAt: Date | string;
}

export interface NextMaintenance {
  id: string;
  title: string;
  /** "in 2h" or "now" while in progress. */
  whenText: string;
  active: boolean;
}

/**
 * The next scheduled windows for the systems in view: windows that are still
 * ahead or running, de-duplicated (a window spanning several systems is
 * returned once per system), soonest first. `total` counts them all, `rows`
 * holds at most `limit`. The time is worded like every other time on Home, so
 * one window never reads "in 1 h" here and "in 2 h" in the task list.
 */
export function nextMaintenance({
  windows,
  now,
  limit = HOME_MAINTENANCE_LIMIT,
}: {
  windows: readonly MaintenanceInput[];
  now: Date;
  limit?: number;
}): { rows: NextMaintenance[]; total: number } {
  const seen = new Set<string>();
  const upcoming: MaintenanceInput[] = [];
  for (const window of windows) {
    if (seen.has(window.id)) continue;
    if (window.status !== "scheduled" && window.status !== "in_progress") continue;
    if (new Date(window.endAt).getTime() <= now.getTime()) continue;
    seen.add(window.id);
    upcoming.push(window);
  }
  const rows = upcoming
    .toSorted(
      (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
    )
    .slice(0, limit)
    .map((window) => {
      const startMs = new Date(window.startAt).getTime();
      const active = startMs <= now.getTime();
      return {
        id: window.id,
        title: window.title,
        active,
        whenText: active ? "now" : formatRelativeTime(window.startAt, { now }),
      };
    });
  return { rows, total: upcoming.length };
}

/**
 * The collapsed row's summary: "1 SLO missed · 2 recurring", with the
 * parts that are zero left out. With SLOs but nothing to report it says they
 * are on target; with nothing at all it is empty.
 */
export function reliabilitySummary({
  missed,
  atRisk,
  sloTotal,
  recurring,
  maintenance,
}: {
  missed: number;
  atRisk: number;
  sloTotal: number;
  recurring: number;
  maintenance: number;
}): string {
  const parts: string[] = [];
  if (missed > 0) parts.push(`${countLabel({ count: missed, singular: "SLO" })} missed`);
  if (atRisk > 0) parts.push(`${countLabel({ count: atRisk, singular: "SLO" })} at risk`);
  if (recurring > 0) parts.push(`${recurring} recurring`);
  if (maintenance > 0) {
    parts.push(countLabel({ count: maintenance, singular: "maintenance window" }));
  }
  if (parts.length === 0 && sloTotal > 0) {
    parts.push(sloTotal === 1 ? "1 SLO on target" : `${sloTotal} SLOs on target`);
  }
  return parts.join(" · ");
}
