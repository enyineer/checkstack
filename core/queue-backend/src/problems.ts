import type {
  ProblemKindHandle,
  ProblemNotifyContext,
} from "@checkstack/problems-backend-api";
import { measuredValueText, toStoredText, type MeasuredValue } from "@checkstack/common";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  type ProblemStoryInput,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  createQueueSubject,
  QUEUE_PLATFORM_SCOPE,
  queueLagAlertType,
  queueLagCollapseKey,
  queueProblemMessages,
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

function jobs(count: number): MeasuredValue {
  return { type: "number", value: count, unit: count === 1 ? "job" : "jobs" };
}

/** Stable ids of the "Queue lag" story, shared by every report of the problem. */
export const QUEUE_LAG_STORY_IDS = { group: "jobs-waiting", item: "job-queue" } as const;

/**
 * The plain-language story of the "Queue lag" problem: one finding group
 * ("Too many jobs waiting") with the job queue as its item, facts with human
 * names and units, and a link to the queue settings.
 */
export function buildQueueLagStory({
  pending,
  thresholds,
  severity,
}: {
  pending: number;
  thresholds: QueueLagThresholds;
  severity: LagSeverity;
}): ProblemStoryInput {
  const m = queueProblemMessages;
  return {
    headline: toStoredText({
      ref:
        severity === "critical"
          ? m.lagHeadlineCritical
          : severity === "none"
            ? m.lagHeadlineCaughtUp
            : m.lagHeadline,
      params: { waiting: pending.toLocaleString("en-US") },
    }),
    findings: [
      {
        id: QUEUE_LAG_STORY_IDS.group,
        symptom: toStoredText({ ref: severity === "none" ? m.lagSymptomCaughtUp : m.lagSymptom }),
        items: [
          {
            id: QUEUE_LAG_STORY_IDS.item,
            label: toStoredText({ ref: m.lagItemQueue }),
            context: toStoredText({ ref: m.lagContext }),
            state: severity === "none" ? "ok" : "failing",
            facts: [
              {
                field: toStoredText({ ref: m.factJobsWaiting }),
                value: jobs(pending),
                expected: `under ${measuredValueText({ value: jobs(thresholds.warningThreshold) })}`,
                worseWhen: "higher",
              },
              {
                field: toStoredText({ ref: m.factWarning }),
                value: jobs(thresholds.warningThreshold),
              },
              {
                field: toStoredText({ ref: m.factCritical }),
                value: jobs(thresholds.criticalThreshold),
              },
            ],
          },
        ],
      },
    ],
    links: [
      {
        namespace: "queue",
        kindId: "settings",
        label: toStoredText({ ref: m.linkSettings }),
        resourceType: "queue.settings",
        resourceId: QUEUE_PLATFORM_SCOPE,
        role: "subject",
      },
      {
        namespace: "queue",
        kindId: "settings",
        label: toStoredText({ ref: m.linkOpenSettings }),
        resourceType: "queue.settings",
        resourceId: QUEUE_PLATFORM_SCOPE,
        role: "primary",
      },
    ],
  };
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
      title: `Too many waiting jobs: ${pending}`,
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
      story: buildQueueLagStory({ pending, thresholds, severity }),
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
      ? "Too many jobs wait again and again"
      : message === "still-open"
        ? `Still too many waiting jobs: ${problem.evidenceLatest.pending}`
        : message === "escalated"
          ? `Critical number of waiting jobs: ${problem.evidenceLatest.pending}`
          : problem.title;
  const body = recovered
    ? "The job queue is below its warning threshold again." +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? "The job queue fell behind again shortly after it caught up. You will hear once it stayed caught up."
      : (problem.summary ?? "The job queue is falling behind.");
  return {
    alertTypeId: queueLagAlertType.id,
    stage: problemMessageStage({ message }),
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
