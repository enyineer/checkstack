import type { ReadCoverage } from "@checkstack/frontend-api";

/** The slice of a `triage.getIssues` result the coverage wording reads. */
export interface IssuesCoverage {
  inaccessibleSources: readonly string[];
  failedSources: readonly string[];
  sourceLabels?: Readonly<Record<string, string>>;
}

/** `my-source_id` -> `My source id`: the fallback for an unlabelled id. */
function sourceTitle({
  sourceId,
  labels,
}: {
  sourceId: string;
  labels?: Readonly<Record<string, string>>;
}): string {
  const label = labels?.[sourceId];
  if (label) return label;
  const words = sourceId.replaceAll(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Every source answered, so "no problems" covers everything the caller sees. */
export function isCompleteCoverage({ data }: { data: IssuesCoverage }): boolean {
  return data.inaccessibleSources.length === 0 && data.failedSources.length === 0;
}

/**
 * PURE: the "Not checked (...)" note for the sources the issues read could
 * not cover (not visible to the caller, or failed), else `null`. A source that
 * was not checked is never read as "clear".
 */
export function coverageNote({ data }: { data: IssuesCoverage }): string | null {
  const titles = (ids: readonly string[]) =>
    ids.map((sourceId) => sourceTitle({ sourceId, labels: data.sourceLabels })).join(", ");
  const parts: string[] = [];
  if (data.inaccessibleSources.length > 0) {
    parts.push(`not visible to you: ${titles(data.inaccessibleSources)}`);
  }
  if (data.failedSources.length > 0) {
    parts.push(`could not be read: ${titles(data.failedSources)}`);
  }
  if (parts.length === 0) return null;
  return `Not checked (${parts.join("; ")}). Problems there are not shown.`;
}

/**
 * PURE: the headline of the "no problems" hero. "All clear" only when every
 * source answered and the caller sees every system; otherwise the honest,
 * narrower claim.
 */
export function allClearWording({
  systemsCount,
  complete,
  scope,
}: {
  /** `null` when the server cannot tell how many systems are healthy. */
  systemsCount: number | null;
  complete: boolean;
  scope: ReadCoverage;
}): { badge: string; sentence: string } {
  const systems = systemsCount === 1 ? "system" : "systems";
  const seen = scope === "visible" ? " you can see" : "";
  if (!complete || systemsCount === null) {
    return {
      badge: "No problems found",
      sentence:
        systemsCount === null
          ? `No problems found for the systems${seen} in the sources that were checked.`
          : `No problems found for the ${systemsCount} ${systems}${seen} in the sources that were checked.`,
    };
  }
  return {
    badge: scope === "visible" ? "No problems found" : "All clear",
    sentence:
      scope === "visible"
        ? `All ${systemsCount} ${systems} you can see are healthy.`
        : `All ${systemsCount} ${systems} are healthy. Nothing needs your attention right now.`,
  };
}
