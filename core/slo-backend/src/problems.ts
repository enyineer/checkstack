import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import type { ProblemNotifyContext, ProblemReportInput } from "@checkstack/problems-backend-api";
import type { ProblemEvidenceOf, ProblemKeyOf } from "@checkstack/problems-common";
import {
  sloBreachAlertType,
  sloBreachCollapseKey,
  SLO_TIER_LABEL,
  type sloBreachProblem,
} from "@checkstack/slo-common";
import { formatPercent, sloBreachProblemStory } from "./problem-story";

type Key = ProblemKeyOf<typeof sloBreachProblem>;
type Evidence = ProblemEvidenceOf<typeof sloBreachProblem>;


/**
 * "<system> used up the error budget ...". Plain for the problem's summary
 * (shown as text on the problem page, Home and the AI tools); the
 * notification body bolds the system name.
 */
function breachSentence({
  systemName,
  slo,
  budgetRemainingPercent,
  availability,
  boldName,
}: {
  systemName: string;
  slo: string;
  budgetRemainingPercent: number;
  availability: number | null;
  boldName: boolean;
}): string {
  const name = boldName ? `**${systemName}**` : systemName;
  return (
    `${name} used up the error budget of its ${slo} objective ` +
    `(${formatPercent(budgetRemainingPercent)} left). Availability is ` +
    (availability === null
      ? "below the target."
      : `${formatPercent(availability)}, below the target.`)
  );
}

/**
 * The report for one published budget evaluation: `bad` (critical) when the
 * error budget is used up (at or below 0 %), `clear` otherwise. Pure.
 */
export function sloBreachProblemReport({
  objective,
  systemName,
  budgetRemainingPercent,
  availability,
  evaluatedAt,
}: {
  objective: { id: string; systemId: string; target: number; windowDays: number };
  systemName: string;
  budgetRemainingPercent: number;
  /** Availability over the window, in percent (null for an empty window). */
  availability: number | null;
  evaluatedAt: Date;
}): ProblemReportInput<Key, Evidence> {
  const exhausted = budgetRemainingPercent <= 0;
  const slo = `${formatPercent(objective.target)} over ${objective.windowDays} days`;
  return {
    key: { objectiveId: objective.id, systemId: objective.systemId },
    condition: exhausted ? "bad" : "clear",
    severity: "critical",
    title: `${SLO_TIER_LABEL.breaching}: ${systemName} (${slo})`,
    summary: breachSentence({
      systemName,
      slo,
      budgetRemainingPercent,
      availability,
      boldName: false,
    }),
    evidence: {
      systemName,
      target: objective.target,
      windowDays: objective.windowDays,
      budgetRemainingPercent,
      ...(availability === null ? {} : { availability }),
      evaluatedAt: evaluatedAt.toISOString(),
    },
    story: sloBreachProblemStory({ objective, systemName, budgetRemainingPercent, availability }),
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
  const { systemName, target, windowDays, budgetRemainingPercent, availability } =
    problem.evidenceLatest;
  const slo = `${formatPercent(target)} over ${windowDays} days`;
  const recovered = message === "recovered";
  const title =
    message === "recovered"
      ? `SLO on target again: ${systemName} (${slo})`
      : message === "flapping"
        ? `SLO missed again: ${systemName} (${slo})`
        : message === "still-open"
          ? `SLO still missed: ${systemName} (${slo})`
          : problem.title;
  const body = recovered
    ? `**${systemName}** has error budget left again (${formatPercent(budgetRemainingPercent)}).` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : breachSentence({
        systemName,
        slo,
        budgetRemainingPercent,
        availability: availability ?? null,
        boldName: true,
      });
  const systemUrl = resolveRoute(catalogRoutes.routes.systemDetail, {
    systemId: problem.key.systemId,
  });
  return {
    alertTypeId: sloBreachAlertType.alertTypeId,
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
