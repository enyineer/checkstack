import {
  compareStatusWorstFirst,
  worstStatus,
  type StatusKind,
} from "@checkstack/common";
import type { TriageGroup, TriageIssue, TriageIssueKind } from "./schemas";

/**
 * The ONE system status model.
 *
 * A system's status is the worst of two inputs:
 *
 * 1. the **issue verdict**: the worst Porcelain status across the system's
 *    triage issues (failing checks, breaching SLOs, open major or critical
 *    incidents, anomalies, dependency problems, stream alerts, an active
 *    maintenance). Neutral issues, such as a minor incident, carry no status
 *    and never change the verdict;
 * 2. the **measured health**: what the system's checks report, when it has
 *    any (`up` / `degraded` / `down`, or `nodata` when nothing is measured).
 *
 * `nodata` only wins when nothing else is known: a system with an open major
 * incident but no checks is `down`, a system with healthy checks and only a
 * minor incident is `up`, and a system with neither checks nor issues is
 * `nodata` (never a false `up`).
 *
 * Every surface (Systems list, system page header and environment subline,
 * Home, the sidebar badge, the wall) resolves a status through this function,
 * so the same system reads the same everywhere.
 */
export function resolveSystemStatus({
  issueStatus,
  healthStatus,
}: {
  /** Worst status across the system's triage issues; `null` = none or all neutral. */
  issueStatus: StatusKind | null | undefined;
  /** What the system's checks report; `undefined` = no health source answered. */
  healthStatus?: StatusKind | null | undefined;
}): StatusKind {
  const known = [issueStatus, healthStatus].filter(
    (status): status is StatusKind => !!status,
  );
  const measured = known.filter((status) => status !== "nodata");
  return (
    worstStatus({ statuses: measured.length > 0 ? measured : known }) ??
    "nodata"
  );
}

/** One issue's scope and status, the input of {@link resolveEnvironmentStatus}. */
export interface ScopedIssueStatus {
  /** The environment the issue belongs to; `null` = the whole system. */
  environmentId: string | null | undefined;
  status: StatusKind | null | undefined;
}

/**
 * The worst issue status that applies to one environment: its own issues plus
 * the system-wide ones (an environment-less incident affects every
 * environment). `null` when none applies.
 */
export function issueStatusForEnvironment({
  environmentId,
  issues,
}: {
  environmentId: string;
  issues: readonly ScopedIssueStatus[];
}): StatusKind | null {
  return (
    worstStatus({
      statuses: issues
        .filter((i) => !i.environmentId || i.environmentId === environmentId)
        .map((i) => i.status),
    }) ?? null
  );
}

/**
 * One environment's status: the environment's measured health combined with
 * the issues that apply to it, by the same rules as {@link resolveSystemStatus}.
 */
export function resolveEnvironmentStatus({
  environmentId,
  healthStatus,
  issues,
}: {
  environmentId: string;
  healthStatus?: StatusKind | null | undefined;
  issues: readonly ScopedIssueStatus[];
}): StatusKind {
  return resolveSystemStatus({
    issueStatus: issueStatusForEnvironment({ environmentId, issues }),
    healthStatus,
  });
}

/**
 * Per-system issue verdicts from a `triage.getIssues` answer: the group's worst
 * status (`null` = only neutral issues, such as a minor incident). A system
 * absent from the map has no issue. Feed it to {@link resolveSystemStatus} as
 * `issueStatus`.
 */
export function verdictsFromGroups({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "systemId" | "status">>;
}): Map<string, StatusKind | null> {
  return new Map(groups.map((group) => [group.systemId, group.status]));
}

/** What kind of issue drives a verdict, in words ("Open incident"). */
const ISSUE_KIND_WORD: Record<TriageIssueKind, string> = {
  check: "Failing check",
  incident: "Open incident",
  slo: "SLO",
  anomaly: "Anomaly",
  maintenance: "Maintenance",
  dependency: "Dependency problem",
  log_pattern: "Log alert",
  metric: "Metric alert",
  trace: "Trace alert",
  automation: "Failed automation",
  other: "Issue",
};

/**
 * Why a group's verdict is what it is: its worst issue, as
 * `"Open incident: Checkout outage (+2 more)"`. `null` when the group has no
 * issue with a status (only neutral ones, or none), because then it did not
 * drive anything.
 *
 * `includeTitle: false` names only the KIND ("Open incident"): use it where the
 * text is shown outside the signed-in app (an anonymous wall screen), since an
 * issue's title is internal detail.
 */
export function verdictReason({
  group,
  includeTitle,
}: {
  group:
    | {
        issues: ReadonlyArray<
          Pick<TriageIssue, "kind" | "title" | "status">
        >;
      }
    | undefined;
  includeTitle: boolean;
}): string | null {
  const withStatus = (group?.issues ?? []).filter(
    (issue): issue is typeof issue & { status: StatusKind } => !!issue.status,
  );
  const top = withStatus
    .toSorted((a, b) => compareStatusWorstFirst({ a: a.status, b: b.status }))
    .at(0);
  if (!top) return null;
  const word = ISSUE_KIND_WORD[top.kind];
  const more = withStatus.length - 1;
  const base = includeTitle ? `${word}: ${top.title}` : word;
  return more > 0 && includeTitle ? `${base} (+${more} more)` : base;
}

/**
 * Per system, when its current problem began: the group's oldest known issue
 * `since`. `null` when the system has no dated issue; rows then show only the
 * status word. Same batched read as {@link verdictsFromGroups}.
 */
export function sinceFromGroups({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "systemId" | "since">>;
}): Map<string, Date | null> {
  return new Map(
    groups.map((group) => {
      const parsed = group.since ? new Date(group.since) : null;
      return [
        group.systemId,
        parsed && !Number.isNaN(parsed.getTime()) ? parsed : null,
      ];
    }),
  );
}

/**
 * Overlay the issue verdicts on rows that carry a measured health status: each
 * row's `status` becomes the resolved system status. Rows keep their order and
 * every other field.
 */
export function overlayStatusVerdicts<
  T extends { systemId: string; status: StatusKind },
>({
  items,
  verdicts,
}: {
  items: readonly T[];
  verdicts: ReadonlyMap<string, StatusKind | null> | undefined;
}): Array<Omit<T, "status"> & { status: StatusKind }> {
  return items.map((item) => ({
    ...item,
    status: resolveSystemStatus({
      issueStatus: verdicts?.get(item.systemId) ?? null,
      healthStatus: item.status,
    }),
  }));
}
