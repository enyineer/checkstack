import { z } from "zod";
import { countLabel } from "@checkstack/common";
import {
  ProblemSeveritySchema,
  compareSeverity,
  type ProblemSeverity,
} from "@checkstack/problems-common";

/**
 * Which problems of a system make an escalation policy alert somebody by
 * itself. Alerts raised by a person or an automation are never filtered.
 */

/**
 * The lowest severity a policy can ask for. `error` and `critical` both read
 * "Critical", so "Critical only" is `error` and there is no separate `critical`.
 */
export const AlertMinSeveritySchema = ProblemSeveritySchema.extract([
  "info",
  "warning",
  "error",
]);
export type AlertMinSeverity = z.infer<typeof AlertMinSeveritySchema>;

/** Most problem kinds one policy can list. */
export const MAX_ALERT_KINDS = 100;

export const AlertProblemKindIdsSchema = z
  .array(z.string().min(1).max(200))
  .min(1, "Pick at least one kind, or alert for all kinds")
  .max(MAX_ALERT_KINDS);

export const PolicyAlertFilterSchema = z.object({
  minSeverity: AlertMinSeveritySchema,
  /** Null: all kinds, also ones installed later. */
  problemKindIds: AlertProblemKindIdsSchema.nullable(),
});
export type PolicyAlertFilter = z.infer<typeof PolicyAlertFilterSchema>;

export const EVERY_PROBLEM_FILTER: PolicyAlertFilter = {
  minSeverity: "info",
  problemKindIds: null,
};

export const ALERT_MIN_SEVERITY_LABELS: Record<AlertMinSeverity, string> = {
  info: "Every problem",
  warning: "Warning and critical",
  error: "Critical only",
};

/**
 * - `started`: the problem opened, came back or stopped being silenced.
 * - `rose`: its severity went up while it was open.
 */
export type ProblemAlertCause = "started" | "rose";

export type ProblemAlertDecision =
  | "alert"
  | "below-severity"
  | "other-kind"
  /** A rise under a policy that alerts for every severity: nothing was held back. */
  | "nothing-to-raise";

/** The one decision whether a problem makes a policy alert. */
export function decideProblemAlert({
  filter,
  problem,
  cause,
}: {
  filter: PolicyAlertFilter;
  problem: { severity: ProblemSeverity; kindId: string };
  cause: ProblemAlertCause;
}): ProblemAlertDecision {
  if (cause === "rose" && filter.minSeverity === "info")
    return "nothing-to-raise";
  if (compareSeverity({ a: problem.severity, b: filter.minSeverity }) < 0)
    return "below-severity";
  if (filter.problemKindIds && !filter.problemKindIds.includes(problem.kindId))
    return "other-kind";
  return "alert";
}

const SEVERITY_PHRASE: Record<Exclude<AlertMinSeverity, "info">, string> = {
  warning: "warning and critical problems",
  error: "critical problems",
};

/** A short line for lists; null when the policy alerts for every problem. */
export function alertFilterSummary({
  filter: { minSeverity, problemKindIds },
}: {
  filter: PolicyAlertFilter;
}): string | null {
  const kinds = problemKindIds
    ? countLabel({ count: problemKindIds.length, singular: "kind" })
    : null;
  if (minSeverity === "info") {
    return kinds === null ? null : `${kinds} of problems`;
  }
  const severity =
    minSeverity === "error"
      ? "Critical problems only"
      : "Warning and critical problems";
  return kinds === null ? severity : `${severity}, ${kinds}`;
}

/** Why a policy with this filter does not alert for a problem, in words. */
export function alertSkipText({
  decision,
  filter,
}: {
  decision: "below-severity" | "other-kind";
  filter: PolicyAlertFilter;
}): string {
  const reason =
    decision === "other-kind" || filter.minSeverity === "info"
      ? "this policy does not alert for this kind of problem"
      : `this policy only alerts for ${SEVERITY_PHRASE[filter.minSeverity]}`;
  return `On-call is not alerted: ${reason}.`;
}

/** What a filtered policy alerts for, as a sentence; null for every problem. */
export function alertFilterSentence({
  filter: { minSeverity, problemKindIds },
}: {
  filter: PolicyAlertFilter;
}): string | null {
  const severity =
    minSeverity === "info" ? null : SEVERITY_PHRASE[minSeverity];
  if (severity === null) {
    return problemKindIds
      ? "This policy only alerts for some kinds of problems."
      : null;
  }
  return problemKindIds
    ? `This policy only alerts for ${severity} of some kinds.`
    : `This policy only alerts for ${severity}.`;
}
