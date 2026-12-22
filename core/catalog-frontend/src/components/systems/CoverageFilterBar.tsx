import React from "react";
import { Chip, Panel } from "@checkstack/ui";
import { coverageGapCopy } from "./coverageFilter.logic";

/**
 * The coverage filter of the Systems page (`?coverage=no-owner`): a removable
 * chip naming the gap, and one line on what it means and how to fix it. Opaque
 * on its own (`bg-card`), the page behind it may carry a backdrop.
 */
export const CoverageFilterBar: React.FC<{
  gapId: string;
  /** How many systems match; omitted while the list is still loading. */
  matchCount?: number;
  onRemove: () => void;
}> = ({ gapId, matchCount, onRemove }) => {
  const copy = coverageGapCopy({ gapId });
  return (
    <Panel
      className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2"
      data-testid="coverage-filter"
    >
      <Chip onRemove={onRemove} removeLabel={`Remove filter: ${copy.chip}`}>
        {copy.chip}
        {matchCount === undefined ? "" : ` (${matchCount})`}
      </Chip>
      <p className="text-sm text-muted-foreground">{copy.explanation}</p>
    </Panel>
  );
};
