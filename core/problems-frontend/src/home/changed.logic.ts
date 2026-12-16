import { formatDuration } from "@checkstack/common";
import {
  compareSeverity,
  type ProblemSummary,
} from "@checkstack/problems-common";

/** The longest window "Changed" looks back, whatever the last visit was. */
export const CHANGED_WINDOW_MS = 24 * 60 * 60_000;

/** Items listed per group before the rest is only counted. */
export const CHANGED_ITEMS_PER_GROUP = 5;

export interface ChangedWindow {
  /** What the read sends as `changedSince`. */
  since: Date;
  /** "since your last visit 3h ago" or "in the last 24h". */
  label: string;
}

/**
 * The window to report on: since the previous Home visit, capped to the last
 * 24 hours. A first visit (no previous time), a clock-skewed future time or a
 * visit older than a day all read "in the last 24h".
 */
export function changedWindow({
  previousVisitAt,
  now,
}: {
  previousVisitAt: string | null;
  now: Date;
}): ChangedWindow {
  const floor = now.getTime() - CHANGED_WINDOW_MS;
  const previous = previousVisitAt ? new Date(previousVisitAt).getTime() : Number.NaN;
  if (!Number.isFinite(previous) || previous <= floor || previous > now.getTime()) {
    return { since: new Date(floor), label: "in the last 24h" };
  }
  const ago = formatDuration({
    ms: now.getTime() - previous,
    style: "compact",
    smallest: "min",
    maxParts: 1,
  });
  return { since: new Date(previous), label: `since your last visit ${ago} ago` };
}

export type ChangedKind = "new" | "recovered" | "escalated";

/** The slice of a problem the grouping reads. */
export type ChangedProblem = Pick<
  ProblemSummary,
  "id" | "title" | "severity" | "state" | "openedAt" | "closedAt" | "href" | "systemId"
>;

export interface ChangedGroup<T extends ChangedProblem> {
  kind: ChangedKind;
  label: string;
  /** Every problem in the group (the count). */
  count: number;
  /** At most {@link CHANGED_ITEMS_PER_GROUP}, most important first. */
  items: T[];
}

const KIND_LABEL: Record<ChangedKind, string> = {
  new: "New",
  recovered: "Recovered",
  escalated: "Escalated",
};

/**
 * Which group a problem that changed since `since` belongs to: Recovered when
 * it closed in the window, New when it opened in it, otherwise Escalated (it
 * was already open and got worse or came back).
 */
export function changedKindOf({
  problem,
  since,
}: {
  problem: Pick<ChangedProblem, "openedAt" | "closedAt">;
  since: Date;
}): ChangedKind {
  const sinceMs = since.getTime();
  if (problem.closedAt && new Date(problem.closedAt).getTime() >= sinceMs) {
    return "recovered";
  }
  if (new Date(problem.openedAt).getTime() >= sinceMs) return "new";
  return "escalated";
}

/**
 * Group the changed problems as New / Recovered / Escalated (in that order,
 * empty groups left out). Inside a group the most severe come first, then the
 * most recent.
 */
export function groupChanged<T extends ChangedProblem>({
  problems,
  since,
}: {
  problems: readonly T[];
  since: Date;
}): ChangedGroup<T>[] {
  const buckets: Record<ChangedKind, T[]> = { new: [], recovered: [], escalated: [] };
  for (const problem of problems) {
    buckets[changedKindOf({ problem, since })].push(problem);
  }
  const eventTime = (problem: T, kind: ChangedKind): number =>
    new Date(
      kind === "recovered" && problem.closedAt ? problem.closedAt : problem.openedAt,
    ).getTime();
  return (["new", "recovered", "escalated"] as const)
    .filter((kind) => buckets[kind].length > 0)
    .map((kind) => ({
      kind,
      label: KIND_LABEL[kind],
      count: buckets[kind].length,
      items: buckets[kind]
        .toSorted(
          (a, b) =>
            compareSeverity({ a: b.severity, b: a.severity }) ||
            eventTime(b, kind) - eventTime(a, kind),
        )
        .slice(0, CHANGED_ITEMS_PER_GROUP),
    }));
}

/** "2 new · 1 recovered" for the collapsed row; empty when nothing changed. */
export function changedSummary({
  groups,
}: {
  groups: readonly Pick<ChangedGroup<ChangedProblem>, "kind" | "count">[];
}): string {
  return groups.map((group) => `${group.count} ${group.kind}`).join(" · ");
}
