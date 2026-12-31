import { countLabel } from "@checkstack/common";
import type { SloStatus } from "./schemas";
import {
  SLO_TIER_LABEL,
  classifySloStatus,
  type SloStatusTier,
} from "./status-kind";

/**
 * What an SLO says about itself in plain words. The system page, Home, the
 * problem, its notification and the embeds all take their sentence from here,
 * so the same SLO reads the same everywhere.
 */

/** The slice of an SLO status the sentences need. */
export type DescribedSloStatus = Pick<
  SloStatus,
  | "target"
  | "windowDays"
  | "currentAvailability"
  | "errorBudgetRemainingPercent"
  | "isBreaching"
  | "hasOpenDowntime"
> &
  SloCheckScope;

/** Which check an SLO measures: neither = the whole system. */
export interface SloCheckScope {
  healthCheckConfigurationId?: string | null;
  healthCheckConfigurationName?: string | null;
}

/**
 * The check an SLO measures, or `undefined` when it measures the whole system.
 * A check whose name is not known (deleted, or not readable) is "one check":
 * never the whole system, which would be wrong.
 */
export function sloCheckLabel({
  healthCheckConfigurationId,
  healthCheckConfigurationName,
}: SloCheckScope): string | undefined {
  if (healthCheckConfigurationName) return healthCheckConfigurationName;
  return healthCheckConfigurationId ? "one check" : undefined;
}

/**
 * An availability in percent, without the sign. Two decimals, cut and never
 * rounded up, and more where two would read as the target although it was
 * missed: 99.8996 against a target of 99.9 is "99.899", never "99.9".
 */
export function formatAvailability({
  value,
  target,
}: {
  value: number;
  target?: number;
}): string {
  const cut = (digits: number) => {
    const factor = 10 ** digits;
    // The epsilon undoes float noise (99.82 * 100 is 9981.999...).
    return Math.floor(value * factor + 1e-6) / factor;
  };
  for (const digits of [2, 3, 4]) {
    const shown = cut(digits);
    if (target === undefined || value >= target || shown < target) {
      return String(shown);
    }
  }
  return String(cut(5));
}

/** What is left of the allowed downtime, as the whole percent every screen prints. */
export function sloDowntimeLeftPercent({
  remainingPercent,
}: {
  remainingPercent: number;
}): number {
  const clamped = Math.min(100, Math.max(0, remainingPercent));
  // Something left never reads as nothing left, and something used never as nothing used.
  if (clamped > 0 && clamped < 1) return 1;
  if (clamped > 99 && clamped < 100) return 99;
  return Math.round(clamped);
}

/** "99.9% over 30 days", with the check when the SLO measures only one. */
export function describeSloTarget({
  target,
  windowDays,
  ...scope
}: { target: number; windowDays: number } & SloCheckScope): string {
  const check = sloCheckLabel(scope);
  const goal = `${target}% over ${countLabel({ count: windowDays, singular: "day" })}`;
  return check ? `${goal} (${check})` : goal;
}

/**
 * How the SLO is doing, without naming its state: "Up 99.5% of the last
 * 30 days, target 99.9%, measured by Checkout API health".
 */
export function describeSloResult({
  target,
  windowDays,
  currentAvailability,
  tier,
  errorBudgetRemainingPercent,
  ...scope
}: Omit<DescribedSloStatus, "isBreaching" | "hasOpenDowntime"> & {
  tier: SloStatusTier;
}): string {
  const days = windowDays === 1 ? "day" : `${windowDays} days`;
  const check = sloCheckLabel(scope);
  const measured = check ? `, measured by ${check}` : "";
  if (tier === "breaching") {
    return currentAvailability === null
      ? `Up less than ${target}% of the last ${days}${measured}`
      : `Up ${formatAvailability({ value: currentAvailability, target })}% of the last ${days}, target ${target}%${measured}`;
  }
  const left = sloDowntimeLeftPercent({ remainingPercent: errorBudgetRemainingPercent });
  return `${left}% of the allowed downtime left, target ${target}% over ${countLabel({ count: windowDays, singular: "day" })}${measured}`;
}

/**
 * The one sentence for an SLO that needs attention: "SLO missed: up 99.5%
 * of the last 30 days, target 99.9%".
 */
export function describeSloProblem({ status }: { status: DescribedSloStatus }): string {
  const tier = classifySloStatus(status);
  const result = describeSloResult({ ...status, tier });
  return `${SLO_TIER_LABEL[tier]}: ${result.charAt(0).toLowerCase()}${result.slice(1)}`;
}

/**
 * How fast an SLO uses its allowed downtime. 1 uses it up exactly at the end
 * of the window; above that it runs out early.
 */
export function describeSloPace({ burnRate }: { burnRate: number | null }): string {
  const tooFast = sloTooFastText({ burnRate });
  if (tooFast) return `Using it ${tooFast}`;
  if (burnRate === null) return "No data yet";
  return burnRate < 0.05 ? "No downtime used" : "Within the allowed pace";
}

/** "2.7 times too fast", or `undefined` while the pace is fine or not known. */
export function sloTooFastText({
  burnRate,
}: {
  burnRate: number | null;
}): string | undefined {
  if (burnRate === null) return undefined;
  const rounded = Math.round(burnRate * 10) / 10;
  return rounded > 1 ? `${rounded} times too fast` : undefined;
}
