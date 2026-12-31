import React from "react";
import { Link } from "react-router";
import { ChevronRight, History } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { Button, Card, CardContent, CardHeader, CardTitle, DateTimeText, QueryErrorState, Skeleton, StatusBadge, Subheading, linkClass, standaloneLinkClass, cn, useDisclosure, touchTargetHeight } from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import { EnvironmentPill } from "./EnvironmentPill";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { checkStatusRows, checkStatusSummary } from "./check-status.logic";
import { runSubjectLabels } from "./run-subjects.logic";
import { runOutcome, runReason, type ViewerRun } from "./run-viewer.logic";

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

  const details = useDisclosure();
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
          {matrixQuery.state === "error" ? (
            // Said here, where it shows on a phone too; "Per system" is left out then.
            <QueryErrorState
              compact
              error={matrixQuery.error}
              resource="the status"
              onRetry={() => void matrixQuery.refetch()}
            />
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              {matrixLoading ? "Loading status..." : checkStatusSummary({ rows, paused })}
            </p>
          )}
        </div>
        <Link to={allRunsHref} className={cn(standaloneLinkClass, "inline-flex items-center gap-1 text-sm font-medium")}>
          <History className="h-4 w-4" aria-hidden />
          All runs
        </Link>
      </CardHeader>
      {/* On a phone the status line comes first and the settings right after:
          the lists open on demand there. */}
      <div className="px-4 pb-4 md:hidden">
        <Button variant="secondary" size="sm" {...details.triggerProps}>
          {details.open ? "Hide latest runs" : "Latest runs"}
        </Button>
      </div>
      <CardContent
        id={details.panelProps.id}
        className={cn("gap-4 md:grid lg:grid-cols-2", details.open ? "grid" : "hidden")}
      >
        {matrixQuery.state !== "error" && (
        <section aria-label="Status per system" className="min-w-0">
          <Subheading variant="label" className="mb-2">Per system</Subheading>
          {matrixLoading ? (
            <Skeleton className="h-16" />
          ) : matrixQuery.state === "denied" ? null : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border bg-card" aria-label="Status per system">
              {rows.map((row) => (
                <li key={row.systemId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <StatusBadge status={row.kind} size="sm" />
                  <Link
                    to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: row.systemId })}
                    className={cn(standaloneLinkClass, "min-w-0 truncate font-medium")}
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
                    {row.lastRunAt ? <span>Last run <DateTimeText value={row.lastRunAt} /></span> : "No runs yet"}
                    <Link
                      to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                        systemId: row.systemId,
                        configId: configurationId,
                      })}
                      className={cn(linkClass, "font-medium")}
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
        )}
        {runsQuery.state !== "denied" && (
        <section aria-label="Latest runs" className="min-w-0">
          <Subheading variant="label" className="mb-2">Latest runs</Subheading>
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
              No runs yet. Runs appear once a check is assigned to a system.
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
                    className={cn("block content-center px-3 py-2 text-sm hover:bg-surface-inset", touchTargetHeight)}
                  >
                    <RunRow
                      run={run}
                      system={runSubjectLabels({ run, systemNames }).system}
                      environment={run.environmentId ? environmentNames.get(run.environmentId) : undefined}
                    />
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

/** One of the latest runs: its outcome, where and when, and under it why it failed. */
export function RunRow({
  run,
  system,
  environment,
}: {
  run: Pick<ViewerRun, "status" | "result" | "explanation" | "timestamp">;
  system: string;
  environment: string | undefined;
}): React.ReactElement {
  const { status, word } = runOutcome(run);
  const reason = runReason(run);
  return (
    <>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge status={status} label={word} size="sm" />
        <span className="min-w-0 max-w-full truncate">{system}</span>
        {environment && <EnvironmentPill label={environment} />}
        {/* One group: the arrow never wraps away from the time. */}
        <span className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
          <DateTimeText value={run.timestamp} />
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </span>
      </span>
      {reason && (
        <span className="mt-1 line-clamp-2 text-xs text-foreground [overflow-wrap:anywhere]" title={reason}>
          {reason}
        </span>
      )}
    </>
  );
}
