import type { StatusKind } from "@checkstack/common";
import type { SystemSituation } from "@checkstack/catalog-common";

/** A group a system belongs to, as `catalog.listSystemGroups` returns it. */
export interface HubGroupRef {
  id: string;
  name: string;
  sortOrder: number;
}

/**
 * The breadcrumb for a system's group(s): the first group by browse order
 * links to the Systems list filtered to it (`?group=<id>`, the list's own
 * group facet), and any further groups ride along as `more` so the shell can
 * show a "+N" menu. `undefined` when the system is in no group. Pure.
 */
export function groupCrumb({
  groups,
  systemsPath,
}: {
  groups: readonly HubGroupRef[] | undefined;
  /** Resolved path of the Systems list. */
  systemsPath: string;
}): { label: string; to: string; more?: Array<{ label: string; to: string }> } | undefined {
  if (!groups || groups.length === 0) return undefined;
  const ordered = groups.toSorted(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  const toGroup = (group: HubGroupRef) => ({
    label: group.name,
    to: `${systemsPath}?group=${encodeURIComponent(group.id)}`,
  });
  const [first, ...rest] = ordered;
  return rest.length > 0
    ? { ...toGroup(first), more: rest.map((group) => toGroup(group)) }
    : toGroup(first);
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
