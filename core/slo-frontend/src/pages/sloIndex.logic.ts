import { NO_VALUE } from "@checkstack/ui";
import {
  SLO_TIER_WORD,
  classifySloStatus,
  sloDowntimeLeftPercent,
  sloTooFastText,
  sloTierToKind,
  type SloStatus,
} from "@checkstack/slo-common";
import { STATUS_RANK, type StatusKind } from "@checkstack/common";

/** The slice of an SLO status the index needs. */
export type SloRowStatus = Pick<
  SloStatus,
  | "isBreaching"
  | "hasOpenDowntime"
  | "errorBudgetRemainingPercent"
  | "currentAvailability"
  | "burnRate"
>;

/** What one SLO row shows: glyph, word, ruler value and pace. */
export interface SloRowView {
  kind: StatusKind;
  word: string;
  /** Downtime left for the ruler, clamped to 0..100; null = no data. */
  remainingPercent: number | null;
  /** The same as the ruler, in words: "12% left"; null = no data. */
  leftText: string | null;
  /** "2.7 times too fast" or "Within pace"; null = no data. */
  paceText: string | null;
  /** "2.4x" or "-" when there is no burn rate yet. */
  burnRateText: string;
}

/** Derive the row view of one SLO from its status. */
export function sloRowView({ status }: { status: SloRowStatus }): SloRowView {
  const hasData = status.currentAvailability !== null;
  const tier = classifySloStatus(status);
  return {
    kind: sloTierToKind({ tier, hasData }),
    word: hasData ? SLO_TIER_WORD[tier] : "No data",
    remainingPercent: hasData
      ? Math.min(100, Math.max(0, status.errorBudgetRemainingPercent))
      : null,
    leftText: hasData
      ? `${sloDowntimeLeftPercent({ remainingPercent: status.errorBudgetRemainingPercent })}% left`
      : null,
    paceText:
      hasData && status.burnRate !== null
        ? (sloTooFastText({ burnRate: status.burnRate }) ?? "Within pace")
        : null,
    burnRateText:
      status.burnRate === null ? NO_VALUE : `${status.burnRate.toFixed(1)}x`,
  };
}

/**
 * Worst first (breaching, degraded/at risk, no data, healthy), then by the
 * least downtime left, then by system name.
 */
export function compareSloRows({
  a,
  b,
}: {
  a: { view: SloRowView; systemName: string };
  b: { view: SloRowView; systemName: string };
}): number {
  const rank = STATUS_RANK[b.view.kind] - STATUS_RANK[a.view.kind];
  if (rank !== 0) return rank;
  const budget =
    (a.view.remainingPercent ?? 101) - (b.view.remainingPercent ?? 101);
  if (budget !== 0) return budget;
  return a.systemName.localeCompare(b.systemName);
}

/** How many SLOs are breaching (the Monitors landing count). */
export function countBreaching({
  objectives,
}: {
  objectives: ReadonlyArray<{ status: Pick<SloStatus, "isBreaching"> }>;
}): number {
  return objectives.filter((item) => item.status.isBreaching).length;
}


/** The Monitors landing card line. No SLOs at all is "Not set up yet", never "No SLO missed". */
export function sloLandingLine({
  total,
  breaching,
}: {
  total: number;
  breaching: number;
}): { text: string; tone: "down" | "neutral" } {
  if (total === 0) return { text: "Not set up yet", tone: "neutral" };
  if (breaching === 0) return { text: "No SLO missed", tone: "neutral" };
  return {
    text: `${breaching} ${breaching === 1 ? "SLO" : "SLOs"} missed`,
    tone: "down",
  };
}
