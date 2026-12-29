import React from "react";
import {
  readyData,
  useGatedInfiniteQuery,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  pluginMetadata,
  type AutomationRun,
  type RunResult,
} from "@checkstack/automation-common";
import { countLabel } from "@checkstack/common";
import { Button } from "@checkstack/ui";

/** Runs fetched per "Load more" step. */
const RUNS_PAGE_SIZE = 50;

export interface RunPages {
  /** For the `QueryBoundary`. */
  query: GatedRead<unknown>;
  /** What was loaded so far, newest first. */
  runs: AutomationRun[];
  /** How many there are on the server. */
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
}

/**
 * The runs of one automation, or of every automation the caller may read,
 * page by page: every run can be reached, however many there are.
 */
export function useRunPages({
  automationId,
  status,
  enabled,
}: {
  automationId?: string;
  status: RunResult | undefined;
  enabled?: boolean;
}): RunPages {
  const client = usePluginClient(AutomationApi);
  const filters = {
    ...(automationId === undefined ? {} : { automationId }),
    ...(status === undefined ? {} : { status }),
  };
  const query = useGatedInfiniteQuery({
    reads: AutomationApi.contract.listRuns,
    gateInput: filters,
    // Starts with the plugin id, so automation mutations and run signals
    // refresh it like every other automation query.
    queryKey: [[pluginMetadata.pluginId, "listRuns", "pages"], filters],
    queryFn: ({ pageParam }) =>
      client.listRuns.call({ ...filters, limit: RUNS_PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: ({ offset, items, total }) =>
      items.length > 0 && offset + items.length < total ? offset + items.length : undefined,
    enabled,
  });
  const pages = readyData(query)?.pages;
  const runs = React.useMemo(
    () => [
      // A run that started between two pages moves the last one into the next.
      ...new Map((pages ?? []).flatMap((page) => page.items).map((run) => [run.id, run])).values(),
    ],
    [pages],
  );
  return {
    query,
    runs,
    total: pages?.at(-1)?.total ?? 0,
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage(),
  };
}

/** "Showing 50 of 120 runs" with the way to the rest; nothing when all are shown. */
export function RunPagesFooter({ pages }: { pages: RunPages }): React.ReactElement | null {
  if (!pages.hasMore) return null;
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>
        Showing {pages.runs.length} of {countLabel({ count: pages.total, singular: "run" })}
      </span>
      <Button variant="secondary" size="sm" onClick={pages.loadMore} disabled={pages.loadingMore}>
        {pages.loadingMore ? "Loading..." : "Load more"}
      </Button>
    </div>
  );
}
