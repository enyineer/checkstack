import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import type { ProblemNotifyContext, ProblemReportInput } from "@checkstack/problems-backend-api";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";
import { problemMessageStage } from "@checkstack/problems-common";
import {
  sloBreachAlertType,
  sloBreachCollapseKey,
  SLO_TIER_LABEL,
  describeSloResult,
  describeSloTarget,
  sloCheckLabel,
  sloDowntimeLeftPercent,
  type sloBreachProblem,
} from "@checkstack/slo-common";
import { sloBreachProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof sloBreachProblem>;
type Evidence = ProblemEvidenceOf<typeof sloBreachProblem>;


/**
 * "Checkout was up 99.82% of the last 30 days, target 99.9%." Plain for
 * the problem's summary (shown as text on the problem page, Home and the AI
 * tools); the notification body bolds the system name.
 */
function missedSentence({
  systemName,
  checkName,
  target,
  windowDays,
  availability,
  boldName,
}: {
  systemName: string;
  checkName: string | null;
  target: number;
  windowDays: number;
  availability: number | null;
  boldName: boolean;
}): string {
  const result = describeSloResult({
    target,
    windowDays,
    currentAvailability: availability,
    healthCheckConfigurationName: checkName,
    errorBudgetRemainingPercent: 0,
    tier: "breaching",
  });
  const name = boldName ? `**${systemName}**` : systemName;
  return (
    `${name} was ${result.charAt(0).toLowerCase()}${result.slice(1)}. ` +
    "The allowed downtime is used up."
  );
}

/**
 * The report for one published budget evaluation: `bad` (critical) when the
 * allowed downtime is used up (nothing left), `clear` otherwise. Pure.
 */
export function sloBreachProblemReport({
  objective,
  systemName,
  checkName = null,
  budgetRemainingPercent,
  availability,
  evaluatedAt,
}: {
  objective: {
    id: string;
    systemId: string;
    target: number;
    windowDays: number;
    healthCheckConfigurationId?: string | null;
  };
  systemName: string;
  /** The name of the check the SLO measures; null when it measures the system. */
  checkName?: string | null;
  budgetRemainingPercent: number;
  /** Availability over the window, in percent (null for an empty window). */
  availability: number | null;
  evaluatedAt: Date;
}): ProblemReportInput<Key, Evidence> {
  const exhausted = budgetRemainingPercent <= 0;
  // An SLO of one check whose name is unknown says "one check", never nothing.
  const check =
    sloCheckLabel({
      healthCheckConfigurationId: objective.healthCheckConfigurationId,
      healthCheckConfigurationName: checkName,
    }) ?? null;
  const slo = describeSloTarget({ ...objective, healthCheckConfigurationName: check });
  return {
    key: { objectiveId: objective.id, systemId: objective.systemId },
    condition: exhausted ? "bad" : "clear",
    severity: "critical",
    title: `${SLO_TIER_LABEL.breaching}: ${systemName}, ${slo}`,
    summary: missedSentence({
      systemName,
      checkName: check,
      target: objective.target,
      windowDays: objective.windowDays,
      availability,
      boldName: false,
    }),
    evidence: {
      systemName,
      ...(check ? { checkName: check } : {}),
      target: objective.target,
      windowDays: objective.windowDays,
      budgetRemainingPercent,
      ...(availability === null ? {} : { availability }),
      evaluatedAt: evaluatedAt.toISOString(),
    },
    story: sloBreachProblemStory({ objective, systemName, checkName: check, budgetRemainingPercent, availability }),
    observedAt: evaluatedAt,
  };
}

/**
 * The `notifyFollowers` input for one "SLO missed" message: the breach
 * alert type about the objective's system.
 */
export function buildSloBreachProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary } = context;
  const { systemName, checkName, target, windowDays, budgetRemainingPercent, availability } =
    problem.evidenceLatest;
  const slo = describeSloTarget({
    target,
    windowDays,
    healthCheckConfigurationName: checkName,
  });
  const recovered = message === "recovered";
  const title =
    message === "recovered"
      ? `SLO on target again: ${systemName}, ${slo}`
      : message === "flapping"
        ? `SLO missed again: ${systemName}, ${slo}`
        : message === "still-open"
          ? `SLO still missed: ${systemName}, ${slo}`
          : problem.title;
  const body = recovered
    ? `**${systemName}** has ${sloDowntimeLeftPercent({ remainingPercent: budgetRemainingPercent })}% of its allowed downtime left again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : missedSentence({
        systemName,
        checkName: checkName ?? null,
        target,
        windowDays,
        availability: availability ?? null,
        boldName: true,
      });
  const systemUrl = resolveRoute(catalogRoutes.routes.systemDetail, {
    systemId: problem.key.systemId,
  });
  return {
    alertTypeId: sloBreachAlertType.id,
    stage: problemMessageStage({ message }),
    about: [sloBreachAlertType.about(catalogSystemTarget, problem.key.systemId)],
    title,
    body,
    importance: recovered ? ("info" as const) : ("critical" as const),
    action: { label: "View problem", url: problem.href },
    collapseKey: sloBreachCollapseKey(problem.key.objectiveId),
    subjects: [
      createSystemSubject({ id: problem.key.systemId, name: systemName, url: systemUrl }),
    ],
    idempotencyKey,
  };
}
