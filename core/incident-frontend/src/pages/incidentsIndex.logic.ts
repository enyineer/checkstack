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

/**
 * The system an index link narrows to. `?system=` is the canonical param;
 * `?systemId=` is what the old management URL and the system page's "Report
 * incident" link sent, so both are accepted.
 */
export function systemFilterFromSearch({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): string | undefined {
  return (
    searchParams.get("system") ?? searchParams.get("systemId") ?? undefined
  );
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
