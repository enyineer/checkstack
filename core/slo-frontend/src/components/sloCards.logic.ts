import { countLabel } from "@checkstack/common";
import type { StatusKind } from "@checkstack/common";
import {
  classifySloStatus,
  sloTierToKind,
  type SloObjective,
  type SloStatus,
} from "@checkstack/slo-common";

/** One SLO as the hub's side-by-side cards show it. */
export interface SloCardModel {
  id: string;
  /** "Availability" or the check the objective follows. */
  name: string;
  /** "target 99.9% over 30d". */
  targetLabel: string;
  status: StatusKind;
  /** Current availability for the big mono number ("99.82"); null = no data. */
  value: string | null;
  /** Error budget left, 0..100; null = no data (empty ruler). */
  remainingPercent: number | null;
  /** "31% of budget left · burning 2.4× too fast · empty in ~4 days". */
  note: string;
}

/** The slice of the objective/status pair the cards read. */
export interface SloCardInput {
  objective: Pick<SloObjective, "id" | "target" | "windowDays">;
  status: Pick<
    SloStatus,
    | "currentAvailability"
    | "errorBudgetRemainingPercent"
    | "burnRate"
    | "isBreaching"
    | "hasOpenDowntime"
    | "healthCheckConfigurationName"
  >;
}

/** Burn rates at or below this read as "steady". */
const STEADY_BURN_RATE = 1;

/**
 * Time until the budget is empty at the current burn rate: a burn rate of 1
 * empties a full budget in exactly `windowDays`, so `remaining` of it lasts
 * `remaining x windowDays / burnRate` days. "~4 days", "~6 hours", "~1 day".
 */
export function formatTimeToEmpty({
  remainingPercent,
  windowDays,
  burnRate,
}: {
  remainingPercent: number;
  windowDays: number;
  burnRate: number;
}): string {
  const days = ((remainingPercent / 100) * windowDays) / burnRate;
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return `~${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  const rounded = Math.round(days);
  return `~${rounded} ${rounded === 1 ? "day" : "days"}`;
}

/** The one-line note under an SLO card's ruler. */
export function sloNote({
  remainingPercent,
  burnRate,
  windowDays,
}: {
  remainingPercent: number | null;
  burnRate: number | null;
  windowDays: number;
}): string {
  if (remainingPercent === null) return "No data yet";
  if (remainingPercent <= 0) return "Error budget used up";
  const parts = [`${Math.round(remainingPercent)}% of budget left`];
  if (burnRate === null) return parts[0] ?? "";
  if (burnRate > STEADY_BURN_RATE) {
    parts.push(
      `burning ${burnRate.toFixed(1)}× too fast`,
      `empty in ${formatTimeToEmpty({ remainingPercent, windowDays, burnRate })}`,
    );
  } else {
    parts.push("steady");
  }
  return parts.join(" · ");
}

/** Build the card models, worst status first (stable within a status). */
export function buildSloCards({
  items,
}: {
  items: readonly SloCardInput[];
}): SloCardModel[] {
  const rank: Record<StatusKind, number> = {
    down: 0,
    degraded: 1,
    nodata: 2,
    maintenance: 3,
    paused: 4,
    up: 5,
  };
  return items
    .map(({ objective, status }): SloCardModel => {
      const hasData = status.currentAvailability !== null;
      const tier = classifySloStatus({
        isBreaching: status.isBreaching,
        hasOpenDowntime: status.hasOpenDowntime,
        errorBudgetRemainingPercent: status.errorBudgetRemainingPercent,
      });
      const remainingPercent = hasData
        ? Math.min(100, Math.max(0, status.errorBudgetRemainingPercent))
        : null;
      return {
        id: objective.id,
        name: status.healthCheckConfigurationName ?? "Availability",
        targetLabel: `target ${objective.target}% over ${countLabel({ count: objective.windowDays, singular: "day" })}`,
        status: sloTierToKind({ tier, hasData }),
        value:
          status.currentAvailability === null
            ? null
            : status.currentAvailability.toFixed(2),
        remainingPercent,
        note: sloNote({
          remainingPercent,
          burnRate: status.burnRate,
          windowDays: objective.windowDays,
        }),
      };
    })
    .toSorted((a, b) => rank[a.status] - rank[b.status]);
}
