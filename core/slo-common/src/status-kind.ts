/**
 * Porcelain status for SLOs (see `@checkstack/common` `status.ts`). The tier
 * classification lives here (moved from slo-frontend) so the backend issue
 * contributor and the UI agree on what "at risk" means.
 */
import type { StatusKind } from "@checkstack/common";

/**
 * Error budget remaining (in percent) at or below which an otherwise-healthy
 * objective is reported as "at risk".
 */
export const SLO_AT_RISK_BUDGET_PERCENT = 20;

/**
 * Overall SLO health tier, checked most-severe first: an actively breaching
 * objective always reads `"breaching"`, an open downtime `"degraded"`, a
 * budget at/under the at-risk threshold `"at-risk"`, everything else
 * `"healthy"`.
 */
export type SloStatusTier = "breaching" | "degraded" | "at-risk" | "healthy";

export function classifySloStatus({
  isBreaching,
  hasOpenDowntime,
  errorBudgetRemainingPercent,
}: {
  isBreaching: boolean;
  hasOpenDowntime: boolean;
  errorBudgetRemainingPercent: number;
}): SloStatusTier {
  if (isBreaching) return "breaching";
  if (hasOpenDowntime) return "degraded";
  if (errorBudgetRemainingPercent <= SLO_AT_RISK_BUDGET_PERCENT) {
    return "at-risk";
  }
  return "healthy";
}

const SLO_TIER_KIND: Readonly<Record<SloStatusTier, StatusKind>> = {
  healthy: "up",
  "at-risk": "degraded",
  degraded: "degraded",
  breaching: "down",
};

/**
 * The one word for each tier where the reader already knows it is about an SLO:
 * the SLO list and detail page, an "SLO" column, a digest count. An SLO never
 * says Up, Degraded or Down: those are the words of a system.
 */
export const SLO_TIER_WORD: Readonly<Record<SloStatusTier, string>> = {
  healthy: "On target",
  "at-risk": "At risk",
  degraded: "Losing time now",
  breaching: "Missed",
};

/**
 * The same words where nothing around them says "SLO": a badge on a system, a
 * line on Home, the title of a problem. Every surface takes its words from
 * these two maps (`scripts/ui-glossary.test.ts` fails on "breaching").
 */
export const SLO_TIER_LABEL: Readonly<Record<SloStatusTier, string>> = {
  healthy: "On target",
  "at-risk": "SLO at risk",
  degraded: "Losing time now",
  breaching: "SLO missed",
};

/**
 * An SLO tier as a Porcelain status kind. Pass `hasData: false` when the
 * objective has no availability yet (`currentAvailability === null`): that is
 * no data, whatever the tier.
 */
export function sloTierToKind({
  tier,
  hasData = true,
}: {
  tier: SloStatusTier;
  hasData?: boolean;
}): StatusKind {
  if (!hasData) return "nodata";
  return SLO_TIER_KIND[tier];
}
