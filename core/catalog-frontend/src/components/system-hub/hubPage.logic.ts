import type { StatusKind } from "@checkstack/common";
import type { SystemSituation } from "@checkstack/catalog-common";

/** A group a system belongs to, as `catalog.getSystemGroups` returns it. */
export interface HubGroupRef {
  id: string;
  name: string;
  sortOrder: number;
}

/**
 * The group shown in the breadcrumb (Systems > group > system). A system may
 * belong to several groups; the crumb shows the FIRST by the persisted browse
 * order (`sortOrder`, the order Groups are listed in), ties by name, so the
 * crumb is stable and matches where the group sits in the Groups page. Pure.
 */
export function pickBreadcrumbGroup({
  groups,
}: {
  groups: readonly HubGroupRef[] | undefined;
}): HubGroupRef | undefined {
  if (!groups || groups.length === 0) return undefined;
  return groups.toSorted(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  )[0];
}

/**
 * Which section of a tab a `?kind=` deep link points at: the section whose
 * title matches the kind, case-insensitively ("maintenance" -> the
 * Maintenance section of the Incidents tab). Returns the section's id.
 */
export function pickFocusedSection({
  kind,
  sections,
}: {
  kind: string | null;
  sections: readonly { id: string; title?: string }[];
}): string | undefined {
  const wanted = kind?.trim().toLowerCase();
  if (!wanted) return undefined;
  return sections.find(
    (section) => section.title?.trim().toLowerCase() === wanted,
  )?.id;
}

/** Longest SLO name list in the summary. */
const MAX_SLO_NAMES = 3;

/**
 * One short line on the system's situation for the Assistant ("down since
 * 13:48 · INC-208 investigating · 2 SLOs breaching: Availability, Latency").
 * It is a hint the page already shows; the Assistant confirms with its tools.
 * `status` is the banner status (triage-first), falling back to the
 * situation's own. Returns undefined while nothing is known yet. Pure.
 */
export function buildSituationSummary({
  status,
  situation,
  formatTime,
}: {
  status: StatusKind | undefined;
  situation: SystemSituation | undefined;
  formatTime: (date: Date) => string;
}): string | undefined {
  if (!status && !situation) return undefined;
  const parts: string[] = [];
  const effective = status ?? situation?.status;
  if (effective) {
    const word = effective === "nodata" ? "no data" : effective;
    const since =
      situation?.since && effective !== "up"
        ? ` since ${formatTime(situation.since)}`
        : "";
    parts.push(`${word}${since}`);
  }
  const incident =
    situation?.response.incidents.find((i) => i.forcesStatus) ??
    situation?.response.incidents[0];
  if (incident) {
    parts.push(`${incident.reference} ${incident.status}`);
  }
  const breaching = (situation?.failing ?? []).filter(
    (item) => item.kind === "slo" && item.status === "down",
  );
  if (breaching.length > 0) {
    const names = breaching
      .slice(0, MAX_SLO_NAMES)
      .map((item) => item.name)
      .join(", ");
    const more =
      breaching.length > MAX_SLO_NAMES
        ? ` and ${breaching.length - MAX_SLO_NAMES} more`
        : "";
    parts.push(
      `${breaching.length} ${breaching.length === 1 ? "SLO" : "SLOs"} breaching: ${names}${more}`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
