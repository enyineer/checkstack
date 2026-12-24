import { formatNumber, formatRelativeTime } from "@checkstack/ui";
import { formatDuration, STATUS_WORD } from "@checkstack/common";
import type {
  TriageGroup,
  TriageIssue,
  TriageTask,
} from "@checkstack/triage-common";
import { TRIAGE_TONE_BUCKETS } from "@checkstack/triage-common";

const MINUTE_MS = 60_000;

const elapsedMs = ({ since, now }: { since: string; now: Date }): number | null => {
  const start = Date.parse(since);
  if (Number.isNaN(start)) return null;
  return Math.max(0, now.getTime() - start);
};

/** Compact age for an issue row: "now", "34 min", "3 h", "2 days". Empty when unknown. */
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
  return formatDuration({ ms, style: "compact", smallest: "min", maxParts: 1 });
}

/**
 * The state word of a group: its status word, else "Watch". The urgency alone
 * never says "Down": only a status does.
 */
export function groupStateWord({
  group,
}: {
  group: Pick<TriageGroup, "status">;
}): string {
  return group.status ? STATUS_WORD[group.status] : TRIAGE_TONE_BUCKETS.info.label;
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
 * "Maintenance in 2 h" for a task whose kind declares a due noun and that has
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
      if (ms < MINUTE_MS) return `${task.dueNoun} in under 1 min`;
      return `${task.dueNoun} ${formatRelativeTime(due, { now })}`;
    }
  }
  return task.kindLabel;
}

const words = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The muted note at the end of a task row: when it is due, or what kind of task
 * it is. Null when the title already says it ("Your on-call" next to "You are on
 * call for X"), so a row never repeats itself.
 */
export function taskNoteText({
  task,
  now,
}: {
  task: Pick<TriageTask, "title" | "kindLabel" | "dueAt" | "dueNoun">;
  now: Date;
}): string | null {
  const note = taskKindText({ task, now });
  if (note !== task.kindLabel) return note;
  // "Your on-call" / "Your follow-up": who it is for is the card's title.
  const said = new Set(words(task.title));
  const news = words(note).filter((word) => word !== "your" && !said.has(word));
  return news.length === 0 ? null : note;
}

/** Moved to `@checkstack/triage-common` so other surfaces share it. */
export { isQualifiedRuleGranted } from "@checkstack/triage-common";
