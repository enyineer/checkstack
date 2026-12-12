/**
 * Porcelain status for SLOs (see `@checkstack/common` `status.ts`). The tier
 * classification lives here (moved from slo-frontend) so the backend issue
 * contributor and the UI agree on what "at risk" means.
 */
import type { StatusKind } from "@checkstack/common";
import { SLO_AT_RISK_BUDGET_PERCENT } from "./signals";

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

/** The word shown next to an SLO's glyph. */
export const SLO_TIER_WORD: Readonly<Record<SloStatusTier, string>> = {
  healthy: "On track",
  "at-risk": "At risk",
  degraded: "Degraded",
  breaching: "Breaching",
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
