import React from "react";
import { useAutomationCrumbLabel } from "./automation-crumb";
import {
  RUN_STATUS_FACET_ID,
  RUN_STATUS_OPTIONS,
  RunTriggerCell,
} from "./run-cells";
import { describeRunSubject } from "./run-labels";
import { useRunNames } from "./use-run-names";
import { Link, useParams } from "react-router";
import { History, ChevronLeft } from "lucide-react";
import {
  isObjectMissing,
  usePluginClient,
  readyData,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationRoutes,
  RunStatusSchema,
} from "@checkstack/automation-common";
import type { AutomationRun } from "@checkstack/automation-common";
import {
  NotFound,
  PageLayout,
  Button,
  DataTable,
  useDataTableFilters,
  parsedFacetValue,
  type ListColumns,
  LoadingSpinner,
  EmptyState,
  QueryBoundary,
  timeColumn,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { RunStatusPill } from "./run-status-pill";
import { runElapsed } from "./run-duration";

/**
 * Run history for a single automation. Status filter pinned to the top;
 * rows link to the run detail page. We also surface a `← Back to
 * automation` link in the header — the most common navigation from this
 * page is back to the parent edit page, not back to the list.
 */
const RunsPageContent: React.FC = () => {
  const { automationId } = useParams<{ automationId: string }>();
  const client = usePluginClient(AutomationApi);
  const names = useRunNames();
  const accessApi = useApi(accessApiRef);
  // The same gate as the route (`listRuns` on THIS automation): a team grant on
  // the automation opens it, not only the global read rule.
  const { allowed, loading: accessLoading } = accessApi.useProcedureAccess(
    AutomationApi.contract.listRuns,
    { automationId: automationId ?? "" },
  );
  // The Status column owns the control; the selection ALSO narrows the runs
  // query, which is what reduces the fetch. URL-backed, so a link to "the failed
  // runs of this automation" reopens filtered.
  const filters = useDataTableFilters({ facetIds: [RUN_STATUS_FACET_ID] });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: RUN_STATUS_FACET_ID,
    schema: RunStatusSchema,
  });

  // Title and crumb only (never the runs' empty state).
  const automationRead = client.getAutomation.useGatedQuery(
    { id: automationId ?? "" },
    // Drop the cache entry as soon as this page unmounts: the editor seeds its
    // form from this same `getAutomation` cache key once, and a lingering entry
    // here would let it seed pre-edit (stale) data. See AutomationEditPage.
    { enabled: Boolean(automationId), gcTime: 0 },
  );
  const automation = readyData(automationRead);
  useAutomationCrumbLabel({ name: automation?.name });
  const runsQuery = client.listRuns.useGatedQuery(
    {
      automationId: automationId ?? "",
      limit: 50,
      ...(statusFilter === undefined ? {} : { status: statusFilter }),
    },
    { enabled: Boolean(automationId) },
  );


  const runHref = (run: AutomationRun) =>
    resolveRoute(automationRoutes.routes.runDetail, {
      automationId: automationId ?? "",
      runId: run.id,
    });

  const columns: ListColumns<AutomationRun> = {
    status: {
      sortValue: (run) => run.status,
      filterValue: (run) => run.status,
      filterOptions: RUN_STATUS_OPTIONS,
      // Pills: the whole point of this page is scanning for the runs that went
      // wrong, so every outcome stays one click away.
      filterKind: "pills",
      cell: (run) => <RunStatusPill status={run.status} />,
    },
    name: {
      nameOf: "Automation",
      text: () => automation?.name ?? "Automation",
    },
    facts: [
      {
        id: "trigger",
        header: "Trigger",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (run) =>
          describeRunSubject({
            payload: run.triggerPayload,
            contextKey: run.contextKey,
          }) ?? run.triggerEventId,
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
    actions: automationId
      ? (run) => ({ primary: { kind: "open", to: runHref(run) } })
      : undefined,
  };

  if (isObjectMissing(automationRead)) {
    return (
      <NotFound
        subject="automation"
        backTo={{ label: "automations", to: resolveRoute(automationRoutes.routes.list) }}
      />
    );
  }

  return (
    <PageLayout
      title={
        automation
          ? `${automation.name} - runs`
          : "Run history"
      }
      subtitle="Past executions of this automation."
      loading={accessLoading}
      allowed={allowed}
      actions={
        automationId && (
          <Link
            to={resolveRoute(automationRoutes.routes.edit, { automationId })}
          >
            <Button variant="secondary" size="sm">
              <ChevronLeft className="mr-1 h-4 w-4" />
              Back to automation
            </Button>
          </Link>
        )
      }
    >
      <QueryBoundary
        query={runsQuery}
        resource="runs"
        loading={
          <div className="p-6">
            <LoadingSpinner />
          </div>
        }
        // No automation id: the query is disabled, so there is nothing to show.
        idle={<></>}
      >
        {(data) => (
          <DataTable
            noun={{ singular: "run", plural: "runs" }}
            data={data.items}
            columns={columns}
            getRowId={(run) => run.id}
            // The Status column declares its own filter, so the pills sit in
            // the table's bar. Runs are identified by time and outcome, not
            // by a name worth typing, so there is no search box.
            filters={filters.state}
            onFiltersChange={filters.setState}
            onClearFilters={filters.clear}
            searchable={false}
            // The list arrives already narrowed by the server, so an empty
            // `data` means either outcome. Suppressing `emptyState` while a
            // filter is active is what lets the table tell them apart - and
            // rendering both INSIDE the table keeps the pills on screen, so a
            // filter that matches nothing can still be cleared.
            emptyState={
              filters.active ? undefined : (
                <EmptyState
                  embedded
                  icon={<History className="h-8 w-8 text-muted-foreground" />}
                  title="No runs yet"
                  description="Manually trigger the automation from the edit page to generate a run."
                />
              )
            }
          />
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const RunsPage = wrapInSuspense(RunsPageContent);
