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
  createMetricStreamSubject,
  metricScrapeFailingProblem,
  metricstreamAlertType,
  metricstreamProblemCollapseKey,
  metricstreamRoutes,
} from "@checkstack/metricstream-common";
import type { ScrapeHealthEvent } from "./sources/prometheus/source-type";
import * as schema from "./schema";
import { scrapeProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof metricScrapeFailingProblem>;
type Evidence = ProblemEvidenceOf<typeof metricScrapeFailingProblem>;

/** Longest scrape error kept in the evidence. */
export const MAX_SCRAPE_ERROR_CHARS = 500;

/**
 * The report for one scrape-health edge: `bad` for a failure at or past the
 * threshold, `clear` for the first success after failures.
 */
export function scrapeProblemReport({
  event,
  stream,
  systemIds,
}: {
  event: ScrapeHealthEvent;
  stream: { name: string; environmentId: string | null };
  /** The systems the stream is linked to (named as places to look). */
  systemIds: readonly string[];
}): ProblemReportInput<Key, Evidence> {
  const failing = event.condition === "failing";
  const lastError = event.error === null ? null : event.error.slice(0, MAX_SCRAPE_ERROR_CHARS);
  return {
    key: {
      streamId: event.streamId,
      sourceId: event.sourceId,
      environmentId: stream.environmentId,
    },
    condition: failing ? "bad" : "clear",
    severity: "error",
    title: `Scrape target failing: ${event.sourceName} (metric stream ${stream.name})`,
    summary: failing
      ? `Scrape target **${event.sourceName}** failed ${event.consecutiveFailures} times in a row, ` +
        `so metric stream **${stream.name}** gets no data.`
      : undefined,
    evidence: {
      sourceId: event.sourceId,
      sourceName: event.sourceName,
      consecutiveFailures: event.consecutiveFailures,
      lastError,
    },
    story: scrapeProblemStory({
      streamId: event.streamId,
      streamName: stream.name,
      sourceId: event.sourceId,
      sourceName: event.sourceName,
      failing,
      consecutiveFailures: event.consecutiveFailures,
      lastError,
      systemIds,
    }),
    observedAt: event.at,
  };
}

/** The stream's name and environment, or null when it is gone. */
export async function loadMetricStream({
  db,
  streamId,
}: {
  db: SafeDatabase<typeof schema>;
  streamId: string;
}): Promise<{ name: string; environmentId: string | null } | null> {
  const [row] = await db
    .select({ name: schema.metricStreams.name, environmentId: schema.metricStreams.environmentId })
    .from(schema.metricStreams)
    .where(eq(schema.metricStreams.id, streamId))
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
    .select({ systemId: schema.metricStreamSystemLinks.systemId })
    .from(schema.metricStreamSystemLinks)
    .where(eq(schema.metricStreamSystemLinks.streamId, streamId));
  return rows.map((row) => row.systemId);
}

/**
 * The `notifyFollowers` input for one problem message: followers of the
 * systems the stream is linked to. Null when it links to no system.
 */
export function buildScrapeFailingDispatch({
  context,
  systemIds,
  streamName,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
  systemIds: readonly string[];
  streamName: string;
}) {
  if (systemIds.length === 0) return null;
  const { message, problem, idempotencyKey, flapSummary } = context;
  const { sourceName } = problem.evidenceLatest;
  const recovered = message === "recovered";
  const title = recovered
    ? `Recovered: scrape target ${sourceName} (metric stream ${streamName})`
    : message === "flapping"
      ? `Scrape target keeps failing: ${sourceName}`
      : message === "still-open"
        ? `Still failing: scrape target ${sourceName}`
        : problem.title;
  const body = recovered
    ? `Scrape target **${sourceName}** scrapes again.` + (flapSummary ? ` It ${flapSummary}.` : "")
    : (problem.summary ?? title);
  return {
    alertTypeId: metricstreamAlertType.id,
    stage: problemMessageStage({ message }),
    about: systemIds.map((systemId) => metricstreamAlertType.about(catalogSystemTarget, systemId)),
    ...(problem.environmentId ? { originEnvironmentId: problem.environmentId } : {}),
    subjects: [
      createMetricStreamSubject({
        id: problem.key.streamId,
        name: streamName,
        url: resolveRoute(metricstreamRoutes.routes.detail, { streamId: problem.key.streamId }),
      }),
    ],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: metricstreamProblemCollapseKey(problem.key.streamId, problem.key.sourceId),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
  };
}
