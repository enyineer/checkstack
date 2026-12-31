import { z } from "zod";
import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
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
  createTraceStreamSubject,
  traceErrorSpikeProblem,
  tracestreamAlertType,
  tracestreamProblemCollapseKey,
  tracestreamRoutes,
  type ImportantEvent,
} from "@checkstack/tracestream-common";
import type { ImportantEventRecorder } from "./events/recorder";
import * as schema from "./schema";
import { traceSpikeProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof traceErrorSpikeProblem>;
type Evidence = ProblemEvidenceOf<typeof traceErrorSpikeProblem>;

/** The detail `evaluateErrorSpike` writes on an `error_spike` important event. */
const ErrorSpikeDetailSchema = z.object({
  errorSpanCount: z.number(),
  threshold: z.number(),
  trailingAvgPerMinute: z.number(),
  minuteStart: z.string(),
});

/**
 * The `bad` report for one recorded error-spike event, or null when the event
 * is not an error spike (or its detail is unreadable). Deduped by stream and
 * spiking minute, so a redelivered spike applies once.
 */
export function traceSpikeProblemReport({
  event,
  stream,
  systemIds,
}: {
  event: Pick<ImportantEvent, "streamId" | "type" | "detail" | "ts">;
  stream: { name: string; environmentId: string | null };
  /** The systems the stream is linked to (named as places to look). */
  systemIds: readonly string[];
}): ProblemReportInput<Key, Evidence> | null {
  if (event.type !== "error_spike") return null;
  const detail = ErrorSpikeDetailSchema.safeParse(event.detail);
  if (!detail.success) return null;
  const { errorSpanCount, threshold } = detail.data;
  return {
    key: { streamId: event.streamId, environmentId: stream.environmentId },
    condition: "bad",
    severity: "warning",
    title: `Error spike in trace stream ${stream.name}`,
    summary:
      `Trace stream **${stream.name}** recorded ${errorSpanCount} failed steps in one minute ` +
      `(usual bar: ${threshold}).`,
    evidence: { streamName: stream.name, ...detail.data },
    story: traceSpikeProblemStory({
      streamId: event.streamId,
      streamName: stream.name,
      errorSpanCount,
      threshold,
      trailingAvgPerMinute: detail.data.trailingAvgPerMinute,
      systemIds,
    }),
    observedAt: event.ts,
    sourceEventId: `${event.streamId}:${detail.data.minuteStart}`,
  };
}

/** Wrap the recorder so every recorded error spike also reports its problem. */
export function withSpikeProblems({
  recorder,
  onSpike,
}: {
  recorder: ImportantEventRecorder;
  onSpike: (event: ImportantEvent) => Promise<void>;
}): ImportantEventRecorder {
  return {
    async record(input) {
      const event = await recorder.record(input);
      if (event.type === "error_spike") await onSpike(event);
      return event;
    },
  };
}

/** The stream's name and environment, or null when it is gone. */
export async function loadTraceStream({
  db,
  streamId,
}: {
  db: SafeDatabase<typeof schema>;
  streamId: string;
}): Promise<{ name: string; environmentId: string | null } | null> {
  const [row] = await db
    .select({ name: schema.traceStreams.name, environmentId: schema.traceStreams.environmentId })
    .from(schema.traceStreams)
    .where(eq(schema.traceStreams.id, streamId))
    .limit(1);
  return row ?? null;
}

/** The systems a stream is linked to (whose followers hear about its problems). */
export async function linkedSystemIds({
  db,
  streamId,
}: {
  db: SafeDatabase<typeof schema>;
  streamId: string;
}): Promise<string[]> {
  const rows = await db
    .select({ systemId: schema.traceStreamSystemLinks.systemId })
    .from(schema.traceStreamSystemLinks)
    .where(eq(schema.traceStreamSystemLinks.streamId, streamId));
  return rows.map((row) => row.systemId);
}

/**
 * The `notifyFollowers` input for one problem message: followers of the
 * systems the stream is linked to. Null when it links to no system.
 */
export function buildTraceSpikeDispatch({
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
    ? `Recovered: error spike in trace stream ${streamName}`
    : message === "flapping"
      ? `Error spikes keep coming back in trace stream ${streamName}`
      : message === "still-open"
        ? `Still spiking: trace stream ${streamName}`
        : problem.title;
  const body = recovered
    ? `No error spike in trace stream **${streamName}** for 15 minutes.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : (problem.summary ?? title);
  return {
    alertTypeId: tracestreamAlertType.id,
    stage: problemMessageStage({ message }),
    about: systemIds.map((systemId) => tracestreamAlertType.about(catalogSystemTarget, systemId)),
    ...(problem.environmentId ? { originEnvironmentId: problem.environmentId } : {}),
    subjects: [
      createTraceStreamSubject({
        id: problem.key.streamId,
        name: streamName,
        url: resolveRoute(tracestreamRoutes.routes.detail, { streamId: problem.key.streamId }),
      }),
    ],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: tracestreamProblemCollapseKey(problem.key.streamId, problem.environmentId ?? "all"),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
  };
}
