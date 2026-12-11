import type { IconName, StatusKind } from "@checkstack/common";
import type { SystemSignalTone } from "@checkstack/catalog-common";
import {
  countTones,
  severityToTone,
  type TriageToneCounts,
  type TriageGroup,
  type TriageIssue,
  type TriageIssueKind,
} from "@checkstack/triage-common";

/**
 * Severity sort weight. Lower sorts first, so the counts and filters read
 * error -> warn -> info, matching the icon-only `StatusBadge` ordering used
 * everywhere else.
 */
export const TONE_WEIGHT: Record<SystemSignalTone, number> = {
  error: 0,
  warn: 1,
  info: 2,
};

/** The icon of each issue kind on a problem card. */
export const KIND_ICON: Readonly<Record<TriageIssueKind, IconName>> = {
  check: "HeartPulse",
  incident: "TriangleAlert",
  slo: "Target",
  anomaly: "ChartSpline",
  maintenance: "Wrench",
  dependency: "GitBranch",
  log_pattern: "ScrollText",
  metric: "ChartLine",
  trace: "Waypoints",
  automation: "Workflow",
  other: "CircleAlert",
};

/** One row of a problem card: a triage issue, shaped for the card. */
export interface ProblemSignal {
  /** The issue's source id (stable React key part). */
  source: string;
  tone: SystemSignalTone;
  /** The Porcelain status the issue stands for; absent for a neutral issue. */
  status?: StatusKind;
  /** The issue title, led by its reference (`INC-208 · Title`) when it has one. */
  label: string;
  detail?: string;
  /** Resolved route of the issue's origin page. */
  href?: string;
  /** Qualified rule id the link target needs (`<plugin>.<rule>`). */
  accessRule?: string;
  since?: string;
  iconName: IconName;
}

/** A system with at least one issue, with derived sort/grouping metadata. */
export interface ProblemSystem {
  systemId: string;
  systemName: string;
  /** Resolved route to the system page, when the catalog provides one. */
  systemHref: string | null;
  /** All issues of the system, worst-first (the order triage returns). */
  signals: ProblemSignal[];
  /** The most severe tone present (drives the badge and the header counts). */
  worstTone: SystemSignalTone;
  signalCount: number;
  /** Earliest `since` across the system's issues. */
  oldestSince?: string;
}

/** PURE: one triage issue as a card row. */
export function signalFromIssue({ issue }: { issue: TriageIssue }): ProblemSignal {
  const signal: ProblemSignal = {
    source: issue.source,
    tone: issue.tone,
    label: issue.reference ? `${issue.reference} · ${issue.title}` : issue.title,
    iconName: KIND_ICON[issue.kind],
  };
  if (issue.status) signal.status = issue.status;
  if (issue.detail) signal.detail = issue.detail;
  if (issue.href) signal.href = issue.href;
  if (issue.accessRule) signal.accessRule = issue.accessRule;
  if (issue.since) signal.since = issue.since;
  return signal;
}

/**
 * PURE: the problem systems of a `triage.getIssues` answer. Triage already
 * sorts the groups (worst first, then oldest) and each group's issues, and has
 * applied the caller's access gate, acknowledgement and snooze state, so this
 * only reshapes: nothing is re-aggregated in the browser.
 */
export function problemsFromGroups({
  groups,
}: {
  groups: readonly TriageGroup[];
}): ProblemSystem[] {
  return groups.map((group): ProblemSystem => {
    const problem: ProblemSystem = {
      systemId: group.systemId,
      systemName: group.systemName,
      systemHref: group.systemHref,
      signals: group.issues.map((issue) => signalFromIssue({ issue })),
      worstTone: severityToTone({ severity: group.worstSeverity }),
      signalCount: group.issues.length,
    };
    if (group.since) problem.oldestSince = group.since;
    return problem;
  });
}

/** Problem systems per tone (the shared triage health buckets). */
export type SeverityCounts = TriageToneCounts;

/**
 * PURE: count problem systems by their worst tone (each system counted once).
 * Same buckets as Home's summary strip (`countTones` in triage-common).
 */
export function countByTone(problems: readonly ProblemSystem[]): SeverityCounts {
  return countTones({ tones: problems.map((problem) => problem.worstTone) });
}

/**
 * PURE: the status a row's glyph shows: the issue's own status, else derived
 * from the tone (error = down, warn = degraded, info = neutral, no glyph).
 */
export function signalStatusOf({
  signal,
}: {
  signal: Pick<ProblemSignal, "status" | "tone">;
}): StatusKind | "neutral" {
  if (signal.status) return signal.status;
  if (signal.tone === "error") return "down";
  if (signal.tone === "warn") return "degraded";
  return "neutral";
}

/**
 * PURE: size of the fleet for the header, from the scope's healthy count.
 * `null` when triage does not know how many systems are in scope.
 */
export function fleetSize({
  problems,
  healthyCount,
}: {
  problems: number;
  healthyCount: number | null;
}): number | null {
  return healthyCount === null ? null : problems + healthyCount;
}
