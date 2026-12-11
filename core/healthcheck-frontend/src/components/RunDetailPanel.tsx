import React, { useMemo, useState } from "react";
import { ExtensionSlot, usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  RunDetailExtrasSlot,
  runToResultEnvelope,
  type CollectorDto,
  type HealthCheckRun,
  type RunCaptures,
} from "@checkstack/healthcheck-common";
import type { ResultEnvelope } from "@checkstack/common";
import {
  Button,
  ErrorState,
  ResultViewer,
  Skeleton,
} from "@checkstack/ui";
import { format } from "date-fns";
import { ChevronDown, ChevronUp, GitCompare, SearchX, X } from "lucide-react";
import { SingleRunChartGrid } from "../auto-charts";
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
    if (!run) return undefined;
    return runToResultEnvelope({
      run: run.result,
      at: new Date(run.timestamp).toISOString(),
      location: { ...(run.sourceId ? { id: run.sourceId } : {}), label: run.sourceLabel ?? "Local" },
      ...(run.environmentId
        ? { environment: { id: run.environmentId, label: environmentName ?? run.environmentId } }
        : {}),
      collectors: collectorInfosForRun({ result: run.result, collectors }),
      ...(captures ? { captures } : {}),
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
  runId,
  strategyId,
  onDismiss,
  prevNext,
  compareRunId,
  loadedRuns,
  compareEnabled: compareEnabledProp,
  onCompareEnabledChange,
}) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const [localCompare, setLocalCompare] = useState(true);
  const compareEnabled = compareEnabledProp ?? localCompare;
  const setCompareEnabled = onCompareEnabledChange ?? setLocalCompare;
  const [rerun, setRerun] = useState<ResultEnvelope>();

  // Authorization happens server-side against the run's own
  // configuration/system; an aged-out or unauthorized run resolves to
  // undefined on a SUCCESSFUL query.
  const { data: run, isLoading } = healthCheckClient.getRunById.useQuery({ runId });
  const { data: captures } = healthCheckClient.getRunCaptures.useQuery({ runId });
  const { collectors } = useCollectors(strategyId ?? "");
  const { environmentLabels } = useEnvironmentLabels();
  const envName = (id: string | undefined) =>
    id ? environmentLabels.find((environment) => environment.id === id)?.name : undefined;

  const lastHealthy = useMemo(
    () => (run && run.status !== "healthy" && loadedRuns ? findLastHealthyRun({ runs: loadedRuns, run }) : undefined),
    [run, loadedRuns],
  );
  const compareId = compareEnabled ? (compareRunId ?? lastHealthy?.id) : undefined;
  const { data: compareRun } = healthCheckClient.getRunById.useQuery(
    { runId: compareId ?? "" },
    { enabled: !!compareId },
  );
  const { data: compareCaptures } = healthCheckClient.getRunCaptures.useQuery(
    { runId: compareId ?? "" },
    { enabled: !!compareId },
  );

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
  const { data: configuration } = healthCheckClient.getConfiguration.useQuery(
    { id: run?.configurationId ?? "" },
    { enabled: !!run },
  );
  const testNow = healthCheckClient.testNow.useGatedMutation({
    onSuccess: (result) => setRerun(result),
  });
  const canRunAgain = !!configuration && testNow.allowed;

  if (isLoading) {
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

  if (run === undefined || envelope === undefined) {
    return (
      <ErrorState
        icon={<SearchX className="h-10 w-10" />}
        title="Run not found"
        description="This run is no longer available. Raw runs are kept for a limited retention window; older history lives on as aggregates."
      />
    );
  }

  const compareLabel = rerun
    ? `this run (${format(new Date(run.timestamp), "PPpp")})`
    : compareRunId
      ? "the marked run"
      : "the last healthy run";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">
          {rerun ? "Run again result" : format(new Date(run.timestamp), "PPpp")}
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
              aria-pressed={compareEnabled}
              onClick={() => setCompareEnabled(!compareEnabled)}
            >
              <GitCompare className="mr-1 h-3.5 w-3.5" aria-hidden />
              {compareRunId ? "Compare with marked run" : "Compare with last healthy"}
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
              running: testNow.isPending,
            }
          : {})}
      />
      {testNow.error && (
        <p className="text-sm text-status-down-text" role="alert">
          Run again failed: {testNow.error.message}
        </p>
      )}

      {!rerun && strategyId && <SingleRunChartGrid strategyId={strategyId} result={run.result} />}
    </div>
  );
};
