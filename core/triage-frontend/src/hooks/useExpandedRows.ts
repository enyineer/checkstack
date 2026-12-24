import { useCallback, useRef, useState } from "react";
import { freezeRowDefault, isRowExpanded } from "../logic/home-table.logic";

/** The expanded-row controller of Home's table (see {@link useExpandedRows}). */
export interface ExpandedRows {
  isExpanded: (rowId: string) => boolean;
  /** Flip a row: what the chevron and a click on the row do. */
  toggle: (rowId: string) => void;
  /** Open a row (the `a` / `s` shortcuts need its details mounted). */
  expand: (rowId: string) => void;
}

/**
 * Expanded rows of Home's table, keyed by row id: the user's own toggles
 * over the default rule (`isRowExpanded`: a user toggle ALWAYS beats the
 * auto-expand of a short list, and a row's default is FROZEN the first time
 * it is seen, so a refetch that changes the row count never flips a row
 * nobody touched).
 *
 * The caller must own this state ABOVE every view that can replace the table:
 * Home swaps the queue for its error / loading frames whenever a refetch
 * fails or the access verdict reloads (a flaky phone connection does this
 * routinely). State kept inside the table was lost with each swap, so a row
 * the user had closed re-opened by itself (auto-expand) and "could not be
 * closed". `HomeTriageQueue` therefore calls this hook and hands the result
 * down; `TriageQueue` requires it as a prop.
 */
export function useExpandedRows({
  rowCount,
}: {
  rowCount: number;
}): ExpandedRows {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Idempotent first-sight memo (same input, same answer on every render): the
  // default of a row at the row count when it first appeared.
  const defaults = useRef<Readonly<Record<string, boolean>>>({});
  const defaultOf = useCallback(
    (rowId: string) => {
      defaults.current = freezeRowDefault({
        defaults: defaults.current,
        rowId,
        rowCount,
      });
      return defaults.current;
    },
    [rowCount],
  );
  const isExpanded = useCallback(
    (rowId: string) =>
      isRowExpanded({
        rowId,
        toggled,
        defaults: defaultOf(rowId),
        rowCount,
      }),
    [toggled, defaultOf, rowCount],
  );
  const toggle = useCallback(
    (rowId: string) =>
      setToggled((previous) => ({
        ...previous,
        [rowId]: !isRowExpanded({
          rowId,
          toggled: previous,
          defaults: defaultOf(rowId),
          rowCount,
        }),
      })),
    [defaultOf, rowCount],
  );
  const expand = useCallback(
    (rowId: string) =>
      setToggled((previous) => ({ ...previous, [rowId]: true })),
    [],
  );
  return { isExpanded, toggle, expand };
}
