import { compareSeverity, type ProblemSeverity } from "./schemas";

/** One active problem of a system that has a responder. */
export interface ResponderRow {
  systemId: string;
  responderUserId: string;
  severity: ProblemSeverity;
  openedAt: Date;
  id: string;
}

/** The responder Home shows for a system, and how many other people handle its problems. */
export interface SystemResponderSummary {
  userId: string;
  /** Distinct OTHER people responding to the system's other open problems. */
  others: number;
}

/**
 * The responder of a system with several open problems: the person handling
 * the MOST SEVERE problem (the longest-open one on a tie, then the lowest id),
 * plus the number of other distinct people handling its other problems, so
 * Home can say "Ada +1 other" instead of silently naming one of them.
 */
export function summarizeSystemResponders({
  rows,
}: {
  rows: readonly ResponderRow[];
}): Map<string, SystemResponderSummary> {
  const bySystem = new Map<string, ResponderRow[]>();
  for (const row of rows) {
    bySystem.set(row.systemId, [...(bySystem.get(row.systemId) ?? []), row]);
  }
  const out = new Map<string, SystemResponderSummary>();
  for (const [systemId, list] of bySystem) {
    const [lead] = list.toSorted(
      (a, b) =>
        compareSeverity({ a: b.severity, b: a.severity }) ||
        a.openedAt.getTime() - b.openedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
    if (!lead) continue;
    const others = new Set(list.map((row) => row.responderUserId));
    others.delete(lead.responderUserId);
    out.set(systemId, { userId: lead.responderUserId, others: others.size });
  }
  return out;
}
