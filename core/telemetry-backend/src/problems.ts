import type {
  ProblemKindHandle,
  ProblemNotifyContext,
} from "@checkstack/problems-backend-api";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  TELEMETRY_SOURCE_FAILING_THRESHOLD,
  createTelemetrySourceSubject,
  telemetrySourceCollapseKey,
  telemetrySourceHealthAlertType,
  telemetrySourceTarget,
  type telemetrySourceFailingProblem,
} from "@checkstack/telemetry-common";
import { telemetrySourceProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof telemetrySourceFailingProblem>;
type Evidence = ProblemEvidenceOf<typeof telemetrySourceFailingProblem>;

/** Max chars of the last error kept in the evidence. */
const MAX_EVIDENCE_ERROR_CHARS = 500;

/**
 * A run-health edge of one source, from the ONE place every run path records
 * its bookkeeping (pull runner, listeners, derive, satellite-run pulls).
 */
export type TelemetrySourceHealthEvent =
  | { sourceId: string; condition: "failing"; consecutiveFailures: number; error: string }
  | { sourceId: string; condition: "recovered" };

export type TelemetrySourceHealthReporter = (event: TelemetrySourceHealthEvent) => Promise<void>;

/** What the reporter needs to know about a source to word its problem. */
export interface TelemetrySourceProblemRow {
  id: string;
  name: string;
  sourceTypeId: string;
  /** The source type's display name, or null when the plugin that defined it is gone. */
  sourceTypeName: string | null;
  intervalSeconds: number | null;
}

/**
 * Turn source-health edges into "Telemetry source failing" reports: `bad` on
 * every failure from the {@link TELEMETRY_SOURCE_FAILING_THRESHOLD}th in a row,
 * `clear` on the first success after failures. The recovery time is the
 * source's pull interval when it has one (one sync interval of quiet).
 * Best-effort: a failed report is logged by the caller, never fails a run.
 */
export function createTelemetrySourceProblemReporter({
  handle,
  loadSource,
  now = () => new Date(),
}: {
  handle: Pick<ProblemKindHandle<Key, Evidence>, "report">;
  loadSource: (sourceId: string) => Promise<TelemetrySourceProblemRow | null>;
  now?: () => Date;
}): TelemetrySourceHealthReporter {
  return async (event) => {
    if (
      event.condition === "failing" &&
      event.consecutiveFailures < TELEMETRY_SOURCE_FAILING_THRESHOLD
    ) {
      return;
    }
    const source = await loadSource(event.sourceId);
    if (!source) return;
    const failing = event.condition === "failing";
    const lastError = failing
      ? event.error.length > MAX_EVIDENCE_ERROR_CHARS
        ? `${event.error.slice(0, MAX_EVIDENCE_ERROR_CHARS)}…`
        : event.error
      : null;
    await handle.report({
      key: { sourceId: source.id },
      condition: failing ? "bad" : "clear",
      severity: "error",
      title: `Telemetry source failing: ${source.name}`,
      summary:
        `Telemetry source **${source.name}** failed ` +
        `${failing ? event.consecutiveFailures : "several"} runs in a row, so no data comes in from it.` +
        (lastError ? `\n\nLast error: ${lastError}` : ""),
      evidence: {
        sourceName: source.name,
        sourceTypeId: source.sourceTypeId,
        consecutiveFailures: failing ? event.consecutiveFailures : 0,
        lastError,
      },
      story: telemetrySourceProblemStory({
        sourceId: source.id,
        sourceName: source.name,
        sourceTypeName: source.sourceTypeName,
        failing,
        consecutiveFailures: failing ? event.consecutiveFailures : 0,
        lastError,
      }),
      observedAt: now(),
      ...(source.intervalSeconds && source.intervalSeconds > 0
        ? { recoveryMs: source.intervalSeconds * 1000 }
        : {}),
    });
  };
}

/** The `notifyFollowers` input for one "Telemetry source failing" message. */
export function buildTelemetrySourceProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds } = context;
  const name = problem.evidenceLatest.sourceName;
  const recovered = message === "recovered";
  const title = recovered
    ? `Telemetry source recovered: ${name}`
    : message === "flapping"
      ? `Telemetry source flapping: ${name}`
      : message === "still-open"
        ? `Telemetry source still failing: ${name}`
        : problem.title;
  const body = recovered
    ? `Telemetry source **${name}** is running successfully again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `Telemetry source **${name}** started failing again shortly after it recovered. ` +
        "You will hear once it keeps working."
      : (problem.summary ?? `Telemetry source **${name}** is failing.`);
  return {
    alertTypeId: telemetrySourceHealthAlertType.id,
    stage: problemMessageStage({ message }),
    about: [telemetrySourceHealthAlertType.about(telemetrySourceTarget, problem.key.sourceId)],
    subjects: [createTelemetrySourceSubject({ id: problem.key.sourceId, name })],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: telemetrySourceCollapseKey(problem.key.sourceId),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
