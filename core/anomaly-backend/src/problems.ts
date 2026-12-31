import type { Logger } from "@checkstack/common";
import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
  type CatalogApi,
} from "@checkstack/catalog-common";
import { resolveRoute, type InferClient } from "@checkstack/common";
import {
  anomalyAlertType,
  anomalyCollapseKey,
  anomalyDirectionWord,
  anomalyFieldPhrase,
  describeAnomalyReading,
  parseFieldPath,
  type metricAnomalyProblem,
} from "@checkstack/anomaly-common";
import type {
  ProblemKindHandle,
  ProblemNotifyContext,
  ProblemReportInput,
} from "@checkstack/problems-backend-api";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";
import { problemMessageStage, problemReference } from "@checkstack/problems-common";
import { anomalyProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof metricAnomalyProblem>;
type Evidence = ProblemEvidenceOf<typeof metricAnomalyProblem>;

/** What the detectors need of the "Metric anomaly" problem handle. */
export type AnomalyProblems = Pick<
  ProblemKindHandle<Key, Evidence>,
  "report" | "closeActive" | "deleteForSubject"
>;

/** What reporting an edge needs of it. */
type AnomalyProblemReporter = Pick<AnomalyProblems, "report" | "closeActive">;

/**
 * The anomaly edges the detectors report:
 * - `confirmed` / `drift_confirmed`: the anomaly is confirmed (opens the problem);
 * - `recovered` / `drift_recovered`: the metric is back to normal (clears it);
 * - `suppressed` / `unsuppressed`: a person accepted the new level (clears it),
 *   or the metric moved again after that (opens it again);
 * - `unwatched`: detection was turned off for the metric (closes it at once:
 *   nobody saw it recover, so the next anomaly is a new problem).
 */
export type AnomalyProblemEdge =
  | "confirmed"
  | "recovered"
  | "drift_confirmed"
  | "drift_recovered"
  | "suppressed"
  | "unsuppressed"
  | "unwatched";

function formatValue(value: string | boolean | number): string {
  return typeof value === "number" ? value.toFixed(2) : String(value);
}

/** The report for one anomaly edge. Pure. */
export function anomalyProblemReport({
  edge,
  anomalyKind,
  systemId,
  systemName,
  environmentId,
  configurationId,
  fieldPath,
  observedValue,
  baselineMean,
  projectedChange,
  startedAt,
  observedAt,
}: {
  edge: AnomalyProblemEdge;
  anomalyKind: "spike" | "drift";
  systemId: string;
  systemName: string;
  environmentId: string | null;
  configurationId: string;
  fieldPath: string;
  observedValue: string | boolean | number;
  baselineMean: number;
  projectedChange?: number | null;
  startedAt: Date;
  observedAt: Date;
}): ProblemReportInput<Key, Evidence> {
  const bad = edge === "confirmed" || edge === "drift_confirmed" || edge === "unsuppressed";
  const obs = formatValue(observedValue);
  const drift = anomalyKind === "drift";
  // Display text speaks in the metric's human label; the stored key keeps the raw path.
  const { label } = parseFieldPath(fieldPath);
  const phrase = anomalyFieldPhrase({
    fieldPath,
    kind: anomalyKind,
    direction: anomalyDirectionWord({ observed: observedValue, baseline: baselineMean }),
  });
  const observation = describeAnomalyReading({
    fieldPath,
    observedValue,
    baselineValue: baselineMean,
  });
  const projection =
    projectedChange === undefined || projectedChange === null
      ? ""
      : ` Expected change if it goes on like this: ${projectedChange >= 0 ? "+" : ""}${projectedChange.toFixed(2)}.`;
  return {
    key: { systemId, environmentId, configurationId, fieldPath, anomalyKind },
    condition: bad ? "bad" : "clear",
    severity: "warning",
    title: `${phrase} on ${systemName}`,
    summary: drift
      ? `**${label}** is drifting (${observation}).${projection}`
      : `**${label}** left its normal range (${observation}).`,
    evidence: {
      systemName,
      fieldPath,
      anomalyKind,
      observedValue: obs,
      baselineMean,
      projectedChange: projectedChange ?? null,
      startedAt: startedAt.toISOString(),
    },
    story: anomalyProblemStory({
      anomalyKind,
      systemId,
      systemName,
      fieldPath,
      observedValue,
      baselineMean,
      projectedChange: projectedChange ?? null,
      outcome: bad
        ? "bad"
        : edge === "suppressed"
          ? "accepted"
          : edge === "unwatched"
            ? "unwatched"
            : "recovered",
    }),
    observedAt,
  };
}

/**
 * Report one anomaly edge to its problem and say whether that worked. It never
 * throws: a lost report must not fail the detector run.
 */
export async function reportAnomalyProblem({
  problems,
  catalogClient,
  logger,
  ...input
}: Omit<Parameters<typeof anomalyProblemReport>[0], "systemName" | "observedAt"> & {
  problems: AnomalyProblemReporter;
  catalogClient: Pick<InferClient<typeof CatalogApi>, "getSystem">;
  logger: Logger;
}): Promise<boolean> {
  try {
    const system = await catalogClient.getSystem({ systemId: input.systemId });
    const report = anomalyProblemReport({
      ...input,
      // A system that is gone has no name; never put its id in the story.
      systemName: system?.name ?? "Unknown system",
      observedAt: new Date(),
    });
    await (input.edge === "unwatched"
      ? problems.closeActive({
          key: report.key,
          reason: "No longer watched: anomaly detection was turned off",
          story: report.story,
        })
      : problems.report(report));
    return true;
  } catch (error) {
    logger.warn(
      `Failed to report anomaly ${input.edge} for ${input.systemId} (${input.fieldPath})`,
      error,
    );
    return false;
  }
}

/**
 * The `notifyFollowers` input for one "Metric anomaly" message: the anomaly
 * alert type about the system, minus the people who muted anomaly
 * notifications for this system or field.
 */
export function buildAnomalyProblemDispatch({
  context,
  mutedUserIds,
  watched = true,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
  mutedUserIds: readonly string[];
  /** False when detection is off by now: then nobody knows if the metric is normal. */
  watched?: boolean;
}) {
  const { message, problem, idempotencyKey, flapSummary } = context;
  const { systemId, environmentId, fieldPath } = problem.key;
  const { label } = parseFieldPath(fieldPath);
  const { systemName } = problem.evidenceLatest;
  const drift = problem.key.anomalyKind === "drift";
  const noun = drift ? "Slow change" : "Anomaly";
  const recovered = message === "recovered";
  const title =
    message === "recovered"
      ? `${noun} ${watched ? "recovered" : "closed"}: ${systemName}`
      : message === "flapping"
        ? `${noun} keeps coming back: ${systemName}`
        : message === "still-open"
          ? `${noun} still active: ${systemName}`
          : `${noun} detected: ${systemName}`;
  const body = recovered && !watched
    ? `Anomaly detection was turned off for **${label}**.`
    : recovered
    ? `**${label}** is back to normal.` + (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `**${label}** became unusual again shortly after it was back to normal. You get a message once it stays normal.`
      : (problem.summary ?? `**${label}** is unusual.`);
  const systemUrl = resolveRoute(catalogRoutes.routes.systemDetail, { systemId });
  return {
    alertTypeId: anomalyAlertType.id,
    stage: problemMessageStage({ message }),
    about: [anomalyAlertType.about(catalogSystemTarget, systemId)],
    excludeUserIds: [...mutedUserIds],
    ...(environmentId ? { originEnvironmentId: environmentId } : {}),
    title,
    body,
    importance: recovered ? ("info" as const) : ("warning" as const),
    action: { label: "View problem", url: problem.href },
    // Env-qualified so two failing environments of one (system, field) stay
    // independent cards; the env-less slice keeps the two-segment key.
    collapseKey:
      environmentId === null
        ? anomalyCollapseKey(systemId, fieldPath)
        : anomalyCollapseKey(systemId, fieldPath, environmentId),
    references: [problemReference({ problemId: problem.id })],
    subjects: [createSystemSubject({ id: systemId, name: systemName, url: systemUrl })],
    idempotencyKey,
  };
}

/**
 * Report a suppression change of a confirmed anomaly: suppressing clears its
 * problem (a person accepted the new level), un-suppressing opens it again.
 * Rows that are not confirmed anomalies have no problem and report nothing.
 */
export async function reportAnomalySuppressionChange({
  row,
  suppressed,
  problems,
  catalogClient,
  logger,
}: {
  row: {
    systemId: string;
    environmentId: string | null;
    configurationId: string;
    fieldPath: string;
    kind: "spike" | "drift";
    state: string;
    observedValue: string;
    baselineValue: number | null;
    startedAt: Date;
  };
  suppressed: boolean;
  problems: AnomalyProblemReporter;
  catalogClient: Pick<InferClient<typeof CatalogApi>, "getSystem">;
  logger: Logger;
}): Promise<void> {
  if (row.state !== "anomaly") return;
  await reportAnomalyProblem({
    edge: suppressed ? "suppressed" : "unsuppressed",
    anomalyKind: row.kind,
    systemId: row.systemId,
    environmentId: row.environmentId,
    configurationId: row.configurationId,
    fieldPath: row.fieldPath,
    observedValue: row.observedValue,
    baselineMean: row.baselineValue ?? 0,
    startedAt: row.startedAt,
    problems,
    catalogClient,
    logger,
  });
}
