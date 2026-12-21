import {
  formatDuration,
  type StatusKind,
} from "@checkstack/common";
/**
 * Pure, DOM-free display helpers for the SLO dashboard components.
 *
 * These derive the visual classification (color tier, formatted text) shown by
 * the burn-rate, error-budget, streak, and downtime widgets. They are kept here
 * so the branch logic can be unit-tested without rendering React or importing
 * `@checkstack/ui`.
 */

/** Qualitative classification of a burn rate relative to the SLO window. */
export type BurnRateTier = "good" | "warn" | "bad" | "unknown";

/**
 * Classify a burn rate. A rate below 1 consumes budget slower than the window
 * allows (`"good"`); above 1.5 it is consuming dangerously fast (`"bad"`);
 * anything in between is on-pace (`"warn"`). A null/undefined rate is
 * `"unknown"` (no data).
 */
export function classifyBurnRate({
  burnRate,
}: {
  burnRate: number | null | undefined;
}): BurnRateTier {
  if (burnRate === null || burnRate === undefined) return "unknown";
  if (burnRate < 1) return "good";
  if (burnRate > 1.5) return "bad";
  return "warn";
}

/** Color tier for the error-budget bar, by consumption vs. thresholds. */
export type BudgetTier = "ok" | "warning" | "critical";

/**
 * Resolve the error-budget consumption tier. Thresholds are checked
 * critical-first so an exact threshold hit lands in the more severe tier.
 */
export function classifyBudgetConsumption({
  consumedPercent,
  warningThreshold,
  criticalThreshold,
}: {
  consumedPercent: number;
  warningThreshold: number;
  criticalThreshold: number;
}): BudgetTier {
  if (consumedPercent >= criticalThreshold) return "critical";
  if (consumedPercent >= warningThreshold) return "warning";
  return "ok";
}

/**
 * Remaining budget percentage, clamped to the `[0, 100]` range so an
 * over-consumed budget reports `0` rather than a negative number.
 */
export function remainingBudgetPercent({
  consumedPercent,
}: {
  consumedPercent: number;
}): number {
  return Math.max(0, 100 - consumedPercent);
}

/** Width of the consumed portion of the bar, clamped to a maximum of 100. */
export function consumedBarWidthPercent({
  consumedPercent,
}: {
  consumedPercent: number;
}): number {
  return Math.min(consumedPercent, 100);
}

// The tier classification moved to @checkstack/slo-common so the backend and
// the UI share it; re-exported here for existing imports.
export {
  classifySloStatus,
  type SloStatusTier,
} from "@checkstack/slo-common";

export interface SloStatusPresentation {
  label: string;
  status: Extract<StatusKind, "up" | "degraded" | "down">;
}

/** Streak heat tier, escalating at the 7 / 30 / 90 consecutive-day marks. */
export type StreakTier = "cold" | "warm" | "hot" | "blazing";

/**
 * Classify a compliance streak into a heat tier. Boundaries are inclusive:
 * 7 days is `"warm"`, 30 is `"hot"`, 90 is `"blazing"`.
 */
export function classifyStreak({
  currentStreak,
}: {
  currentStreak: number;
}): StreakTier {
  if (currentStreak >= 90) return "blazing";
  if (currentStreak >= 30) return "hot";
  if (currentStreak >= 7) return "warm";
  return "cold";
}

/**
 * Format a downtime duration (in seconds) in the shared compact style
 * (`"45m"`, `"2h 5m"`, `"<1m"`). A
 * missing or zero duration yields `undefined` (ongoing/unknown or no measurable
 * downtime), so the timeline shows no duration chip for it.
 */
export function formatDowntimeDuration({
  durationSeconds,
}: {
  durationSeconds: number | null | undefined;
}): string | undefined {
  if (!durationSeconds) return;
  return formatDuration({
    ms: durationSeconds * 1000,
    style: "compact",
    smallest: "min",
  });
}

/** "99.9% over 30 days": the objective in words. */
export function describeObjective({
  target,
  windowDays,
}: {
  target: number;
  windowDays: number;
}): string {
  return `${target}% over ${windowDays} ${windowDays === 1 ? "day" : "days"}`;
}

/**
 * What an SLO measures: the one health check it follows, or the system's
 * overall availability. `checkName` is the resolved name (undefined while it
 * cannot be resolved, e.g. the caller may not read the check).
 */
export function describeMeasures({
  healthCheckConfigurationId,
  checkName,
}: {
  healthCheckConfigurationId: string | null;
  checkName: string | undefined;
}): string {
  if (healthCheckConfigurationId === null) return "Overall availability";
  return checkName ?? "One health check";
}

/**
 * The readable identity of one SLO ("checkout-api: Orders MySQL, 99.9% over
 * 30 days"), used by the list, the detail title, breadcrumbs and dialogs.
 */
export function sloIdentity({
  systemName,
  measures,
  target,
  windowDays,
}: {
  systemName: string;
  measures: string;
  target: number;
  windowDays: number;
}): string {
  const objective = describeObjective({ target, windowDays });
  return measures === "Overall availability"
    ? `${systemName}, ${objective}`
    : `${systemName}: ${measures}, ${objective}`;
}

/** Error budget minutes as the card reads them; never negative. */
export function describeBudgetRemaining({
  remainingMinutes,
}: {
  remainingMinutes: number;
}): { value: string; note?: string } {
  if (remainingMinutes > 0) return { value: remainingMinutes.toFixed(1) };
  return { value: "0", note: "Budget used up" };
}

/** "Over budget by 71.8 min" / "12.0 min left" for the attribution legend. */
export function describeBudgetBalance({
  remainingMinutes,
}: {
  remainingMinutes: number;
}): string {
  return remainingMinutes < 0
    ? `Over budget by ${Math.abs(remainingMinutes).toFixed(1)} min`
    : `${remainingMinutes.toFixed(1)} min left`;
}

/** Name of an upstream system, or a plain phrase when it no longer exists. */
export function upstreamSystemLabel({
  name,
}: {
  name: string | null | undefined;
}): string {
  return name ?? "A dependency that no longer exists";
}
