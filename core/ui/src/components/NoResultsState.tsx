import * as React from "react";
import { SearchX } from "lucide-react";
import { Button } from "./Button";
import { clearNarrowingLabel, type ActiveNarrowing } from "./DataTable/facets.logic";
import { EmptyState } from "./EmptyState";

interface NoResultsStateBaseProps {
  /** The plural noun of the list: "systems". */
  resource: string;
  /**
   * What makes the list short besides the filters, when the reader could not
   * guess it: "Resolved incidents are hidden."
   */
  hint?: React.ReactNode;
  /** Mount inside an existing card (no second border). */
  embedded?: boolean;
}

/** The button and what it clears come together: it is named after what is active. */
export type NoResultsStateProps = NoResultsStateBaseProps &
  (
    | {
        /** Clears what `active` names. Without it there is no button. */
        onClear: (() => void) | undefined;
        /** Whether a search, a filter or both hide the rows. */
        active: ActiveNarrowing;
      }
    | { onClear?: undefined; active?: undefined }
  );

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
  active,
  embedded,
}: NoResultsStateProps): React.ReactElement {
  return (
    <EmptyState
      icon={<SearchX className="size-10" aria-hidden="true" />}
      title={`No ${resource} match`}
      description={hint}
      {...(embedded === undefined ? {} : { embedded })}
      actions={
        onClear &&
        active && (
          <Button variant="secondary" onClick={onClear}>
            {clearNarrowingLabel(active)}
          </Button>
        )
      }
    />
  );
}
