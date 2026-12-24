import type { ReactElement } from "react";
import { ListEmptyState, NoResultsState } from "@checkstack/ui";

/** An empty run list, the same words on every page: filtered out, or not run yet. */
export function RunsEmptyState({
  filtered,
  onClear,
}: {
  filtered: boolean;
  onClear?: () => void;
}): ReactElement {
  return filtered ? (
    <NoResultsState resource="runs" onClear={onClear} active={{ search: false, filters: true }} />
  ) : (
    <ListEmptyState
      resource="runs"
      description="Runs appear once a check is assigned to a system."
    />
  );
}
