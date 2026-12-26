import type { ReactElement } from "react";
import { History } from "lucide-react";
import { EmptyState, ListEmptyState, NoResultsState } from "@checkstack/ui";

/** An empty run list, the same words on every page: filtered out, or not run yet. */
export function RunsEmptyState({
  filtered,
  ranged = false,
  onClear,
}: {
  filtered: boolean;
  /** The list follows the time range of the top bar, so there may be older runs. */
  ranged?: boolean;
  onClear?: () => void;
}): ReactElement {
  if (filtered) return <NoResultsState resource="runs" onClear={onClear} active={{ search: false, filters: true }} />;
  return ranged ? (
    <EmptyState
      icon={<History className="h-10 w-10" />}
      title="No runs in this time range"
      description="Choose a longer time range at the top of the page. Runs appear once a check is assigned to a system."
    />
  ) : (
    <ListEmptyState
      resource="runs"
      description="Runs appear once a check is assigned to a system."
    />
  );
}
