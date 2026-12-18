import type {
  ProblemKindHandle,
  ProblemNotifyContext,
} from "@checkstack/problems-backend-api";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
} from "@checkstack/problems-common";
import {
  createQueueSubject,
  QUEUE_PLATFORM_SCOPE,
  queueLagAlertType,
  queueLagCollapseKey,
  queueTarget,
  type LagSeverity,
  type QueueLagThresholds,
  type queueLagProblem,
} from "@checkstack/queue-common";

type Key = ProblemKeyOf<typeof queueLagProblem>;
type Evidence = ProblemEvidenceOf<typeof queueLagProblem>;

/** Lag severity of a pending count under the thresholds. */
export function calculateLagSeverity({
  pending,
  thresholds,
}: {
  pending: number;
  thresholds: QueueLagThresholds;
}): LagSeverity {
  if (pending >= thresholds.criticalThreshold) return "critical";
  if (pending >= thresholds.warningThreshold) return "warning";
  return "none";
}

/**
 * One lag check: read the queue's pending count and thresholds, report the
 * "Queue lag" problem (`bad` at warning or critical, `clear` below), and
 * broadcast `QUEUE_LAG_CHANGED` when the severity differs from what the open
 * problem says (the durable previous value, so any pod's check compares right).
 */
export function createQueueLagChecker({
  handle,
  getPending,
  getThresholds,
  broadcast,
  now = () => new Date(),
}: {
  handle: Pick<ProblemKindHandle<Key, Evidence>, "report" | "findActive">;
  getPending: () => Promise<number>;
  getThresholds: () => Promise<QueueLagThresholds>;
  broadcast?: (payload: { pending: number; severity: LagSeverity }) => Promise<void>;
  now?: () => Date;
}) {
  return async function checkQueueLag(): Promise<{ pending: number; severity: LagSeverity }> {
    const [pending, thresholds] = await Promise.all([getPending(), getThresholds()]);
    const severity = calculateLagSeverity({ pending, thresholds });
    const key = { scope: QUEUE_PLATFORM_SCOPE } as const;
    const active = await handle.findActive(key);
    const previous: LagSeverity =
      !active || active.state === "recovering"
        ? "none"
        : active.severity === "critical"
          ? "critical"
          : "warning";
    await handle.report({
      key,
      condition: severity === "none" ? "clear" : "bad",
      severity: severity === "critical" ? "critical" : "warning",
      title: `Queue lag: ${pending} jobs waiting`,
      summary:
        `**${pending}** jobs are waiting in the job queue ` +
        `(warning at ${thresholds.warningThreshold}, critical at ${thresholds.criticalThreshold}). ` +
        "Checks, syncs and automations run late until it catches up.",
      evidence: {
        pending,
        lagSeverity: severity,
        warningThreshold: thresholds.warningThreshold,
        criticalThreshold: thresholds.criticalThreshold,
      },
      observedAt: now(),
    });
    if (broadcast && severity !== previous) {
      await broadcast({ pending, severity });
    }
    return { pending, severity };
  };
}

/** The `notifyFollowers` input for one "Queue lag" message. */
export function buildQueueLagProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds } = context;
  const recovered = message === "recovered";
  const title = recovered
    ? "Queue caught up"
    : message === "flapping"
      ? "Queue lag keeps coming back"
      : message === "still-open"
        ? `Queue still lagging: ${problem.evidenceLatest.pending} jobs waiting`
        : message === "escalated"
          ? `Queue lag critical: ${problem.evidenceLatest.pending} jobs waiting`
          : problem.title;
  const body = recovered
    ? "The job queue is below its warning threshold again." +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? "The job queue fell behind again shortly after it caught up. You will hear once it stayed caught up."
      : (problem.summary ?? "The job queue is falling behind.");
  return {
    alertTypeId: queueLagAlertType.alertTypeId,
    about: [queueLagAlertType.about(queueTarget, problem.key.scope)],
    subjects: [createQueueSubject({ id: problem.key.scope, name: "Job queue" })],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: queueLagCollapseKey(problem.key.scope),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
