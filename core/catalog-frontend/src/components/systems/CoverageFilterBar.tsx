import React from "react";
import { X } from "lucide-react";
import { Badge } from "@checkstack/ui";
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
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border bg-card px-3 py-2"
      data-testid="coverage-filter"
    >
      <Badge variant="secondary" className="gap-1 pr-1">
        {copy.chip}
        {matchCount === undefined ? "" : ` (${matchCount})`}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove filter: ${copy.chip}`}
          className="rounded-sm p-0.5 hover:bg-muted focus-visible:outline focus-visible:outline-2"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      </Badge>
      <p className="text-sm text-muted-foreground">{copy.explanation}</p>
    </div>
  );
};
