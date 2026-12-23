import { resolveRoute } from "@checkstack/common";
import React from "react";
import { describeRunSubject, describeStepKind, describeStepPath } from "./run-labels";
import { useAutomationCrumbLabel } from "./automation-crumb";
import { useRunNames } from "./use-run-names";
import { Link, useParams } from "react-router";
import {
  Bug,
  CheckCircle2,
  CircleDot,
  XCircle,
  Clock,
  Hourglass,
  StopCircle,
} from "lucide-react";
import {
  isObjectMissing,
  usePluginClient,
  readyData,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  automationRoutes,
  AutomationApi,
} from "@checkstack/automation-common";
import type { StepStatus, RunStatus } from "@checkstack/automation-common";
import {
  NotFound,
  PageLayout,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Button,
  LoadingSpinner,
  ResultValue,
  Alert,
  AlertTitle,
  AlertDescription,
  cn,
  QueryBoundary,
  DefinitionName,
  IdText,
  DateTimeText,
  Disclosure,
  FormError,
  Panel,
} from "@checkstack/ui";
import { runPageStatus } from "./run-status-pill";
import { runElapsed } from "./run-duration";
import { RunExplanationCard } from "../components/RunExplanationCard";
import { debugInEditorHref } from "../editor/example-data.logic";

/**
 * Poll interval for a live (`running`/`waiting`) run. Polling stops the moment
 * the run reaches a terminal status, so a finished run makes no further calls.
 */
const RUN_POLL_INTERVAL_MS = 2000;

const STEP_STATUS_ICON: Record<StepStatus, React.ComponentType<{ className?: string }>> = {
  pending: Clock,
  running: CircleDot,
  success: CheckCircle2,
  failed: XCircle,
  skipped: StopCircle,
  waiting: Hourglass,
};

// Step status icons carry the signal via shape + the status triad hue (never
// hue alone): terminal outcomes map to the colorblind-safe status colors, while
// in-flight/neutral lifecycle states stay muted/primary.
const STEP_STATUS_COLOR: Record<StepStatus, string> = {
  pending: "text-muted-foreground",
  running: "text-primary",
  success: "text-status-up-text",
  failed: "text-status-down-text",
  skipped: "text-muted-foreground",
  waiting: "text-status-degraded-text",
};

// Left status-accent for each step, mirroring STEP_STATUS_COLOR's tone intent
// so a failed/waiting step reads down the timeline's left edge by position +
// hue, not the icon alone. Neutral lifecycle states stay muted. Spelled out as
// full literal strings so Tailwind's JIT keeps them.
const STEP_STATUS_ACCENT: Record<StepStatus, string> = {
  pending: "bg-muted-foreground/40",
  running: "bg-primary",
  success: "bg-status-ok",
  failed: "bg-status-down",
  skipped: "bg-muted-foreground/40",
  waiting: "bg-status-warn",
};

/**
 * Drill into a single automation run. Layout:
 *
 *   - Header (status, trigger event, started/finished).
 *   - If the run failed, surface the `errorMessage` as an Alert at the top.
 *   - Step timeline — one row per `AutomationRunStep` with status icon,
 *     action kind, attempts, and the action's `errorMessage` inline when
 *     it failed. The result payload (typically the artifact data) is shown
 *     as a collapsible value tree beneath the row when present.
 *   - Trigger payload as a value tree (`ResultValue`).
 *   - Artifacts panel listing every `AutomationArtifact` the run produced,
 *     keyed by `artifactType`.
 */
