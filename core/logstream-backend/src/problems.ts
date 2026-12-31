import { z } from "zod";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import type { ProblemNotifyContext, ProblemReportInput } from "@checkstack/problems-backend-api";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  logErrorSpikeProblem,
  logstreamAlertType,
  logstreamProblemCollapseKey,
  logstreamRoutes,
  createLogStreamSubject,
  type ImportantEvent,
  type RecordImportantEventInput,
} from "@checkstack/logstream-common";
import type { ImportantEventRecorder } from "./events/recorder";
import { logSpikeProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof logErrorSpikeProblem>;
type Evidence = ProblemEvidenceOf<typeof logErrorSpikeProblem>;

/** The detail `detectSpike` writes on a `spike` important event. */
const SpikeDetailSchema = z.object({
  errorFatalCount: z.number(),
  threshold: z.number(),
  trailingAvgPerMinute: z.number(),
  minuteStart: z.string(),
});

/**
 * The `bad` report for one recorded spike event, or null when the event is
 * not a spike (or its detail is unreadable). The source event id is the
 * stream plus the spiking minute, so a redelivered spike applies once.
 */
export function logSpikeProblemReport({
  event,
  stream,
  linkedSystemIds,
}: {
  event: Pick<ImportantEvent, "streamId" | "type" | "detail" | "ts">;
  stream: { name: string; environmentId: string | null };
  /** The systems the stream is linked to (named as places to look). */
  linkedSystemIds: readonly string[];
}): ProblemReportInput<Key, Evidence> | null {
  if (event.type !== "spike") return null;
  const detail = SpikeDetailSchema.safeParse(event.detail);
  if (!detail.success) return null;
  const { errorFatalCount, threshold } = detail.data;
  return {
    key: { streamId: event.streamId, environmentId: stream.environmentId },
    condition: "bad",
    severity: "warning",
    title: `Error spike in log stream ${stream.name}`,
    summary:
      `Log stream **${stream.name}** logged ${errorFatalCount} error lines in one minute ` +
      `(usual bar: ${threshold}).`,
    evidence: { streamName: stream.name, ...detail.data },
    story: logSpikeProblemStory({
      streamId: event.streamId,
      streamName: stream.name,
      errorFatalCount,
      threshold,
      trailingAvgPerMinute: detail.data.trailingAvgPerMinute,
      linkedSystemIds,
    }),
    observedAt: event.ts,
    sourceEventId: `${event.streamId}:${detail.data.minuteStart}`,
  };
}

/**
 * Wrap the important-event recorder so every recorded spike also reports the
 * stream's "Log error spike" problem. Best-effort: a failed report is logged
 * by `onSpike`'s caller and never fails the ingest path.
 */
export function withSpikeProblems({
  recorder,
  onSpike,
}: {
  recorder: ImportantEventRecorder;
  onSpike: (event: ImportantEvent) => Promise<void>;
}): ImportantEventRecorder {
  return {
    async record(input: RecordImportantEventInput, options) {
      const event = await recorder.record(input, options);
      if (event.type === "spike") await onSpike(event);
      return event;
    },
  };
}

/**
 * The `notifyFollowers` input for one problem message: followers of the
 * systems the stream is linked to. Null when the stream links to no system
 * (nobody follows a bare stream; the problem is still listed).
 */
export function buildLogSpikeDispatch({
  context,
  systemIds,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
  systemIds: readonly string[];
}) {
  if (systemIds.length === 0) return null;
  const { message, problem, idempotencyKey, flapSummary } = context;
  const { streamName } = problem.evidenceLatest;
  const recovered = message === "recovered";
  const title = recovered
    ? `Recovered: error spike in log stream ${streamName}`
    : message === "flapping"
      ? `Error spikes keep coming back in log stream ${streamName}`
      : message === "still-open"
        ? `Still spiking: log stream ${streamName}`
        : problem.title;
  const body = recovered
    ? `No error spike in log stream **${streamName}** for 15 minutes.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : (problem.summary ?? title);
  return {
    alertTypeId: logstreamAlertType.id,
    stage: problemMessageStage({ message }),
    about: systemIds.map((systemId) => logstreamAlertType.about(catalogSystemTarget, systemId)),
    ...(problem.environmentId ? { originEnvironmentId: problem.environmentId } : {}),
    subjects: [
      createLogStreamSubject({
        id: problem.key.streamId,
        name: streamName,
        url: resolveRoute(logstreamRoutes.routes.detail, { streamId: problem.key.streamId }),
      }),
    ],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: logstreamProblemCollapseKey(
      problem.key.streamId,
      problem.environmentId ?? "all",
    ),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
  };
}
