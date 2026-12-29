import {
  COVERAGE_GAP_PARAM,
  parseCoverageGapParams,
  type CoverageGapParams,
} from "@checkstack/triage-common";

/** How the Systems page words one coverage gap: the chip, and what to do about it. */
export interface CoverageGapCopy {
  /** The removable filter chip, sentence case ("Without owning team"). */
  chip: string;
  /** One line: what the gap means and how to fix it. */
  explanation: string;
}

/**
 * Copy of the gaps the platform's own plugins contribute. Another plugin's gap
 * falls back to a label made from its id (see {@link coverageGapCopy}); the
 * list still filters correctly, only the explanation is generic.
 */
const KNOWN_GAP_COPY: Readonly<Record<string, CoverageGapCopy>> = {
  "catalog.no-owner": {
    chip: "Without owning team",
    explanation:
      "No team owns these systems. Assign an owning team on the system's Access tab.",
  },
  "healthcheck.no-checks": {
    chip: "Without checks",
    explanation:
      "No enabled health check watches these systems. Assign a check on the system's Checks tab.",
  },
  "oncall.unreachable-people": {
    chip: "On-call people no channel reaches",
    explanation:
      "Alerts of these systems go to somebody who only sees them in the app. Ask the on-call people to set up a channel in their notification settings.",
  },
  "notification.no-alert-route": {
    chip: "Without alert route",
    explanation:
      "Nobody would be told when these systems have a problem. Follow a system, or have a team with a verified channel follow it.",
  },
};

export function coverageGapCopy({ gapId }: { gapId: string }): CoverageGapCopy {
  const known = KNOWN_GAP_COPY[gapId];
  if (known) return known;
  // A qualified id is `<pluginId>.<gap>`: word the gap part.
  const words = gapId
    .slice(gapId.indexOf(".") + 1)
    .replaceAll("-", " ")
    .trim();
  return {
    chip: words.charAt(0).toUpperCase() + words.slice(1),
    explanation: "These systems have this coverage gap.",
  };
}

/** The coverage filter of the page URL (`?coverage=...`), or `undefined` when none. */
export function parseCoverageFilter({
  params,
}: {
  params: URLSearchParams;
}): CoverageGapParams | undefined {
  return parseCoverageGapParams({ params });
}

/** The URL without the coverage filter (its scope and environment go with it). */
export function withoutCoverageFilter({
  params,
}: {
  params: URLSearchParams;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of Object.values(COVERAGE_GAP_PARAM)) next.delete(key);
  return next;
}

/** Keep the systems whose id is in `ids`; order is kept. */
export function filterSystemsByIds<T extends { id: string }>({
  systems,
  ids,
}: {
  systems: readonly T[];
  ids: readonly string[];
}): T[] {
  const wanted = new Set(ids);
  return systems.filter((system) => wanted.has(system.id));
}
