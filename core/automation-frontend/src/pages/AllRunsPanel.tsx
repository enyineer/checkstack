import React from "react";
import { useNavigate } from "react-router";
import { History, ArrowUpRight } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationRoutes,
  RunStatusSchema,
  type AutomationRun,
} from "@checkstack/automation-common";
import {
  Card,
  CardContent,
  Button,
  DataTable,
  useDataTableFilters,
  parsedFacetValue,
  type DataTableColumn,
  RowActions,
  RowAction,
  LoadingSpinner,
  QueryErrorState,
  EmptyState,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { formatDistanceToNow } from "date-fns";
import { RunStatusPill } from "./run-status-pill";
import { formatDuration } from "./run-duration";
import { useRunNames } from "./use-run-names";
import {
  RUN_STATUS_FACET_ID,
  RUN_STATUS_OPTIONS,
  RunTriggerCell,
} from "./run-cells";
import { nextRunsLimit, RUNS_PAGE_SIZE } from "./all-runs.logic";

/**
 * The Runs tab of the Automations page: every automation's runs, newest first,
 * with the automation each belongs to and a status filter. Shown only to
 * holders of the global read rule (the page hides the tab otherwise), because
 * `listRuns` without an automation id fails closed for team-scoped callers.
 */
export const AllRunsPanel: React.FC = () => {
  const client = usePluginClient(AutomationApi);
  const navigate = useNavigate();
  const names = useRunNames();
  const filters = useDataTableFilters({ facetIds: [RUN_STATUS_FACET_ID] });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: RUN_STATUS_FACET_ID,
    schema: RunStatusSchema,
  });
  const [limit, setLimit] = React.useState(RUNS_PAGE_SIZE);

  const runsQuery = client.listRuns.useQuery({
    limit,
    offset: 0,
    ...(statusFilter === undefined ? {} : { status: statusFilter }),
  });
  // Same input as the Automations tab's unfiltered list, so the two share one
  // cache entry. Names only: a run of a deleted automation (or one past the
  // first 100) shows its short id instead.
  const automationsQuery = client.listAutomations.useQuery({
    limit: 100,
    offset: 0,
  });
  const automationNames = React.useMemo(
    () =>
      new Map(
        (automationsQuery.data?.items ?? []).map((a) => [a.id, a.name]),
      ),
    [automationsQuery.data],
  );
  const automationName = (id: string) =>
    automationNames.get(id) ?? `Automation ${id.slice(0, 8)}`;

  const runs = runsQuery.data?.items ?? [];
  const total = runsQuery.data?.total ?? 0;
  const more = nextRunsLimit({ limit, total });

  const openRun = (run: AutomationRun) =>
    navigate(
      resolveRoute(automationRoutes.routes.runDetail, {
        automationId: run.automationId,
        runId: run.id,
      }),
    );

  const columns: DataTableColumn<AutomationRun>[] = [
    {
      id: "status",
      header: "Status",
      sortValue: (run) => run.status,
      filterValue: (run) => run.status,
      filterOptions: RUN_STATUS_OPTIONS,
      filterKind: "pills",
      filterAnyLabel: "All",
      cell: (run) => <RunStatusPill status={run.status} />,
    },
    {
      id: "automation",
      header: "Automation",
      sortValue: (run) => automationName(run.automationId),
      cell: (run) => (
        <span className="block truncate text-sm">
          {automationName(run.automationId)}
        </span>
      ),
    },
    {
      id: "trigger",
      header: "Trigger",
      sortValue: (run) => run.triggerEventId,
      cell: (run) => (
        <RunTriggerCell run={run} triggerName={names.triggerName} />
      ),
    },
    {
      id: "started",
      header: "Started",
      sortValue: (run) => new Date(run.startedAt).getTime(),
      cell: (run) => (
        <span className="text-xs text-muted-foreground">
          {formatDistanceToNow(new Date(run.startedAt), { addSuffix: true })}
        </span>
      ),
    },
    {
      id: "duration",
      header: "Duration",
      sortValue: (run) =>
        run.finishedAt
          ? new Date(run.finishedAt).getTime() -
            new Date(run.startedAt).getTime()
          : undefined,
      cell: (run) => (
        <span className="text-xs text-muted-foreground">
          {formatDuration(run.startedAt, run.finishedAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      headClassName: "w-24 text-right",
      cellClassName: "text-right",
      cell: (run) => (
        <RowActions>
          <RowAction
            icon={ArrowUpRight}
            label="Open run details"
            onClick={() => openRun(run)}
          />
        </RowActions>
      ),
    },
  ];

  return (
    <Card>
      <CardContent className="p-0">
        {runsQuery.isLoading ? (
          <div className="p-6">
            <LoadingSpinner />
          </div>
        ) : runsQuery.isError ? (
          <QueryErrorState
            error={runsQuery.error}
            onRetry={() => runsQuery.refetch()}
          />
        ) : (
          <DataTable
            data={runs}
            columns={columns}
            getRowId={(run) => run.id}
            filters={filters.state}
            onFiltersChange={filters.setState}
            onClearFilters={filters.clear}
            searchable={false}
            onRowClick={openRun}
            emptyState={
              filters.active ? undefined : (
                <EmptyState
                  icon={<History className="h-8 w-8 text-muted-foreground" />}
                  title="No runs yet"
                  description="Runs appear here when an automation's trigger fires or someone runs it manually."
                />
              )
            }
            noResultsState={
              <EmptyState
                icon={<History className="h-8 w-8 text-muted-foreground" />}
                title="No runs match this filter"
                description="No automation run has that outcome."
                actions={
                  <Button variant="outline" onClick={filters.clear}>
                    Clear filter
                  </Button>
                }
              />
            }
            // Inside the opaque Card, so no second surface.
            surface={false}
            renderMobileCard={(run) => (
              <div className="rounded-md border border-border bg-surface p-4">
                <div className="flex items-start justify-between gap-2">
                  <RunStatusPill status={run.status} />
                  <RowActions>
                    <RowAction
                      icon={ArrowUpRight}
                      label="Open run details"
                      onClick={() => openRun(run)}
                    />
                  </RowActions>
                </div>
                <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
                  <span className="text-sm text-foreground">
                    {automationName(run.automationId)}
                  </span>
                  <RunTriggerCell run={run} triggerName={names.triggerName} />
                  <div>
                    Started{" "}
                    {formatDistanceToNow(new Date(run.startedAt), {
                      addSuffix: true,
                    })}
                  </div>
                  <div>
                    Duration: {formatDuration(run.startedAt, run.finishedAt)}
                  </div>
                </div>
              </div>
            )}
          />
        )}
        {more === undefined ? null : (
          <div className="flex items-center justify-between gap-2 border-t border-border p-3 text-xs text-muted-foreground">
            <span>
              Showing {runs.length} of {total} runs
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLimit(more)}
              disabled={runsQuery.isFetching}
            >
              Load more
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
