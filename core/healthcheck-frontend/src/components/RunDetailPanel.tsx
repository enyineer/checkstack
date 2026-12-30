import React, { useMemo, useState } from "react";
import { ExtensionSlot, readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  RunDetailExtrasSlot,
  runToResultEnvelope,
  type CollectorDto,
  type HealthCheckRun,
  type RunCaptures,
} from "@checkstack/healthcheck-common";
import { userFacingErrorText, type ResultEnvelope } from "@checkstack/common";
import {
  Button,
  EmptyState,
  FormError,
  QueryErrorState,
  ResultViewer,
  Skeleton,
  useDateFormatters,
} from "@checkstack/ui";
import { ChevronDown, ChevronUp, GitCompare, SearchX, X } from "lucide-react";
import { useCollectors } from "../hooks/useCollectors";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { useCollectorCustomView } from "./result-viewers/useCollectorCustomView";
import {
  collectorInfosForRun,
  findLastHealthyRun,
  viewerKindsForRun,
  type ViewerRun,
} from "./run-viewer.logic";

export interface RunDetailPanelProps {
  /** The run to load and render. Fetches `getRunById` itself. */
  runId: string;
  /** Strategy id for collector labels, custom viewers and per-run chart tiles. */
  strategyId?: string;
  /** Renders an X button when provided (desktop pane; a Sheet has its own). */
  onDismiss?: () => void;
  /**
   * Prev/next run navigation. An undefined handler renders that button
   * disabled; omit the whole prop to hide both buttons.
   */
  prevNext?: { onPrev?: () => void; onNext?: () => void };
  /**
   * An explicit run to compare against (marked in the list). Without it a
   * failing run compares with the last healthy run at the same location
   * found among `loadedRuns`.
   */
  compareRunId?: string;
  /** The runs of the list page in hand, for the last-healthy default. */
  loadedRuns?: ReadonlyArray<ViewerRun>;
  /** Controlled compare toggle (the list's `d` key); uncontrolled when omitted. */
  compareEnabled?: boolean;
  onCompareEnabledChange?: (enabled: boolean) => void;
}

/** Build a run's envelope from the stored run, its captures and collectors. */
function useRunEnvelope({
  run,
  captures,
  collectors,
  environmentName,
}: {
  run: HealthCheckRun | undefined;
  captures: RunCaptures | undefined;
  collectors: ReadonlyArray<CollectorDto>;
  environmentName: string | undefined;
}): ResultEnvelope | undefined {
  return useMemo(() => {
    if (!run) return;
    return runToResultEnvelope({
      run: run.result,
      at: new Date(run.timestamp).toISOString(),
      location: { ...(run.sourceId ? { id: run.sourceId } : {}), label: run.sourceLabel ?? "Local" },
      ...(run.environmentId
        ? { environment: { id: run.environmentId, label: environmentName ?? "Unknown environment" } }
        : {}),
      collectors: collectorInfosForRun({
        result: run.result,
        collectors,
        ...(run.explanation ? { explanation: run.explanation } : {}),
      }),
      ...(captures ? { captures } : {}),
      ...(run.explanation?.target ? { target: run.explanation.target } : {}),
    });
  }, [run, captures, collectors, environmentName]);
}

/**
 * The shared run-detail content: the `ResultViewer` (verdict and deciding
 * rule first, then rules, response, timing), the per-run charts, a compare
 * against the last healthy run (or a marked run) and Run again. Chrome-free
 * so it drops into the history split pane, a mobile Sheet, and the drawer's
 * nested sheet alike.
 */
export const RunDetailPanel: React.FC<RunDetailPanelProps> = ({
  compareEnabled,
  onCompareEnabledChange,
  ...props
}) => {
  const [localCompare, setLocalCompare] = useState(true);
  // Keyed: nothing of one run (a "Run again" result, one still in flight)
  // shows under another.
  return (
    <RunDetail
      key={props.runId}
      {...props}
      compareEnabled={compareEnabled ?? localCompare}
      onCompareEnabledChange={onCompareEnabledChange ?? setLocalCompare}
    />
  );
};

const RunDetail: React.FC<
  RunDetailPanelProps &
    Required<Pick<RunDetailPanelProps, "compareEnabled" | "onCompareEnabledChange">>
