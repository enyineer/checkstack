import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { ChevronRight, History } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { runStatusWord } from "./healthcheckDisplay.logic";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes, healthStatusToKind } from "@checkstack/healthcheck-common";
import { Card, CardContent, CardHeader, CardTitle, QueryErrorState, Skeleton, StatusBadge } from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import { EnvironmentPill } from "./EnvironmentPill";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { checkStatusRows, checkStatusSummary } from "./check-status.logic";
import { runSubjectLabels } from "./run-subjects.logic";

const RECENT_RUNS = 5;

/**
 * A saved check's status at the top of its page (final UX critique H3): one
 * row per system it runs on (status, environments, last run, link to that
 * system's runs), the latest runs across systems and "All runs". Live: the
 * queries refresh when a run completes (`SignalAutoInvalidator`), so right
 * after "Save and start" the first run lands here without a reload.
 */
export function CheckStatusPanel({
  configurationId,
  systems,
  paused,
}: {
  configurationId: string;
  /** The systems the check is assigned to (saved assignments), named. */
  systems: ReadonlyArray<{ id: string; name: string }>;
  paused: boolean;
}): React.ReactElement {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const systemIds = React.useMemo(() => systems.map((system) => system.id), [systems]);
  const matrixQuery = healthCheckClient.getBulkSystemHealthMatrix.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );
  const { environmentLabels } = useEnvironmentLabels();
  const environmentNames = React.useMemo(
    () => new Map(environmentLabels.map((label) => [label.id, label.name])),
    [environmentLabels],
  );
  const runsQuery = healthCheckClient.getDetailedHistory.useGatedQuery({
    configurationId,
    limit: RECENT_RUNS,
    offset: 0,
    sortOrder: "desc",
  });
  const systemNames = React.useMemo(() => new Map(systems.map((system) => [system.id, system.name])), [systems]);

  const rows = checkStatusRows({
    configurationId,
    systems,
    matrix: matrixQuery.state === "ready" ? matrixQuery.data.statuses : undefined,
    environmentNames,
    paused,
  });
  const allRunsHref = resolveRoute(healthcheckRoutes.routes.checkRuns, { configId: configurationId });
  const matrixLoading = matrixQuery.state === "loading";

  return (
    <Card className="bg-card" aria-labelledby="hc-status-title">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle id="hc-status-title" className="text-base">
            Status
          </CardTitle>
          <p className="text-sm text-muted-foreground" role="status">
            {matrixLoading
              ? "Loading status..."
              : matrixQuery.state === "error"
                ? "Status could not be loaded."
                : checkStatusSummary({ rows, paused })}
          </p>
        </div>
        <Link to={allRunsHref} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          <History className="h-4 w-4" aria-hidden />
          All runs
        </Link>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-2">
        <section aria-label="Status per system" className="min-w-0">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Per system</h3>
          {matrixLoading ? (
            <Skeleton className="h-16" />
          ) : matrixQuery.state === "error" ? (
            // A failed status read is never shown as "No runs yet".
            <QueryErrorState
              error={matrixQuery.error}
              onRetry={() => void matrixQuery.refetch()}
              resource="status"
            />
          ) : matrixQuery.state === "denied" ? null : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border bg-card" aria-label="Status per system">
              {rows.map((row) => (
                <li key={row.systemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <StatusBadge status={row.kind} size="sm" />
                  <Link
                    to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: row.systemId })}
                    className="min-w-0 truncate font-medium hover:underline"
                  >
                    {row.systemName}
                  </Link>
                  {row.environments.length > 0 && (
                    <span className="flex flex-wrap gap-2">
                      {row.environments.map((environment) => (
                        <StatusBadge key={environment.id} status={environment.kind} label={environment.name} size="sm" />
                      ))}
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
                    {row.lastRunAt ? `Last run ${formatDistanceToNow(new Date(row.lastRunAt), { addSuffix: true })}` : "No runs yet"}
                    <Link
                      to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                        systemId: row.systemId,
                        configId: configurationId,
                      })}
                      className="font-medium text-primary hover:underline"
                      aria-label={`Runs on ${row.systemName}`}
                    >
                      Runs
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {runsQuery.state !== "denied" && (
        <section aria-label="Latest runs" className="min-w-0">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Latest runs</h3>
          {runsQuery.state === "loading" || runsQuery.state === "idle" ? (
            <Skeleton className="h-16" />
          ) : runsQuery.state === "error" ? (
            <QueryErrorState
              error={runsQuery.error}
              onRetry={() => void runsQuery.refetch()}
              resource="runs"
            />
          ) : runsQuery.data.runs.length === 0 ? (
            <p className="rounded-md border border-dashed border-border bg-card px-3 py-2 text-sm text-muted-foreground">
              No runs yet.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border bg-card">
              {runsQuery.data.runs.map((run) => (
                <li key={run.id}>
                  <Link
                    to={resolveRoute(healthcheckRoutes.routes.historyRun, {
                      systemId: run.systemId,
                      configId: configurationId,
                      runId: run.id,
                    })}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-surface-inset"
                  >
                    <StatusBadge status={healthStatusToKind({ status: run.status })} label={runStatusWord({ status: run.status })} size="sm" />
                    <span className="max-w-full truncate">{runSubjectLabels({ run, systemNames }).system}</span>
                    {run.environmentId && environmentNames.get(run.environmentId) && (
                      <EnvironmentPill label={environmentNames.get(run.environmentId) ?? ""} />
                    )}
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(run.timestamp), { addSuffix: true })}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        )}
      </CardContent>
    </Card>
  );
}
