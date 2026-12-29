import { ORPCError } from "@orpc/server";
import type { StateThresholds } from "@checkstack/healthcheck-common";

/**
 * The levels a check can never reach: they need more failed runs than the
 * window looks at ("7 of the last 5").
 */
export function unreachableLevels({
  thresholds,
}: {
  thresholds: StateThresholds;
}): Array<{ level: "degraded" | "unhealthy"; count: number; windowSize: number }> {
  if (thresholds.mode !== "window") return [];
  const { windowSize } = thresholds;
  return (["degraded", "unhealthy"] as const)
    .map((level) => ({ level, count: thresholds[level].minFailureCount, windowSize }))
    .filter(({ count }) => count > windowSize);
}

/**
 * Refuse to SAVE thresholds that can never be reached. Not part of the schema:
 * a row stored before this rule still has to load and run.
 */
export function assertReachableThresholds({
  thresholds,
}: {
  thresholds: StateThresholds | null | undefined;
}): void {
  const issue = thresholds ? unreachableLevels({ thresholds })[0] : undefined;
  if (!issue) return;
  throw new ORPCError("BAD_REQUEST", {
    message: `The check could never be ${issue.level === "degraded" ? "Degraded" : "Down"}: that needs ${issue.count} failed runs, but only the last ${issue.windowSize} runs count. Lower the number of failed runs, or count more runs.`,
  });
}
