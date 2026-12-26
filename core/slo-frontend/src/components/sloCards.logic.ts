import { countLabel } from "@checkstack/common";
import type { StatusKind } from "@checkstack/common";
import {
  classifySloStatus,
  formatAvailability,
  sloDowntimeLeftPercent,
  sloTooFastText,
  type SloObjective,
  type SloStatus,
} from "@checkstack/slo-common";
import { describeMeasures } from "./sloDisplay.logic";

/** One SLO as the hub's side-by-side cards show it. */
export interface SloCardModel {
  id: string;
  /** "Overall availability", or the check the SLO measures. */
  name: string;
  /** "target 99.9% over 30d". */
  targetLabel: string;
  status: StatusKind;
  /** Current availability for the big mono number ("99.82"); null = no data. */
  value: string | null;
  /** Downtime left, 0..100; null = no data (empty ruler). */
  remainingPercent: number | null;
  /** "31% of the allowed downtime left, used 2.4 times too fast, all used up in about 4 days". */
  note: string;
}

/** The slice of the objective/status pair the cards read. */
export interface SloCardInput {
  objective: Pick<
    SloObjective,
    "id" | "target" | "windowDays" | "healthCheckConfigurationId"
  >;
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

/**
 * Time until the budget is empty at the current burn rate: a burn rate of 1
 * empties a full budget in exactly `windowDays`, so `remaining` of it lasts
 * `remaining x windowDays / burnRate` days. "4 days", "6 hours", "1 day".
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
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  const rounded = Math.round(days);
  return `${rounded} ${rounded === 1 ? "day" : "days"}`;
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
  if (remainingPercent <= 0) return "The allowed downtime is used up";
  const left = `${sloDowntimeLeftPercent({ remainingPercent })}% of the allowed downtime left`;
  const tooFast = sloTooFastText({ burnRate });
  if (burnRate === null || tooFast === undefined) return left;
  const empty = formatTimeToEmpty({ remainingPercent, windowDays, burnRate });
  return `${left}, used ${tooFast}, all used up in about ${empty}`;
}

/**
 * Build the card models, worst first (stable within a tier). The cards sit on
 * the page of a SYSTEM, where a missed SLO is Degraded and never Down.
 */
export function buildSloCards({
  items,
}: {
  items: readonly SloCardInput[];
}): SloCardModel[] {
  // A missed SLO and one at risk are both Degraded on a system: the tier sorts.
  const rank = { breaching: 0, degraded: 1, "at-risk": 2, healthy: 4 } as const;
  const NO_DATA_RANK = 3;
  return items
    .map(({ objective, status }) => {
      const hasData = status.currentAvailability !== null;
      const tier = classifySloStatus({
        isBreaching: status.isBreaching,
        hasOpenDowntime: status.hasOpenDowntime,
        errorBudgetRemainingPercent: status.errorBudgetRemainingPercent,
      });
      const remainingPercent = hasData
        ? Math.min(100, Math.max(0, status.errorBudgetRemainingPercent))
        : null;
      const card: SloCardModel = {
        id: objective.id,
        name: describeMeasures({
          healthCheckConfigurationId: objective.healthCheckConfigurationId,
          checkName: status.healthCheckConfigurationName ?? undefined,
        }),
        targetLabel: `target ${objective.target}% over ${countLabel({ count: objective.windowDays, singular: "day" })}`,
        status: hasData ? tier === "healthy" ? "up" : "degraded" : "nodata",
        value:
          status.currentAvailability === null
            ? null
            : formatAvailability({
                value: status.currentAvailability,
                target: objective.target,
              }),
        remainingPercent,
        note: sloNote({
          remainingPercent,
          burnRate: status.burnRate,
          windowDays: objective.windowDays,
        }),
      };
      return { card, rank: hasData ? rank[tier] : NO_DATA_RANK };
    })
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ card }) => card);
}
