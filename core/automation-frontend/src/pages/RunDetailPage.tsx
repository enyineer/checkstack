import { resolveRoute } from "@checkstack/common";
import React from "react";
import { describeStepPath, stepNote } from "./run-labels";
import { useAutomationCrumbLabel } from "./automation-crumb";
import { useRunNames } from "./use-run-names";
import { Link, useParams } from "react-router";
import {
  CheckCircle2,
  CircleDot,
  XCircle,
  Clock,
  Hourglass,
  StopCircle,
  Unlink,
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
  CONDITION_GATE_MESSAGE,
  describeStepKind,
  isRunOver,
  settleWaits,
  runHasStarted,
} from "@checkstack/automation-common";
import type { AutomationRunStep, StepStatus } from "@checkstack/automation-common";
import {
  NotFound,
  PageLayout,
  ActionIcon,
  EmptyState,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Button,
  ResultValue,
  cn,
  QueryBoundary,
  DefinitionName,
  DateTimeText,
  Disclosure,
  FormError,
  formatDate,
  Panel,
} from "@checkstack/ui";
import { runPageStatus } from "./run-status-pill";
import { runElapsed } from "./run-duration";
import { RunExplanationCard } from "../components/RunExplanationCard";
import { ArtifactDataView } from "../components/ArtifactDataView";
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
 * One run of an automation: its result and when it ran in the header, what
 * happened in plain words, then every step, the results it created and, closed,
 * the data it started with. A raw error is written once, under "Details" of the
 * explanation.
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
      refetchInterval: (data) => {
        const status = data?.run.status;
        return status !== undefined && !isRunOver(status)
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
  const isLive = loaded !== undefined && !isRunOver(loaded.run.status);

  // Fuse the cancel gate onto the mutation: `cancelRun` is `parent`d on the
  // owning automation (OPERATE), so the verdict derives from THIS page's
  // `automationId` - a team role on this automation is enough, which a bare
  // check of the global rule would wrongly hide.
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
    return (
      <PageLayout title="Run">
        <EmptyState
          icon={<Unlink className="h-8 w-8 text-muted-foreground" />}
          title="This link is not complete"
          description="Open the run from the list."
          actions={
            <Button asChild variant="secondary">
              <Link to={resolveRoute(automationRoutes.routes.list)}>Open automations</Link>
            </Button>
          }
        />
      </PageLayout>
    );
  }

  if (isObjectMissing(query)) return notFound;

  return (
    <PageLayout
      title={runTitle({ automation: automation?.name, startedAt: loaded?.run.startedAt })}
      status={loaded ? runPageStatus({ run: loaded.run }) : undefined}
      meta={
        loaded && (
          loaded.run.status === "pending" ? (
            <>
              Waiting since{" "}
              <DateTimeText value={loaded.run.startedAt} mode="datetime" />
            </>
          ) : runHasStarted(loaded.run) ? (
            <>
              Started <DateTimeText value={loaded.run.startedAt} mode="datetime" />, took{" "}
              {runElapsed(loaded.run)}
            </>
          ) : (
            <>
              Arrived <DateTimeText value={loaded.run.startedAt} mode="datetime" />, canceled
              before it started
            </>
          )
        )
      }
      loadingKind="detail"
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
                title="Opens the editor with the data of this run"
              >
                <ActionIcon kind="edit" className="mr-1.5 h-3.5 w-3.5" />
                Edit automation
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
      <QueryBoundary query={query} resource="this run" kind="detail">
        {(data) => (
        <div className="flex flex-col gap-4">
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
                  {data.run.status === "pending"
                    ? "This run has not started yet."
                    : runHasStarted(data.run)
                      ? "This run did nothing."
                      : "This run never started."}
                </p>
              ) : (
                settleWaits({ runStatus: data.run.status, steps: data.steps }).map((step) => (
                  <StepRow
                    key={step.id}
                    step={step}
                    runOver={isRunOver(data.run.status)}
                    actionName={names.actionName}
                  />
                ))
              )}
            </CardContent>
          </Card>

          {data.artifacts.length > 0 && (
            <Card>
              <CardHeader className="border-b">
                <CardTitle className="text-base">Results: things this run created</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-3">
                {data.artifacts.map((artifact) => (
                  <Panel key={artifact.id} surface="inset" padding="none">
                    <Disclosure
                      variant="row"
                      label={
                        <DefinitionName namespace="artifactType" id={artifact.artifactType} />
                      }
                    >
                      <div className="m-2">
                        <ArtifactDataView data={artifact.data} />
                      </div>
                    </Disclosure>
                  </Panel>
                ))}
              </CardContent>
            </Card>
          )}

          <Panel padding="none">
            <Disclosure variant="row" label="Details: the data this run started with">
              <div className="min-w-0 overflow-x-auto p-3">
                <ResultValue
                  value={data.run.triggerPayload}
                  label="The data this run started with"
                  hideLabel
                />
              </div>
            </Disclosure>
          </Panel>
        </div>
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

const StepRow: React.FC<{
  actionName: (actionId: string) => string;
  step: AutomationRunStep;
  runOver: boolean;
}> = ({ step, runOver, actionName }) => {
  // A condition that ended the run did its job: it is shown like a pause, not
  // like a failure.
  const shown: StepStatus = step.errorMessage === CONDITION_GATE_MESSAGE ? "waiting" : step.status;
  const Icon = shown === step.status ? STEP_STATUS_ICON[shown] : StopCircle;
  const colorClass = STEP_STATUS_COLOR[shown];
  const accentClass = STEP_STATUS_ACCENT[shown];
  const note = stepNote({ step, runOver });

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
            <span className="text-xs text-muted-foreground">
              {describeStepPath(step.actionPath)}
            </span>
            {step.attempts > 1 && (
              <span className="text-xs text-muted-foreground">
                {step.attempts} tries
              </span>
            )}
          </div>
          {note?.tone === "danger" && (
            <FormError live={false} className="mt-1 text-xs">
              {note.text}
            </FormError>
          )}
          {note && note.tone !== "danger" && (
            <p className="mt-1 text-xs text-muted-foreground">{note.text}</p>
          )}
        </div>
      </div>
      {step.resultPayload && Object.keys(step.resultPayload).length > 0 && (
        <Disclosure
          label="Details"
          className="border-t border-border/70 px-2 py-1 pl-4 text-muted-foreground"
        >
          <ResultValue value={step.resultPayload} label="What the step returned" hideLabel className="m-2" />
        </Disclosure>
      )}
    </div>
  );
};

export const RunDetailPage = wrapInSuspense(RunDetailContent);

/** "Jira issue for open incident, run on Dec 22". */
function runTitle({
  automation,
  startedAt,
}: {
  automation: string | undefined;
  startedAt: Date | undefined;
}): string {
  const run = startedAt ? `on ${formatDate(startedAt)}` : "";
  return automation ? `${automation}, run ${run}`.trim() : `Run ${run}`.trim();
}
