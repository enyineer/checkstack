import { formatDuration } from "@checkstack/common";
import {
  SEVERITY_RANK,
  groupTone,
  isQualifiedRuleGranted,
  type GetIssuesOutput,
  type TriageGroup,
  type TriageSpanningIssue,
  type TriageTone,
} from "@checkstack/triage-common";

/**
 * Pure model of the "Needs attention" rows (C): what gets a row, which come
 * first, where a row leads, and which platform problems are not already listed.
 */

/** One row of "Needs attention": an incident once, or a system with its own problems. */
export type AttentionRow =
  | {
      kind: "issue";
      /** `issue:<spanning id>`, never a system id. */
      id: string;
      tone: TriageTone;
      issue: TriageSpanningIssue;
      /**
       * Listed systems whose ONLY problem is this incident. They have no row of
       * their own: the incident's details show them, with their actions.
       */
      systems: TriageGroup[];
    }
  | { kind: "system"; id: string; tone: TriageTone; group: TriageGroup };

/** The rows of the list: what nobody has yet, and what somebody is handling. */
export interface AttentionRows {
  open: AttentionRow[];
  handled: AttentionRow[];
}

const TONE_RANK: Readonly<Record<TriageTone, number>> = { error: 3, warn: 2, info: 1 };

const severityOf = (row: AttentionRow): number =>
  SEVERITY_RANK[row.kind === "issue" ? row.issue.severity : row.group.worstSeverity];

const outsideScope = (row: AttentionRow): number =>
  row.kind === "issue" && !row.issue.inScope ? 1 : 0;

/** Down before Degraded before Watch, then urgency, then the person's own scope, then incidents. */
function compareRows(a: AttentionRow, b: AttentionRow): number {
  return (
    TONE_RANK[b.tone] - TONE_RANK[a.tone] ||
    severityOf(b) - severityOf(a) ||
    outsideScope(a) - outsideScope(b) ||
    Number(b.kind === "issue") - Number(a.kind === "issue")
  );
}

/**
 * The ONE list of what needs attention: incidents and systems together, worst
 * first (the backend's order breaks ties). A system whose problems are all
 * listed incidents gets no second row for the same fact. Pure.
 */
export function buildAttentionRows({
  data,
}: {
  data: Pick<GetIssuesOutput, "groups" | "spanningIssues">;
}): AttentionRows {
  const listed = new Map(
    data.spanningIssues.map((issue) => [issue.id, { issue, systems: [] as TriageGroup[] }]),
  );
  const rows: AttentionRow[] = [];
  const systemRows: AttentionRow[] = [];
  for (const group of data.groups) {
    const home = group.issues.every(
      (issue) => issue.spanningId !== undefined && listed.has(issue.spanningId),
    )
      ? listed.get(group.issues[0]?.spanningId ?? "")
      : undefined;
    if (home) home.systems.push(group);
    else {
      systemRows.push({ kind: "system", id: group.systemId, tone: groupTone({ group }), group });
    }
  }
  for (const { issue, systems } of listed.values()) {
    rows.push({
      kind: "issue",
      id: `issue:${issue.id}`,
      tone: groupTone({ group: { status: issue.status, worstSeverity: issue.severity } }),
      issue,
      systems,
    });
  }
  const sorted = [...rows, ...systemRows].toSorted(compareRows);
  const isHandled = (row: AttentionRow): boolean =>
    (row.kind === "issue" ? row.issue : row.group).acknowledgement !== null;
  return {
    open: sorted.filter((row) => !isHandled(row)),
    handled: sorted.filter((row) => isHandled(row)),
  };
}

/** The rows a tone filter keeps; every row when no filter is set. */
export function filterRowsByTone({
  rows,
  tone,
}: {
  rows: readonly AttentionRow[];
  tone: TriageTone | null;
}): AttentionRow[] {
  return tone === null ? [...rows] : rows.filter((row) => row.tone === tone);
}

/** The name a row goes by: the incident's title or the system's name. */
export function rowName({ row }: { row: AttentionRow }): string {
  return row.kind === "issue" ? row.issue.title : row.group.systemName;
}

/** "checkout-api", "checkout-api and payments", "checkout-api, payments and 3 more". */
export function affectedText({
  names,
  total,
}: {
  names: readonly string[];
  total: number;
}): string {
  const more = total - names.length;
  if (more > 0) return `${names.join(", ")} and ${more} more`;
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** An incident nobody updated for this long says so. */
export const STALE_UPDATE_AFTER_MS = 30 * 60_000;

/** "No update for 1 h", or null while the last update is recent (or unknown). */
export function staleUpdateText({
  updatedAt,
  now,
}: {
  updatedAt: string | null;
  now: Date;
}): string | null {
  if (!updatedAt) return null;
  const ms = now.getTime() - Date.parse(updatedAt);
  if (Number.isNaN(ms) || ms < STALE_UPDATE_AFTER_MS) return null;
  return `No update for ${formatDuration({ ms, style: "compact", smallest: "min", maxParts: 1 })}`;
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
 * that has one (`problemHref`), else its own action (an incident that has a
 * row of its own is not repeated here), else the system. A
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
      return { kind: "problem", label: "View problem", href: issue.problemHref };
    }
  }
  for (const issue of group.issues) {
    if (
      issue.primaryActionLabel !== undefined &&
      issue.spanningId === undefined &&
      issue.href &&
      canOpen({ accessRule: issue.accessRule, grantedRules })
    ) {
      return { kind: "primary-action", label: issue.primaryActionLabel, href: issue.href };
    }
  }
  if (group.systemHref) {
    return { kind: "system", label: "View system", href: group.systemHref };
  }
  return null;
}

/** The primary click target of any row; an incident leads to its own page. */
export function rowTarget({
  row,
  grantedRules,
}: {
  row: AttentionRow;
  grantedRules: readonly string[];
}): PrimaryTarget | null {
  if (row.kind === "system") return primaryTarget({ group: row.group, grantedRules });
  const { issue } = row;
  if (!issue.href || !canOpen({ accessRule: issue.accessRule, grantedRules })) return null;
  return {
    kind: "primary-action",
    label: issue.actionLabel ?? `View ${issue.kindLabel.toLowerCase()}`,
    href: issue.href,
  };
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
