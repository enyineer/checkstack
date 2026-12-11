import type { StatusOrNeutral } from "@checkstack/common";
import type {
  ProblemEventType,
  ProblemSeverity,
  ProblemState,
  ProblemSummary,
} from "@checkstack/problems-common";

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

const SEVERITY_LABELS: Record<ProblemSeverity, string> = {
  info: "Info",
  warning: "Warning",
  error: "Error",
  critical: "Critical",
};

export function problemSeverityLabel({ severity }: { severity: ProblemSeverity }): string {
  return SEVERITY_LABELS[severity];
}

const EVENT_LABELS: Record<ProblemEventType, string> = {
  opened: "Opened",
  failing: "Still failing",
  recovering: "Passed again, recovering",
  relapsed: "Failed again while recovering",
  reopened: "Came back",
  escalated: "Got worse",
  deescalated: "Got better",
  closed: "Closed",
  muted: "Notifications muted",
  unmuted: "Notifications resumed",
  linked: "Linked",
  unlinked: "Unlinked",
};

export function problemEventLabel({ type }: { type: ProblemEventType }): string {
  return EVENT_LABELS[type];
}

/** "3 times" / "once". */
function times(n: number): string {
  return n === 1 ? "once" : `${n} times`;
}

/** One plain sentence about where the problem is in its lifecycle. */
export function problemLifecycleLine({
  problem,
  formatTime,
}: {
  problem: Pick<ProblemSummary, "state" | "closeAt" | "flapCount" | "closedAt">;
  formatTime: (value: Date) => string;
}): string {
  switch (problem.state) {
    case "open": {
      return "It is failing now.";
    }
    case "recovering": {
      return problem.closeAt
        ? `It passed again and closes at ${formatTime(problem.closeAt)} unless it fails again.`
        : "It passed again and closes soon unless it fails again.";
    }
    case "flapping": {
      const close = problem.closeAt ? ` It closes at ${formatTime(problem.closeAt)} if it stays healthy.` : "";
      return `It keeps coming back: flapped ${times(problem.flapCount)}.${close}`;
    }
    case "closed": {
      const flaps = problem.flapCount > 0 ? ` after flapping ${times(problem.flapCount)}` : "";
      return problem.closedAt
        ? `It closed at ${formatTime(problem.closedAt)}${flaps}.`
        : `It closed${flaps}.`;
    }
  }
}

/** Evidence as label/value rows for kinds without their own renderer. */
export function flattenEvidence({
  evidence,
  maxRows = 50,
}: {
  evidence: Record<string, unknown> | null;
  maxRows?: number;
}): Array<{ key: string; value: string }> {
  if (!evidence) return [];
  const rows: Array<{ key: string; value: string }> = [];
  const walk = (value: unknown, path: string) => {
    if (rows.length >= maxRows) return;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value)) {
        walk(inner, path ? `${path}.${key}` : key);
      }
      return;
    }
    rows.push({ key: path, value: formatScalar({ value }) });
  };
  walk(evidence, "");
  return rows;
}

function formatScalar({ value }: { value: unknown }): string {
  if (value === null || value === undefined) return "-";
  if (Array.isArray(value)) {
    return value.length === 0 ? "none" : value.map((item) => formatScalar({ value: item })).join(", ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** The duration of a problem so far, or until it closed. */
export function problemDurationMs({
  problem,
  now,
}: {
  problem: Pick<ProblemSummary, "openedAt" | "closedAt">;
  now: Date;
}): number {
  return Math.max(0, (problem.closedAt ?? now).getTime() - problem.openedAt.getTime());
}
