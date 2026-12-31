import { resolveRoute, STATUS_WORD, type InferClient } from "@checkstack/common";
import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import {
  followRef,
  type FollowSubject,
  type NotificationApi,
} from "@checkstack/notification-common";
import { severityImportance, type ProblemMessage, problemMessageStage, problemReference } from "@checkstack/problems-common";
import type { ProblemNotifyContext } from "@checkstack/problems-backend-api";
import {
  createHealthcheckSubject,
  healthCheckTarget,
  healthProblemCollapseKey,
  healthStatusAlertType,
  healthStatusToKind,
  healthcheckRoutes,
  type HealthCheckProblemEvidence,
  type HealthCheckProblemKey,
} from "@checkstack/healthcheck-common";

/** The `notifyFollowers` input this builder produces. */
export type NotifyFollowersInput = Parameters<
  InferClient<typeof NotificationApi>["notifyFollowers"]
>[0];

export type HealthProblemNotifyContext = ProblemNotifyContext<
  HealthCheckProblemKey,
  HealthCheckProblemEvidence
>;

/**
 * Who a health-check problem is about: the CHECK, with the system it ran
 * against as its parent. Followers of the check hear it on every system;
 * followers of the system (or a group containing it, or of everything) hear
 * it for this system only. Same alert type and targets as before problems
 * existed, so every stored follow and mute keeps working unchanged.
 */
export function healthCheckProblemAbout({
  systemId,
  configurationId,
}: {
  systemId: string;
  configurationId: string;
}): FollowSubject[] {
  return [
    healthStatusAlertType.about(healthCheckTarget, configurationId, {
      parents: [followRef(catalogSystemTarget, systemId)],
    }),
  ];
}

/** Where the check ran, for titles: "Payments API (prod)". */
function where({ evidence }: { evidence: HealthCheckProblemEvidence }): string {
  return evidence.environmentName
    ? `${evidence.systemName} (${evidence.environmentName})`
    : evidence.systemName;
}

function threadEvent({ message }: { message: ProblemMessage }): "start" | "update" | "resolve" {
  if (message === "opened") return "start";
  if (message === "recovered") return "resolve";
  return "update";
}

function wording({
  message,
  evidence,
  flapSummary,
}: {
  message: ProblemMessage;
  evidence: HealthCheckProblemEvidence;
  flapSummary: string | null;
}): { title: string; body: string } {
  const check = `**"${evidence.checkName}"**`;
  const place = evidence.environmentName
    ? `**${evidence.systemName}** in environment **${evidence.environmentName}**`
    : `**${evidence.systemName}**`;
  const reason = evidence.failure ? `\n\n${evidence.failure}` : "";
  const flaps = flapSummary ? ` It ${flapSummary}.` : "";
  // The word the pages use for the same state: "down", not "unhealthy".
  const state = STATUS_WORD[healthStatusToKind({ status: evidence.status })].toLowerCase();
  switch (message) {
    case "opened": {
      return {
        title: `${evidence.checkName} is ${state} on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} is ${state}.${reason}`,
      };
    }
    case "escalated": {
      return {
        title: `${evidence.checkName} is now ${state} on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} got worse and is now ${state}.${reason}`,
      };
    }
    case "deescalated": {
      return {
        title: `${evidence.checkName} improved to ${state} on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} is still failing, but is now ${state}.${reason}`,
      };
    }
    case "flapping": {
      return {
        title: `${evidence.checkName} keeps failing on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} failed again shortly after it recovered.${flaps} You will hear again when it has been stable.`,
      };
    }
    case "recovered": {
      // The latest run still failed, so nothing passed: the check stopped
      // running there (paused, turned off, moved to other environments).
      if (evidence.status !== "healthy") {
        return {
          title: `${evidence.checkName} is no longer checked on ${where({ evidence })}`,
          body: `Health check ${check} on ${place} does not run anymore, so its problem was closed. It was ${state} at the last run.`,
        };
      }
      return {
        title: `${evidence.checkName} recovered on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} passes again.${flaps}`,
      };
    }
    case "still-open": {
      return {
        title: `${evidence.checkName} is still ${state} on ${where({ evidence })}`,
        body: `Health check ${check} on ${place} is still ${state}; notifications for it were muted until now.${reason}`,
      };
    }
  }
}

/**
 * Build the follower notification for one problem message. Pure: the problem
 * snapshot carries every name it needs (frozen in its evidence), so the
 * dispatcher never calls the catalog to send.
 */
export function buildHealthProblemNotification({
  message,
  problem,
  idempotencyKey,
  flapSummary,
  defaultFollowerUserIds,
}: HealthProblemNotifyContext): NotifyFollowersInput {
  const { configurationId, systemId, environmentId } = problem.key;
  // A recovered message describes the last failure's place; the latest
  // evidence is the healthy run that closed it.
  const evidence = problem.evidenceLatest;
  const { title, body } = wording({ message, evidence, flapSummary });
  const failing = message !== "recovered";
  const systemDetailPath = resolveRoute(catalogRoutes.routes.systemDetail, { systemId });

  return {
    alertTypeId: healthStatusAlertType.id,
    stage: problemMessageStage({ message }),
    about: healthCheckProblemAbout({ systemId, configurationId }),
    title,
    body,
    importance: failing ? severityImportance({ severity: problem.severity }) : "info",
    action: { label: "View problem", url: problem.href },
    ...(environmentId === null ? {} : { originEnvironmentId: environmentId }),
    // One card and one external thread per problem: opened starts it,
    // follow-ups reply to it, recovered resolves it.
    references: [problemReference({ problemId: problem.id })],
    collapseKey: healthProblemCollapseKey(problem.id),
    thread: { event: threadEvent({ message }) },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
    subjects: [
      createSystemSubject({
        id: systemId,
        name: evidence.systemName,
        url: systemDetailPath,
        status: failing ? evidence.status : "healthy",
      }),
      createHealthcheckSubject({
        id: configurationId,
        name: evidence.checkName,
        url: resolveRoute(healthcheckRoutes.routes.historyDetail, {
          systemId,
          configId: configurationId,
        }),
        status: failing ? evidence.status : "healthy",
      }),
    ],
  };
}

/**
 * The kind's `notify` callback: send one problem message to followers. A
 * de-escalation (unhealthy -> degraded) is skipped when the assignment's
 * notification policy suppresses de-escalations; a failing policy read sends
 * it (never drop a message on a lookup error). Delivery errors propagate so
 * the problems outbox retries; the idempotency key makes a retry send nothing
 * twice.
 */
export async function dispatchHealthProblemMessage({
  context,
  notifyFollowers,
  getPolicy,
}: {
  context: HealthProblemNotifyContext;
  notifyFollowers: (input: NotifyFollowersInput) => Promise<unknown>;
  getPolicy: (args: {
    systemId: string;
    configurationId: string;
  }) => Promise<{ suppressDeEscalations: boolean }>;
}): Promise<"sent" | "suppressed"> {
  if (context.message === "deescalated") {
    const { systemId, configurationId } = context.problem.key;
    const suppress = await getPolicy({ systemId, configurationId }).then(
      (policy) => policy.suppressDeEscalations,
      () => false,
    );
    if (suppress) return "suppressed";
  }
  await notifyFollowers(buildHealthProblemNotification(context));
  return "sent";
}
