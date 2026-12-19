import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
import type { SeverityCounts } from "./triageProblems";

/** The all-clear headline, in the glossary word ("Up"), never "healthy". */
export const ALL_UP = `All systems ${STATUS_WORD.up.toLowerCase()}`;

/**
 * The headline caption of the fleet-health overview: the all-clear, or the
 * dominant severity worded with the Problems glossary ("problems", never
 * "issues"). `tone` carries the status colour the caption and the figure use.
 */
export function fleetHealthCaption({
  problemsCount,
  counts,
}: {
  /** Systems with at least one problem. */
  problemsCount: number;
  counts: SeverityCounts;
}): { caption: string; tone: StatusOrNeutral } {
  if (problemsCount === 0) return { caption: ALL_UP, tone: "up" };
  if (counts.error > 0) return { caption: "Critical problems active", tone: "down" };
  if (counts.warn > 0) return { caption: "Degraded performance", tone: "degraded" };
  return { caption: "Worth a look", tone: "neutral" };
}
