import { useCallback, useRef, useState } from "react";
import { freezeRowDefault, isRowExpanded } from "../logic/home-table.logic";

/** The expanded-row controller of Home's table (see {@link useExpandedRows}). */
export interface ExpandedRows {
  isExpanded: (systemId: string) => boolean;
  /** Flip a row: what the chevron and a click on the row do. */
  toggle: (systemId: string) => void;
  /** Open a row (the `a` / `s` shortcuts need its details mounted). */
  expand: (systemId: string) => void;
}

/**
 * Expanded rows of Home's table, keyed by system id: the user's own toggles
 * over the default rule (`isRowExpanded`: a user toggle ALWAYS beats the
 * auto-expand of a short list, and a row's default is FROZEN the first time
 * it is seen, so a refetch that changes the group count never flips a row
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
  groupCount,
}: {
  groupCount: number;
}): ExpandedRows {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Idempotent first-sight memo (same input, same answer on every render): the
  // default of a row at the group count when it first appeared.
  const defaults = useRef<Readonly<Record<string, boolean>>>({});
  const defaultOf = useCallback(
    (systemId: string) => {
      defaults.current = freezeRowDefault({
        defaults: defaults.current,
        systemId,
        groupCount,
      });
      return defaults.current;
    },
    [groupCount],
  );
  const isExpanded = useCallback(
    (systemId: string) =>
      isRowExpanded({
        systemId,
        toggled,
        defaults: defaultOf(systemId),
        groupCount,
      }),
    [toggled, defaultOf, groupCount],
  );
  const toggle = useCallback(
    (systemId: string) =>
      setToggled((previous) => ({
        ...previous,
        [systemId]: !isRowExpanded({
          systemId,
          toggled: previous,
          defaults: defaultOf(systemId),
          groupCount,
        }),
      })),
    [defaultOf, groupCount],
  );
  const expand = useCallback(
    (systemId: string) =>
      setToggled((previous) => ({ ...previous, [systemId]: true })),
    [],
  );
  return { isExpanded, toggle, expand };
}
