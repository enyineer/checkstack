import { formatNumber } from "@checkstack/ui";
import type { CoverageGap } from "@checkstack/triage-common";

/**
 * The one-line summary of the coverage gaps ("2 without owning team · 1 without
 * checks"), used by the collapsed row. A partial answer says it may be
 * missing a gap; an empty complete answer has no summary (the section
 * renders nothing then).
 */
export function coverageGapsSummary({
  items,
  partial,
}: {
  items: ReadonlyArray<Pick<CoverageGap, "count" | "label">>;
  partial: boolean;
}): string {
  const parts = items.map(
    (gap) => `${formatNumber(gap.count)} ${gap.label}`,
  );
  if (partial) parts.push("some could not be counted");
  return parts.join(" · ");
}
