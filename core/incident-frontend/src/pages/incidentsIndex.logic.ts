import type { IncidentSeverity, IncidentStatus } from "@checkstack/incident-common";
import { incidentSeverityRank } from "../utils/badges.logic";

/**
 * Pure helpers for the Incidents index (the one page that lists incidents for
 * everyone and adds the management controls for those who may manage).
 */

/** Accessible label of the sidebar badge. */
export function openIncidentBadgeLabel({ count }: { count: number }): string {
  return `${count} open ${count === 1 ? "incident" : "incidents"}`;
}

/**
 * The short incident id (`INC-<n>`, PLAN.md M12). Incidents carry no number
 * yet; when the backend adds one this starts rendering it, and until then the
 * row shows nothing instead of an invented id.
 */
export function incidentDisplayId({
  incident,
}: {
  incident: { id: string; number?: number | null };
}): string | undefined {
  return typeof incident.number === "number" && incident.number > 0
    ? `INC-${incident.number}`
    : undefined;
}

/** Keep only incidents that affect the given system (all when none given). */
export function filterBySystem<T extends { systemIds: string[] }>({
  items,
  systemId,
}: {
  items: readonly T[];
  systemId: string | undefined;
}): T[] {
  if (!systemId) return [...items];
  return items.filter((item) => item.systemIds.includes(systemId));
}

/** What needs somebody first: open before resolved, then the worst, then the newest. */
export function byUrgency<
  T extends { status: IncidentStatus; severity: IncidentSeverity; createdAt: Date | string },
>({ items }: { items: readonly T[] }): T[] {
  const over = (item: T) => (item.status === "resolved" ? 1 : 0);
  const started = (item: T) => new Date(item.createdAt).getTime();
  return items.toSorted(
    (a, b) =>
      over(a) - over(b) ||
      // Once it is over, when it happened matters more than how bad it was.
      (over(a) === 0 ? incidentSeverityRank[a.severity] - incidentSeverityRank[b.severity] : 0) ||
      started(b) - started(a),
  );
}
