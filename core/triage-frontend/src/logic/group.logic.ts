import { formatNumber } from "@checkstack/ui";
import { STATUS_WORD } from "@checkstack/common";
import type {
  GetIssuesOutput,
  TriageAcknowledgement,
  TriageGroup,
  TriageIssue,
  TriageScopeInfo,
  TriageSeverity,
  TriageTask,
} from "@checkstack/triage-common";
import { countGroups } from "@checkstack/triage-common";
import { scopeSuffix } from "./scope.logic";

const SEVERITY_WORD: Readonly<Record<TriageSeverity, string>> = {
  critical: "Down",
  error: "Down",
  warn: "Degraded",
  info: "Watch",
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const elapsedMs = ({ since, now }: { since: string; now: Date }): number | null => {
  const start = Date.parse(since);
  if (Number.isNaN(start)) return null;
  return Math.max(0, now.getTime() - start);
};

/** Compact age for an issue row: "now", "34m", "3h", "2d". Empty when unknown. */
export function ageText({
  since,
  now,
}: {
  since: string | null;
  now: Date;
}): string {
  if (!since) return "";
  const ms = elapsedMs({ since, now });
  if (ms === null) return "";
  if (ms < MINUTE_MS) return "now";
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)}m`;
  if (ms < 2 * DAY_MS) return `${Math.floor(ms / HOUR_MS)}h`;
  return `${Math.floor(ms / DAY_MS)}d`;
}

/** The state word of a group: the status word, or the severity when neutral. */
export function groupStateWord({ group }: { group: TriageGroup }): string {
  return group.status
    ? STATUS_WORD[group.status]
    : SEVERITY_WORD[group.worstSeverity];
}

/** `1 alert` / `18 alerts`; strips a plural "s" for one. */
export function countWithUnit({
  count,
  unit,
}: {
  count: number;
  unit: string;
}): string {
  const word = count === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit;
  return `${formatNumber(count)} ${word}`;
}

/**
 * The folded-count column of an issue row: "3 checks" (issues folded into
 * it), "18 alerts" (its own folded count), "downstream of checkout-api"
 * (a dependency issue), "expected during maintenance". Empty when there is
 * nothing to say.
 */
export function issueFoldText({
  issue,
  systemNames,
}: {
  issue: TriageIssue;
  /** System id -> name, for "downstream of X". */
  systemNames: ReadonlyMap<string, string>;
}): string {
  const parts: string[] = [];
  if (issue.foldedIssueIds.length > 0) {
    parts.push(countWithUnit({ count: issue.foldedIssueIds.length, unit: "checks" }));
  }
  if (issue.foldedCount > 1) {
    parts.push(countWithUnit({ count: issue.foldedCount, unit: issue.foldedUnit }));
  }
  if (issue.causedBySystemId) {
    const name = systemNames.get(issue.causedBySystemId);
    parts.push(name ? `downstream of ${name}` : "downstream of another system");
  }
  if (issue.expectedDuringMaintenance) {
    parts.push("expected during maintenance");
  }
  return parts.join(" · ");
}

/** "Also affects 2 downstream systems", or empty. */
export function downstreamText({ group }: { group: TriageGroup }): string {
  const count = group.downstreamSystemIds.length;
  if (count === 0) return "";
  return `Also affects ${countWithUnit({ count, unit: "downstream systems" })}`;
}

/** "Acknowledged by Nico · 12m ago". */
export function acknowledgementText({
  acknowledgement,
  now,
}: {
  acknowledgement: TriageAcknowledgement;
  now: Date;
}): string {
  const age = ageText({ since: acknowledgement.at, now });
  const when = age === "" ? "" : age === "now" ? " · just now" : ` · ${age} ago`;
  return `Acknowledged by ${acknowledgement.byName}${when}`;
}

/**
 * "3 systems need attention · 1 acknowledged · worst first". Counted with
 * {@link countGroups} over the SAME groups the tone legend counts, so the
 * line, the legend's sum and the sidebar badge (the unacknowledged ones)
 * always agree. It counts systems, not issues: "7 open problems" next to a
 * list of 4 problems read as a contradiction (UX re-check M11).
 */
export function summaryText({
  groups,
}: {
  groups: GetIssuesOutput["groups"];
}): string {
  const { total, unacknowledged } = countGroups({ groups });
  if (total === 0) return "Nothing needs attention";
  const parts = [
    `${countWithUnit({ count: total, unit: "systems" })} ${total === 1 ? "needs" : "need"} attention`,
  ];
  const acknowledged = total - unacknowledged;
  if (acknowledged > 0) parts.push(`${acknowledged} acknowledged`);
  parts.push("worst first");
  return parts.join(" · ");
}

/** "38 systems in My teams are up"; null when the count is unknown or zero. */
export function healthyText({
  count,
  scope,
}: {
  count: number | null;
  scope: Pick<TriageScopeInfo, "id" | "label">;
}): string | null {
  if (count === null || count === 0) return null;
  const subject = countWithUnit({ count, unit: "systems" });
  return `${subject}${scopeSuffix({ scope })} ${count === 1 ? "is" : "are"} up`;
}

/** System id -> name over the groups (for "downstream of X"). */
export function systemNameMap({
  groups,
}: {
  groups: readonly TriageGroup[];
}): Map<string, string> {
  return new Map(groups.map((group) => [group.systemId, group.systemName]));
}

/** The words of one task kind, as the contributing source declared them. */
type TaskWords = Pick<TriageTask, "kindLabel" | "actionLabel">;

/**
 * What a linked task card says it opens ("Open the failed run"), so the card
 * reads as a way to fix the thing, not a dead box (UX critic M11). Pure.
 */
export function taskActionText({ task }: { task: Pick<TaskWords, "actionLabel"> }): string {
  return task.actionLabel ?? "View";
}

/**
 * Grid columns for the task strip: as many as there are tasks, at most three,
 * so one task spans the row instead of leaving two empty cells (UX critic
 * M11). Pure.
 */
export function taskGridColumns({ count }: { count: number }): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
}

/**
 * The strip's order (stable within a rank, so the backend's soonest-first
 * order is kept): by the `rank` each task kind declared, lower first.
 */
export function orderTasks<T extends Pick<TriageTask, "rank">>({
  tasks,
}: {
  tasks: readonly T[];
}): T[] {
  return tasks.toSorted((a, b) => a.rank - b.rank);
}

/**
 * "Maintenance in 2h" for a task whose kind declares a due noun and that has
 * a due time; otherwise the kind's own label ("Incident needs an update").
 */
export function taskKindText({
  task,
  now,
}: {
  task: Pick<TriageTask, "kindLabel" | "dueAt" | "dueNoun">;
  now: Date;
}): string {
  if (task.dueNoun && task.dueAt) {
    const due = Date.parse(task.dueAt);
    if (!Number.isNaN(due)) {
      const ms = due - now.getTime();
      if (ms <= 0) return `${task.dueNoun} starting now`;
      if (ms < HOUR_MS) return `${task.dueNoun} in ${Math.max(1, Math.round(ms / MINUTE_MS))}m`;
      if (ms < 48 * HOUR_MS) return `${task.dueNoun} in ${Math.round(ms / HOUR_MS)}h`;
      return `${task.dueNoun} in ${Math.round(ms / (24 * HOUR_MS))}d`;
    }
  }
  return task.kindLabel;
}

/** Moved to `@checkstack/triage-common` so other surfaces share it. */
export { isQualifiedRuleGranted } from "@checkstack/triage-common";