const RunDetailContent: React.FC = () => {
  const { automationId, runId } = useParams<{
    automationId: string;
    runId: string;
  }>();
  const client = usePluginClient(AutomationApi);
  const names = useRunNames();
  const accessApi = useApi(accessApiRef);
  // The same gate as the route (`getRun` on the owning automation): a team
  // grant on the automation opens it, not only the global read rule.
  const { allowed, loading: accessLoading } = accessApi.useProcedureAccess(
    AutomationApi.contract.getRun,
    { id: runId ?? "", automationId: automationId ?? "" },
  );

  const query = client.getRun.useGatedQuery(
    { id: runId ?? "", automationId: automationId ?? "" },
    {
      enabled: Boolean(runId) && Boolean(automationId),
      // Live runs only: poll every 2s while the run is `running`/`waiting` so a
      // user watching an execution sees steps progress without a manual reload.
      // Returning `false` on a terminal status stops the polling entirely.
      refetchInterval: (query) => {
        const status = query.state.data?.run.status;
        return status === "running" || status === "waiting"
          ? RUN_POLL_INTERVAL_MS
          : false;
      },
    },
  );

  // The crumb and title name the automation instead of the generic "Automation".
  const automation = readyData(
    client.getAutomation.useGatedQuery(
      { id: automationId ?? "" },
      // Dropped on unmount: the editor seeds its form from this same cache key once.
      { enabled: Boolean(automationId), gcTime: 0 },
    ),
  );
  useAutomationCrumbLabel({ name: automation?.name });

  // Header and actions only; the body renders inside the QueryBoundary.
  const loaded = readyData(query);
  const isLive =
    loaded?.run.status === "running" || loaded?.run.status === "waiting";

  // Fuse the cancel gate onto the mutation: `cancelRun` is `parent`d on the
  // owning automation (MANAGE), so the verdict derives from THIS page's
  // `automationId` - a team-scoped manager (grant on this automation, no global
  // rule) can cancel their own run, which a bare `useAccess(manage)` on the
  // global rule would wrongly hide.
  const cancelMutation = client.cancelRun.useGatedMutation({
    gateInput: automationId ? { automationId } : undefined,
  });

  // "Debug in editor" is offered to whoever may EDIT this automation: the same
  // per-instance gate the editor's save uses (`updateAutomation` on this id),
  // so a team-scoped editor sees it and a read-only viewer does not.
  const { allowed: canEdit } = accessApi.useProcedureAccess(
    AutomationApi.contract.updateAutomation,
    automationId ? { id: automationId } : undefined,
  );

  const notFound = (
    <NotFound
      subject="run"
      backTo={
        automationId
          ? { label: "runs", to: resolveRoute(automationRoutes.routes.runs, { automationId }) }
          : { label: "automations", to: resolveRoute(automationRoutes.routes.list) }
      }
    />
  );
  if (!automationId || !runId) {
    return notFound;
  }

  if (isObjectMissing(query)) return notFound;

  return (
    <PageLayout
      title={automation?.name ? `Run of ${automation.name}` : "Run"}
      status={loaded ? runPageStatus({ status: loaded.run.status }) : undefined}
      subtitle={
        loaded
          ? describeRunHeadline({
              triggerName: loaded.run.triggerEventId
                ? names.triggerName(loaded.run.triggerEventId)
                : undefined,
              subject: describeRunSubject({
                payload: loaded.run.triggerPayload,
                contextKey: loaded.run.contextKey,
              }),
            })
          : undefined
      }
      loading={accessLoading}
      allowed={allowed}
      actions={
        <div className="flex items-center gap-2">
          {isLive && (
            <span className="flex items-center gap-1.5 text-xs font-medium text-primary">
              <CircleDot className="h-3.5 w-3.5" />
              Live
            </span>
          )}
          {canEdit && (
            <Button asChild variant="secondary" size="sm">
              <Link
                to={debugInEditorHref({ automationId, runId })}
                title="Open the editor with this run's data in every test tool"
              >
                <Bug className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Debug in editor
              </Link>
            </Button>
          )}
          {cancelMutation.allowed && isLive && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() =>
                  cancelMutation.mutate({ id: runId, automationId })
                }
                disabled={cancelMutation.isPending}
              >
                Cancel run
              </Button>
            )}
        </div>
      }
    >
      <QueryBoundary query={query} resource="this run" loading={<LoadingSpinner />}>
        {(data) => (
        <div className="flex flex-col gap-4">
          <RunHeader run={data.run} />

          {data.run.errorMessage && (
            <Alert variant="error">
              <AlertTitle>Run failed</AlertTitle>
              <AlertDescription
                className="line-clamp-3 whitespace-pre-wrap font-mono text-xs"
                title={data.run.errorMessage}
              >
                {data.run.errorMessage}
              </AlertDescription>
            </Alert>
          )}

          <RunExplanationCard
            automationId={automationId}
            runId={runId}
            runStatus={data.run.status}
          />

          <Card>
            <CardHeader className="border-b">
              <CardTitle className="text-base">Steps</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-3">
              {data.steps.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">
                  No steps recorded.
                </p>
              ) : (
                data.steps.map((step) => (
                  <StepRow key={step.id} step={step} actionName={names.actionName} />
                ))
              )}
            </CardContent>
          </Card>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b">
                <CardTitle className="text-base">Event data</CardTitle>
              </CardHeader>
              <CardContent className="min-w-0 overflow-x-auto p-3">
                <ResultValue value={data.run.triggerPayload} label="Event data" hideLabel />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="border-b">
                <CardTitle className="text-base">
                  Artifacts ({data.artifacts.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-3">
                {data.artifacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground italic">
                    This run produced no artifacts.
                  </p>
                ) : (
                  data.artifacts.map((artifact) => (
                    <Panel key={artifact.id} tone="inset" padding="none">
                      <Disclosure
                        variant="row"
                        label={
                          <Badge variant="outline">
                            <DefinitionName
                              namespace="artifactType"
                              id={artifact.artifactType}
                            />
                          </Badge>
                        }
                        trailing={
                          artifact.actionId ? (
                            // id-display: the author-chosen step id (user-authored), not a plugin definition id
                            <IdText value={artifact.actionId} className="text-muted-foreground" />
                          ) : undefined
                        }
                      >
                        <ResultValue
                          value={artifact.data}
                          label={artifact.artifactType}
                          hideLabel
                          className="m-2"
                        />
                      </Disclosure>
                    </Panel>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

const RunHeader: React.FC<{
  run: { status: RunStatus; startedAt: Date; finishedAt?: Date };
}> = ({ run }) => {
  const duration = runElapsed({ startedAt: run.startedAt, finishedAt: run.finishedAt });

  return (
    <Card className="relative overflow-hidden p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-3xl font-bold leading-none tabular-nums text-foreground">
            {duration}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">duration</p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-0.5 text-xs text-muted-foreground">
        <span>
          Started{" "}
          <DateTimeText value={run.startedAt} />
        </span>
        {run.finishedAt && (
          <span>
            Finished{" "}
            <DateTimeText value={run.finishedAt} />
          </span>
        )}
      </div>
    </Card>
  );
};

const StepRow: React.FC<{
  actionName: (actionId: string) => string;
  step: {
    id: string;
    actionPath: string;
    actionKind: string;
    providerActionId: string | null;
    actionId: string | null;
    status: StepStatus;
    attempts: number;
    errorMessage?: string;
    resultPayload?: Record<string, unknown>;
  };
}> = ({ step, actionName }) => {
  const Icon = STEP_STATUS_ICON[step.status];
  const colorClass = STEP_STATUS_COLOR[step.status];
  const accentClass = STEP_STATUS_ACCENT[step.status];

  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-surface">
      {/* Step status accent: failed/waiting read down the left edge by hue. */}
      <span
        className={cn("absolute inset-y-0 left-0 w-1", accentClass)}
        aria-hidden
      />
      <div className="flex items-start gap-2 p-2 pl-4">
        <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", colorClass)} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-xs font-medium" title={step.actionPath}>
              {step.providerActionId
                ? actionName(step.providerActionId)
                : describeStepKind({ kind: step.actionKind })}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {describeStepPath(step.actionPath)}
            </span>
            {step.attempts > 1 && (
              <span className="text-[10px] text-muted-foreground">
                {step.attempts} attempts
              </span>
            )}
          </div>
          {step.errorMessage && (
            <FormError className="mt-1 whitespace-pre-wrap font-mono text-xs">
              {step.errorMessage}
            </FormError>
          )}
        </div>
      </div>
      {step.resultPayload && Object.keys(step.resultPayload).length > 0 && (
        <Disclosure
          label="Result payload"
          className="border-t border-border/70 px-2 py-1 pl-4 text-muted-foreground"
        >
          <ResultValue value={step.resultPayload} label="Result payload" hideLabel className="m-2" />
        </Disclosure>
      )}
    </div>
  );
};

export const RunDetailPage = wrapInSuspense(RunDetailContent);

/** "Triggered by Jira Issue Lifecycle · OPS-1 · closed" (or "Manual run"). */
function describeRunHeadline({
  triggerName,
  subject,
}: {
  triggerName: string | undefined;
  subject: string | undefined;
}): string {
  const head = triggerName ? `Triggered by ${triggerName}` : "Manual run";
  return subject ? `${head} · ${subject}` : head;
}
