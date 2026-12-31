import {
  formatDuration,
  type StatusKind,
} from "@checkstack/common";
import { describeSloTarget, sloTooFastText } from "@checkstack/slo-common";

/**
 * Pure, DOM-free display helpers for the SLO dashboard components.
 *
 * These derive the visual classification (color tier, formatted text) shown by
 * the pace, downtime-left, streak, and downtime widgets. They are kept here
 * so the branch logic can be unit-tested without rendering React or importing
 * `@checkstack/ui`.
 */

/**
 * The color of the pace on the SLO's own page: fine up to the allowed pace,
 * a warning above it, critical from the "Used too fast at" setting of the SLO.
 */
export function paceTone({
  burnRate,
  fastBurnMultiplier,
}: {
  burnRate: number | null;
  fastBurnMultiplier: number;
}): "neutral" | "success" | "warning" | "danger" {
  if (burnRate === null) return "neutral";
  if (sloTooFastText({ burnRate }) === undefined) return "success";
  return burnRate >= fastBurnMultiplier ? "danger" : "warning";
}

/**
 * The color of the "Downtime left" bar on the SLO's own page: the SLO's status,
 * or worse once more of the allowed downtime is used than its "When to warn"
 * settings accept.
 */
export function downtimeLeftStatus({
  kind,
  remainingPercent,
  warningPercent,
  criticalPercent,
}: {
  kind: StatusKind;
  remainingPercent: number | null;
  warningPercent: number;
  criticalPercent: number;
}): StatusKind {
  if (remainingPercent === null || kind === "down") return kind;
  const used = 100 - remainingPercent;
  if (used >= criticalPercent) return "down";
  return used >= warningPercent ? "degraded" : kind;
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
  const objective = describeSloTarget({ target, windowDays });
  return measures === "Overall availability"
    ? `${systemName}, ${objective}`
    : `${systemName}: ${measures}, ${objective}`;
}

/** Minutes of downtime as people write them: "0 min", "12 min", "1 h 5 min". */
export function formatDowntimeMinutes({ minutes }: { minutes: number }): string {
  if (minutes <= 0) return "0 min";
  return formatDuration({ ms: minutes * 60_000, style: "compact", smallest: "min" });
}

/**
 * The name of a dependency that took the system down. The stored event knows
 * only its id, so the name comes from the systems the person may see; without
 * one (deleted, or hidden from them) it is a plain phrase, never the id.
 */
export function dependencyLabel({
  systemId,
  systemNames,
}: {
  systemId: string | null | undefined;
  systemNames: ReadonlyMap<string, string>;
}): string {
  return (
    (systemId ? systemNames.get(systemId) : undefined) ??
    "A dependency that was deleted or that you cannot see"
  );
}
