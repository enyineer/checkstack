import type { StatusOrNeutral } from "@checkstack/common";
import type { ProblemSeverity, ProblemState, ProblemSummary } from "./schemas";

/**
 * How a problem's state reads and which color it carries, shared by every
 * frontend that lists problems (the problems pages, an incident's linked
 * problems), so the same state looks the same everywhere.
 */
const STATE_LABELS: Record<ProblemState, string> = {
  open: "Open",
  recovering: "Recovering",
  flapping: "On and off",
  closed: "Closed",
};

export function problemStateLabel({ state }: { state: ProblemState }): string {
  return STATE_LABELS[state];
}

/**
 * One severity scale across problems and notifications: Critical / Warning /
 * Info. A problem's "error" is a failure that needs a person, which reads
 * "Critical" everywhere else in the product.
 */
const SEVERITY_LABELS: Record<ProblemSeverity, string> = {
  info: "Info",
  warning: "Warning",
  error: "Critical",
  critical: "Critical",
};

export function problemSeverityLabel({ severity }: { severity: ProblemSeverity }): string {
  return SEVERITY_LABELS[severity];
}

/** The color of a severity (red stays reserved for what needs a person). */
export function problemSeverityStatus({ severity }: { severity: ProblemSeverity }): StatusOrNeutral {
  if (severity === "info") return "neutral";
  return severity === "warning" ? "degraded" : "down";
}

/**
 * How a problem's `openedAt` is introduced inline ("opened 5 min ago"). A
 * backfilled problem already existed when Checkstack first saw it, so its
 * `openedAt` is only when it was FIRST SEEN: "first seen 5 min ago". Absent
 * (older payloads) means not backfilled.
 */
export function problemOpenedVerb({
  problem,
}: {
  problem: Pick<ProblemSummary, "backfilled">;
}): "opened" | "first seen" {
  return problem.backfilled === true ? "first seen" : "opened";
}

/**
 * The state carries the row's color, tempered by severity: an open problem
 * is red only when it is serious. A warning reads amber and an informational
 * problem neutral, so red keeps meaning "critical" like everywhere else.
 */
export function problemStateStatus({
  state,
  severity,
}: {
  state: ProblemState;
  severity?: ProblemSeverity;
}): StatusOrNeutral {
  switch (state) {
    case "open":
    case "flapping": {
      if (severity === "warning") return "degraded";
      if (severity === "info") return "neutral";
      return "down";
    }
    case "recovering": {
      return "degraded";
    }
    case "closed": {
      return "up";
    }
  }
}

/**
 * A problem's `summary` is plain text: the problem page, the problems list,
 * Home and the AI tools show it as is. A kind that reuses its notification
 * body (markdown) would leak `**System**` into every one of them, so the
 * platform strips inline markdown emphasis and code marks from every
 * reported summary before it is stored. Notification bodies keep their own
 * markdown; they are built separately from the evidence.
 */
export function plainProblemSummary({
  summary,
}: {
  summary: string | undefined | null;
}): string | null {
  if (summary === undefined || summary === null) return null;
  const plain = summary
    .replaceAll(/\*\*(.+?)\*\*/g, "$1")
    .replaceAll(/__(.+?)__/g, "$1")
    .replaceAll(/`([^`]+)`/g, "$1")
    .trim();
  return plain.length > 0 ? plain : null;
}
