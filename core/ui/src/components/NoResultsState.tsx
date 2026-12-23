import * as React from "react";
import { SearchX } from "lucide-react";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

export interface NoResultsStateProps {
  /** The plural noun of the list: "systems". */
  resource: string;
  /**
   * What makes the list short besides the filters, when the reader could not
   * guess it: "Resolved incidents are hidden."
   */
  hint?: React.ReactNode;
  /** Clears the search and the filters. Without it there is no button. */
  onClear?: () => void;
  /** Mount inside an existing card (no second border). */
  embedded?: boolean;
}

/**
 * A search or a filter matches nothing. It never says "yet": the things exist,
 * they are only filtered out. `DataTable` shows it by itself; use it directly
 * for a list that is not a table. A list without a single row is a
 * {@link ListEmptyState}.
 */
export function NoResultsState({
  resource,
  hint,
  onClear,
  embedded,
}: NoResultsStateProps): React.ReactElement {
  return (
    <EmptyState
      icon={<SearchX className="size-10" aria-hidden="true" />}
      title={`No ${resource} match`}
      description={hint}
      {...(embedded === undefined ? {} : { embedded })}
      actions={
        onClear && (
          <Button variant="secondary" onClick={onClear}>
            Clear filters
          </Button>
        )
      }
    />
  );
}
