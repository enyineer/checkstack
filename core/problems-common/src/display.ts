import type { StatusOrNeutral } from "@checkstack/common";
import type { ProblemState } from "./schemas";

/**
 * How a problem's state reads and which colour it carries, shared by every
 * frontend that lists problems (the problems pages, an incident's linked
 * problems), so the same state looks the same everywhere.
 */
const STATE_LABELS: Record<ProblemState, string> = {
  open: "Open",
  recovering: "Recovering",
  flapping: "Flapping",
  closed: "Closed",
};

export function problemStateLabel({ state }: { state: ProblemState }): string {
  return STATE_LABELS[state];
}

/** The state carries the row's colour; severity is a plain word next to it. */
export function problemStateStatus({ state }: { state: ProblemState }): StatusOrNeutral {
  switch (state) {
    case "open":
    case "flapping": {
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
