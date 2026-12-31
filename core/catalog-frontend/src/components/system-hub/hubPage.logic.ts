import { coverageWarning } from "./situationCoverage.logic";
import { countLabel, type StatusKind } from "@checkstack/common";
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

/** The most SLOs the summary names. */
const MAX_SLOS = 3;

/**
 * One short line on the system's situation for the Assistant ("down since
 * 13:48 · INC-208 investigating · SLO missed: up 99.5% of the last 30 days,
 * target 99.9%").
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
  // An SLO item says its whole sentence in `lastResult`.
  const slos = (situation?.failing ?? []).filter((item) => item.kind === "slo");
  parts.push(...slos.slice(0, MAX_SLOS).map((item) => item.lastResult ?? item.name));
  if (slos.length > MAX_SLOS) parts.push(countLabel({ count: slos.length - MAX_SLOS, singular: "more SLO" }));
  const unread = coverageWarning({
    failedSources: situation?.coverage.failedSources ?? [],
    sourceLabels: situation?.coverage.sourceLabels,
  });
  if (unread) parts.push(unread);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