> = ({
  runId,
  strategyId,
  onDismiss,
  prevNext,
  compareRunId,
  loadedRuns,
  compareEnabled,
  onCompareEnabledChange: setCompareEnabled,
}) => {
  const formatters = useDateFormatters();
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const [rerun, setRerun] = useState<ResultEnvelope>();

  // Authorization happens server-side against the run's own
  // configuration/system; an aged-out or unauthorized run resolves to
  // undefined on a SUCCESSFUL query.
  const runRead = healthCheckClient.getRunById.useGatedQuery({ runId });
  // `null` = missing or unreadable run (explicit, not an empty body).
  const run = readyData(runRead) ?? undefined;
  // `readyData`: captures enrich the viewer; the run renders without them.
  const captures =
    readyData(healthCheckClient.getRunCaptures.useGatedQuery({ runId })) ?? undefined;
  const { collectors } = useCollectors(strategyId ?? "");
  const { environmentLabels } = useEnvironmentLabels();
  const envName = (id: string | undefined) =>
    id ? environmentLabels.find((environment) => environment.id === id)?.name : undefined;

  const lastHealthy = useMemo(
    () => (run && run.status !== "healthy" && loadedRuns ? findLastHealthyRun({ runs: loadedRuns, run }) : undefined),
    [run, loadedRuns],
  );
  const compareId = compareEnabled ? (compareRunId ?? lastHealthy?.id) : undefined;
  // `readyData`: the comparison is optional (no diff while unknown).
  const compareRun = readyData(
    healthCheckClient.getRunById.useGatedQuery(
      { runId: compareId ?? "" },
      { enabled: !!compareId },
    ),
  ) ?? undefined;
  const compareCaptures = readyData(
    healthCheckClient.getRunCaptures.useGatedQuery(
      { runId: compareId ?? "" },
      { enabled: !!compareId },
    ),
  ) ?? undefined;

  const envelope = useRunEnvelope({ run, captures, collectors, environmentName: envName(run?.environmentId) });
  const compareEnvelope = useRunEnvelope({
    run: compareId ? compareRun : undefined,
    captures: compareCaptures,
    collectors,
    environmentName: envName(compareRun?.environmentId),
  });
  const viewerKinds = useMemo(
    () => viewerKindsForRun({ result: run?.result, collectors }),
    [run, collectors],
  );
  const shown = rerun ?? envelope;
  const renderCustomView = useCollectorCustomView({ result: shown, viewerKinds });

  // Run again: re-run the saved check once (nothing is stored) from the
  // run's own location and environment.
  // `readyData`: "Run again" only shows once the configuration is in hand.
  const configuration = readyData(
    healthCheckClient.getConfiguration.useGatedQuery(
      { id: run?.configurationId ?? "" },
      { enabled: !!run },
    ),
  );
  const testNow = healthCheckClient.testNow.useGatedMutation({
    onSuccess: (result) => setRerun(result),
  });
  const canRunAgain = !!configuration && testNow.allowed;

  if (runRead.state === "loading") {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="flex items-center gap-3">
          <Skeleton className="h-6 w-24 rounded-sm" />
          <Skeleton variant="text" className="w-48" />
        </div>
        <Skeleton variant="card" />
        <Skeleton variant="chart" />
      </div>
    );
  }

  if (runRead.state === "error") {
    return (
      <QueryErrorState
        error={runRead.error}
        onRetry={() => void runRead.refetch()}
        resource="run"
      />
    );
  }

  if (run === undefined || envelope === undefined) {
    return (
      <EmptyState
        icon={<SearchX className="h-10 w-10" />}
        title="Run not found"
        description="This run is no longer available. Raw runs are kept for a limited retention window; older history lives on as aggregates."
      />
    );
  }

  const compareLabel = rerun
    ? `this run (${formatters.dateTimeSeconds(run.timestamp)})`
    : compareRunId
      ? "the marked run"
      : "the last good run";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">
          {rerun ? "Run again result" : formatters.dateTimeSeconds(run.timestamp)}
        </span>
        {/* Cross-plugin per-run actions (e.g. tracestream's "View trace" jump).
            Fillers self-hide when the run carries nothing for them. */}
        <ExtensionSlot slot={RunDetailExtrasSlot} context={{ run }} />
        <div className="ml-auto flex items-center gap-1">
          {rerun && (
            <Button variant="ghost" size="sm" onClick={() => setRerun(undefined)}>
              Back to stored run
            </Button>
          )}
          {!rerun && (compareRunId || lastHealthy) && (
            <Button
              variant={compareEnabled ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setCompareEnabled(!compareEnabled)}
            >
              <GitCompare className="mr-1 h-3.5 w-3.5" aria-hidden />
              {compareEnabled
                ? "Hide comparison"
                : compareRunId
                  ? "Compare with marked run"
                  : "Compare with last good run"}
            </Button>
          )}
          {prevNext && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={prevNext.onPrev}
                disabled={prevNext.onPrev === undefined}
                aria-label="Newer run"
              >
                <ChevronUp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={prevNext.onNext}
                disabled={prevNext.onNext === undefined}
                aria-label="Older run"
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
            </>
          )}
          {onDismiss && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onDismiss}
              aria-label="Dismiss run detail"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <ResultViewer
        result={shown ?? envelope}
        {...(rerun
          ? { compareTo: envelope, compareLabel }
          : compareEnvelope
            ? { compareTo: compareEnvelope, compareLabel }
            : {})}
        {...(renderCustomView ? { renderCustomView } : {})}
        {...(canRunAgain
          ? {
              onRunAgain: () =>
                testNow.mutate({
                  strategyId: configuration.strategyId,
                  config: configuration.config,
                  ...(configuration.collectors ? { collectors: configuration.collectors } : {}),
                  existingConfigurationId: configuration.id,
                  systemId: run.systemId,
                  ...(run.environmentId ? { environmentId: run.environmentId } : {}),
                  ...(run.sourceId ? { satelliteId: run.sourceId } : {}),
                }),
              pending: testNow.isPending,
            }
          : {})}
      />
      {testNow.error && (
        <FormError>{userFacingErrorText({ error: testNow.error, fallback: "The check could not run again." })}</FormError>
      )}

    </div>
  );
};
