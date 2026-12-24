import {
  SEVERITY_RANK,
  SPANNING_SYSTEMS_SHOWN,
  type TriageAcknowledgement,
  type TriageIssue,
  type TriageIssueDraft,
  type TriageSpanningIssue,
} from "@checkstack/triage-common";
import { STATUS_RANK } from "@checkstack/common";
import { filterByEnvironment, spanningIdOf, type SourceDrafts } from "./aggregate";

/**
 * Pure: the issues that affect several systems (open incidents), each once.
 *
 * They are built from the SAME gated issues and read filter as the listed
 * groups, so an incident never names a system, or exists at all, for someone
 * who may not read it. Outside the scope only urgent ones are listed, a few,
 * worst first: enough that an outage elsewhere is seen, never a second list.
 */

/** Incidents from outside the scope that are listed at most. */
export const SPANNING_OUTSIDE_SCOPE_MAX = 5;

/** The words only a kind that spans systems carries, by spanning id. */
export type SpanningDetails = ReadonlyMap<
  string,
  Pick<TriageIssueDraft, "severityLabel" | "updatedAt">
>;

export function spanningDetailsOf({
  sources,
}: {
  sources: readonly Pick<SourceDrafts, "sourceId" | "drafts">[];
}): SpanningDetails {
  const details = new Map<
    string,
    Pick<TriageIssueDraft, "severityLabel" | "updatedAt">
  >();
  for (const { sourceId, drafts } of sources) {
    for (const { dedupeKey, severityLabel, updatedAt } of drafts) {
      if (severityLabel === undefined && updatedAt === undefined) continue;
      details.set(spanningIdOf({ sourceId, dedupeKey }), { severityLabel, updatedAt });
    }
  }
  return details;
}

const statusRank = (status: TriageIssue["status"]): number =>
  status ? STATUS_RANK[status] : -1;

const isUrgent = ({ severity }: Pick<TriageIssue, "severity">): boolean =>
  severity === "critical" || severity === "error";

function latest(
  acknowledgements: readonly TriageAcknowledgement[],
): TriageAcknowledgement | null {
  return acknowledgements.toSorted((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

export function buildSpanningIssues({
  issuesBySystem,
  details,
  scopeSystemIds,
  environmentId,
  nameOf,
  acknowledgementOf,
  isSnoozed,
}: {
  /** The gated issues of every system the caller can read. */
  issuesBySystem: ReadonlyMap<string, readonly TriageIssue[]>;
  details: SpanningDetails;
  /** `null` = everything is in scope. */
  scopeSystemIds: ReadonlySet<string> | null;
  environmentId: string | null | undefined;
  nameOf: (systemId: string) => string;
  acknowledgementOf: (systemId: string) => TriageAcknowledgement | null;
  /** The caller hid the system for now. */
  isSnoozed: (systemId: string) => boolean;
}): TriageSpanningIssue[] {
  const byId = new Map<string, TriageIssue[]>();
  for (const issues of issuesBySystem.values()) {
    for (const issue of filterByEnvironment({ issues, environmentId })) {
      if (issue.spanningId === undefined) continue;
      const parts = byId.get(issue.spanningId) ?? [];
      parts.push(issue);
      byId.set(issue.spanningId, parts);
    }
  }

  const listed: TriageSpanningIssue[] = [];
  for (const [id, parts] of byId) {
    const systemIds = [...new Set(parts.map((part) => part.systemId))];
    if (systemIds.every((systemId) => isSnoozed(systemId))) continue;
    const inScope =
      scopeSystemIds === null ||
      systemIds.some((systemId) => scopeSystemIds.has(systemId));
    const worst = parts.toSorted(
      (a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        statusRank(b.status) - statusRank(a.status),
    )[0];
    if (!inScope && !isUrgent(worst)) continue;
    // Systems of the scope first, so "Affects X" names one the person knows.
    const systems = systemIds
      .map((systemId) => ({ id: systemId, name: nameOf(systemId) }))
      .toSorted(
        (a, b) =>
          Number(scopeSystemIds?.has(b.id) ?? false) -
            Number(scopeSystemIds?.has(a.id) ?? false) ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id),
      );
    const acknowledgements = systemIds.map((systemId) => acknowledgementOf(systemId));
    const handled = acknowledgements.filter((entry) => entry !== null);
    const known = details.get(id);
    listed.push({
      id,
      source: worst.source,
      kind: worst.kind,
      kindLabel: worst.kindLabel,
      severity: worst.severity,
      ...(known?.severityLabel ? { severityLabel: known.severityLabel } : {}),
      status: worst.status,
      title: worst.title,
      ...(worst.reference ? { reference: worst.reference } : {}),
      since: parts.map((part) => part.since).filter((since) => since !== null).toSorted()[0] ?? null,
      updatedAt: known?.updatedAt ?? null,
      ...(worst.href ? { href: worst.href } : {}),
      ...(worst.accessRule ? { accessRule: worst.accessRule } : {}),
      ...(worst.primaryActionLabel ? { actionLabel: worst.primaryActionLabel } : {}),
      systems: systems.slice(0, SPANNING_SYSTEMS_SHOWN),
      systemCount: systems.length,
      inScope,
      acknowledgement:
        handled.length === acknowledgements.length ? latest(handled) : null,
    });
  }

  const sorted = listed.toSorted(
    (a, b) =>
      Number(b.inScope) - Number(a.inScope) ||
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      (a.since ?? "\uFFFF").localeCompare(b.since ?? "\uFFFF") ||
      a.id.localeCompare(b.id),
  );
  const inside = sorted.filter((issue) => issue.inScope);
  const outside = sorted.filter(
    (issue) => !issue.inScope && issue.acknowledgement === null,
  );
  return [...inside, ...outside.slice(0, SPANNING_OUTSIDE_SCOPE_MAX)];
}

/** Every problem of the system is one of the listed spanning issues. */
export function isExplainedBySpanning({
  issues,
  listedIds,
}: {
  issues: readonly TriageIssue[];
  listedIds: ReadonlySet<string>;
}): boolean {
  return (
    issues.length > 0 &&
    issues.every(
      (issue) => issue.spanningId !== undefined && listedIds.has(issue.spanningId),
    )
  );
}
