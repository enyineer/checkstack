import React from "react";
import { useNavigate } from "react-router";
import { History } from "lucide-react";
import { readyData } from "@checkstack/frontend-api";
import {
  automationRoutes,
  runResult,
  RunResultSchema,
  type AutomationRun,
} from "@checkstack/automation-common";
import {
  DataTable,
  useDataTableFilters,
  parsedFacetValue,
  type ListColumns,
  EmptyState,
  QueryBoundary,
  timeColumn,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { RunStatusPill } from "./run-status-pill";
import { runElapsed } from "./run-duration";
import { useRunNames } from "./use-run-names";
import {
  RUN_STATUS_FACET_ID,
  RUN_STATUS_OPTIONS,
  RunProblemLine,
  RunTriggerCell,
} from "./run-cells";
import { RunPagesFooter, useRunPages } from "./run-pages";
import { useAllAutomations } from "../use-all-automations";

/**
 * The Runs tab of the Automations page: the runs of every automation the caller
 * may read, newest first, with the automation each belongs to and a status
 * filter. `listRuns` does the scoping, so team members get theirs.
 */
export const AllRunsPanel: React.FC = () => {
  const navigate = useNavigate();
  const names = useRunNames();
  const filters = useDataTableFilters({ facetIds: [RUN_STATUS_FACET_ID] });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: RUN_STATUS_FACET_ID,
    schema: RunResultSchema,
  });
  const pages = useRunPages({ status: statusFilter });
  // The Automations tab's unfiltered list, so the two share one cache entry.
  // Labels only, never the runs' empty state: a run of a deleted automation, or
  // every run when the list cannot be read, says "Another automation".
  const automationsData = readyData(useAllAutomations({ filters: {} }).query);
  const automationNames = React.useMemo(
    () =>
      new Map((automationsData?.items ?? []).map((a) => [a.id, a.name])),
    [automationsData],
  );
  const automationName = (id: string) =>
    automationNames.get(id) ?? "Another automation";

  const runHref = (run: AutomationRun) =>
    resolveRoute(automationRoutes.routes.runDetail, {
      automationId: run.automationId,
      runId: run.id,
    });

  const columns: ListColumns<AutomationRun> = {
    status: {
      sortValue: (run) => runResult(run),
      filterValue: (run) => runResult(run),
      filterOptions: RUN_STATUS_OPTIONS,
      cell: (run) => <RunStatusPill run={run} />,
    },
    name: {
      id: "automation",
      nameOf: "Automation",
      text: (run) => automationName(run.automationId),
      description: (run) => <RunProblemLine problem={run.problem} />,
    },
    facts: [
      {
        id: "trigger",
        header: "Trigger",
        priority: "medium",
        card: true,
        width: "14rem",
        sortValue: (run) => run.triggerEventId,
        cell: (run) => (
          <RunTriggerCell run={run} triggerName={names.triggerName} />
        ),
      },
      {
        id: "duration",
        header: "Duration",
        priority: "low",
        card: true,
        width: "7rem",
        numeric: true,
        sortValue: (run) =>
          run.finishedAt
            ? new Date(run.finishedAt).getTime() -
              new Date(run.startedAt).getTime()
            : undefined,
        cell: (run) =>
          runElapsed({ startedAt: run.startedAt, finishedAt: run.finishedAt }),
      },
      timeColumn<AutomationRun>({
        id: "started",
        header: "Started",
        value: (run) => run.startedAt,
        priority: "high",
        card: true,
      }),
    ],
    actions: (run) => ({ primary: { kind: "open", to: runHref(run) } }),
  };

  return (
    <div className="space-y-3">
      <QueryBoundary
        query={pages.query}
        resource="runs"
        kind="table"
      >
        {() => (
          <DataTable
            noun={{ singular: "run", plural: "runs" }}
            data={pages.runs}
            columns={columns}
            getRowId={(run) => run.id}
            filters={filters.state}
            onFiltersChange={filters.setState}
            onClearFilters={filters.clear}
            searchable={false}
            onRowClick={(run) => void navigate(runHref(run))}
            emptyState={
              filters.active ? undefined : (
                <EmptyState
                  icon={<History className="h-8 w-8 text-muted-foreground" />}
                  title={
                    pages.query.state === "ready" && pages.query.scope === "visible"
                      ? "No runs you can see"
                      : "No runs yet"
                  }
                  description="Runs appear here when something starts an automation, or when somebody runs one by hand."
                />
              )
            }
          />
        )}
      </QueryBoundary>
      <RunPagesFooter pages={pages} />
    </div>
  );
};
