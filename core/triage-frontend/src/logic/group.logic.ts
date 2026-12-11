import { STATUS_WORD } from "@checkstack/common";
import type {
  GetIssuesOutput,
  TriageAcknowledgement,
  TriageGroup,
  TriageIssue,
  TriageIssueKind,
  TriageScope,
  TriageSeverity,
  TriageTask,
} from "@checkstack/triage-common";
import { scopeSuffix } from "./scope.logic";

/** The row label of each issue kind (sentence case). */
export const KIND_LABEL: Readonly<Record<TriageIssueKind, string>> = {
  check: "Check",
  incident: "Incident",
  slo: "SLO",
  anomaly: "Anomaly",
  maintenance: "Maintenance",
  dependency: "Dependency",
  log_pattern: "Log pattern",
  metric: "Metric",
  trace: "Trace",
  automation: "Automation",
  other: "Other",
};

const SEVERITY_WORD: Readonly<Record<TriageSeverity, string>> = {
  critical: "Critical",
  error: "Failing",
  warn: "Warning",
  info: "Notice",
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
  return `${count.toLocaleString("en-US")} ${word}`;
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

/** A group's primary action: its open incident when it has one, else the system. */
export interface PrimaryAction {
  label: string;
  href: string;
}

export function primaryAction({
  group,
}: {
  group: TriageGroup;
}): PrimaryAction | null {
  const incident = group.issues.find(
    (issue) => issue.kind === "incident" && issue.href,
  );
  if (incident?.href) return { label: "Open incident", href: incident.href };
  if (group.systemHref) return { label: "Open system", href: group.systemHref };
  return null;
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

/** "6 open problems on 3 systems · 41 alerts folded into them · worst first". */
export function summaryText({
  totals,
}: {
  totals: GetIssuesOutput["totals"];
}): string {
  if (totals.systems === 0) return "Nothing needs attention";
  const parts = [
    `${countWithUnit({ count: totals.issues, unit: "open problems" })} on ${countWithUnit({
      count: totals.systems,
      unit: "systems",
    })}`,
  ];
  if (totals.folded > totals.issues) {
    parts.push(`${countWithUnit({ count: totals.folded, unit: "alerts" })} folded into them`);
  }
  parts.push("worst first");
  return parts.join(" · ");
}

/** "38 systems in My teams are up"; null when the count is unknown or zero. */
export function healthyText({
  count,
  scope,
}: {
  count: number | null;
  scope: TriageScope;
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

const TASK_KIND_LABEL: Readonly<Record<string, string>> = {
  follow_up: "Your follow-up",
  on_call: "Your on-call",
  maintenance_soon: "Maintenance soon",
  maintenance_upcoming: "Upcoming maintenance",
  incident_needs_update: "Incident needs an update",
  automation_failed: "Automation failed",
};

/** The visible call to action of a task that links somewhere. */
const TASK_ACTION_LABEL: Readonly<Record<string, string>> = {
  follow_up: "Open system",
  on_call: "Open system",
  maintenance_soon: "Open maintenance",
  maintenance_upcoming: "Open maintenance",
  incident_needs_update: "Post an update",
  automation_failed: "Open the failed run",
};

/**
 * What a linked task card says it opens ("Open the failed run"), so the card
 * reads as a way to fix the thing, not a dead box (UX critic M11). Pure.
 */
export function taskActionText({ kind }: { kind: string }): string {
  return TASK_ACTION_LABEL[kind] ?? "Open";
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

/** Strip order: follow-ups, then upcoming maintenance, then on-call, then the rest. */
const TASK_KIND_ORDER: Readonly<Record<string, number>> = {
  follow_up: 0,
  maintenance_soon: 1,
  maintenance_upcoming: 2,
  on_call: 3,
};

/**
 * The strip's order (stable within a kind, so the backend's soonest-first
 * order is kept): follow-ups, upcoming maintenance, on-call, then the rest.
 */
export function orderTasks<T extends Pick<TriageTask, "kind">>({
  tasks,
}: {
  tasks: readonly T[];
}): T[] {
  const rank = (task: T) => TASK_KIND_ORDER[task.kind] ?? 4;
  return tasks.toSorted((a, b) => rank(a) - rank(b));
}

/** "Maintenance in 2 h" / "Incident needs an update" / a humanized kind. */
export function taskKindText({
  task,
  now,
}: {
  task: Pick<TriageTask, "kind" | "dueAt">;
  now: Date;
}): string {
  if (
    (task.kind === "maintenance_soon" || task.kind === "maintenance_upcoming") &&
    task.dueAt
  ) {
    const due = Date.parse(task.dueAt);
    if (!Number.isNaN(due)) {
      const ms = due - now.getTime();
      if (ms <= 0) return "Maintenance starting now";
      if (ms < HOUR_MS) return `Maintenance in ${Math.max(1, Math.round(ms / MINUTE_MS))} min`;
      if (ms < 48 * HOUR_MS) return `Maintenance in ${Math.round(ms / HOUR_MS)} h`;
      return `Maintenance in ${Math.round(ms / (24 * HOUR_MS))} d`;
    }
  }
  const known = TASK_KIND_LABEL[task.kind];
  if (known) return known;
  const words = task.kind.replaceAll("_", " ").trim();
  return words.length === 0 ? "Task" : words[0].toUpperCase() + words.slice(1);
}

/** Moved to `@checkstack/triage-common` so other surfaces share it. */
export { isQualifiedRuleGranted } from "@checkstack/triage-common";
