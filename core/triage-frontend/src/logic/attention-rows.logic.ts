import type { TriageGroup } from "@checkstack/triage-common";
import { isQualifiedRuleGranted } from "@checkstack/triage-common";

/**
 * Pure model of the "Needs attention" rows (C): which rows come first, where
 * a row leads, and which platform problems are not already in the table.
 */

/**
 * Rows in display order: unacknowledged systems first, acknowledged ones
 * after (they are dimmed: somebody has them). Within each part the backend's
 * worst-first order is kept.
 */
export function orderRows({
  groups,
}: {
  groups: readonly TriageGroup[];
}): TriageGroup[] {
  return [
    ...groups.filter((group) => !group.acknowledgement),
    ...groups.filter((group) => group.acknowledgement),
  ];
}

/** Where a row's primary click target leads, and what it is called. */
export interface PrimaryTarget {
  kind: "problem" | "primary-action" | "system";
  label: string;
  href: string;
}

const canOpen = ({
  accessRule,
  grantedRules,
}: {
  accessRule: string | undefined;
  grantedRules: readonly string[];
}): boolean =>
  !accessRule ||
  isQualifiedRuleGranted({ granted: grantedRules, ruleId: accessRule });

/**
 * The primary click target of a row: the open problem page of its first issue
 * that has one (`problemHref`), else its open incident, else the system. A
 * link whose page the caller may not open (the issue's `accessRule` is not
 * granted) is skipped, so nobody is sent to an "Access denied" page. Null
 * when the row leads nowhere.
 */
export function primaryTarget({
  group,
  grantedRules,
}: {
  group: Pick<TriageGroup, "issues" | "systemHref">;
  grantedRules: readonly string[];
}): PrimaryTarget | null {
  for (const issue of group.issues) {
    if (issue.problemHref && canOpen({ accessRule: issue.accessRule, grantedRules })) {
      return { kind: "problem", label: "Open problem", href: issue.problemHref };
    }
  }
  for (const issue of group.issues) {
    if (
      issue.primaryActionLabel !== undefined &&
      issue.href &&
      canOpen({ accessRule: issue.accessRule, grantedRules })
    ) {
      return { kind: "primary-action", label: issue.primaryActionLabel, href: issue.href };
    }
  }
  if (group.systemHref) {
    return { kind: "system", label: "Open system", href: group.systemHref };
  }
  return null;
}

/**
 * Platform problems (those not tied to any system) minus any whose system is
 * already a row in the table, so a problem is never shown twice. The backend
 * `withoutSystem` filter already excludes system problems; this is the guard
 * that keeps the guarantee even if a problem gains a system later.
 */
export function dedupePlatformProblems<
  T extends { systemId: string | null },
>({
  problems,
  tableSystemIds,
  limit,
}: {
  problems: readonly T[];
  tableSystemIds: ReadonlySet<string>;
  limit: number;
}): T[] {
  return problems
    .filter(
      (problem) =>
        problem.systemId === null || !tableSystemIds.has(problem.systemId),
    )
    .slice(0, limit);
}
