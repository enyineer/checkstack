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
