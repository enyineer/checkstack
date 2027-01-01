/**
 * What the system page and the preview say when a source of the situation could
 * not be read (an error or the hub's time budget): never an all clear. Every
 * source names itself (`sourceLabels`); this file knows none of them.
 */

export interface CoverageInput {
  /** `coverage.failedSources` of the situation. */
  failedSources: readonly string[];
  /** `coverage.sourceLabels` of the situation. */
  sourceLabels?: Readonly<Record<string, string>>;
  /** `failedSources` of the open issues (`<pluginId>.<source>` ids). */
  failedIssueSources?: readonly string[];
  /** `sourceLabels` of the open issues. */
  issueSourceLabels?: Readonly<Record<string, string>>;
}

/** For an id that carries no label (an answer from before an upgrade). */
const UNNAMED = "another source";

function names({
  ids,
  labels,
}: {
  ids: readonly string[];
  labels: Readonly<Record<string, string>>;
}): string[] {
  return [...new Set(ids.map((id) => labels[id] ?? UNNAMED))];
}

function sentenceList(words: string[]): string {
  const last = words.at(-1) ?? "";
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} and ${last}`
    : last;
}

export function coverageWarning({
  failedSources,
  sourceLabels = {},
  failedIssueSources = [],
  issueSourceLabels = {},
}: CoverageInput): string | undefined {
  const unread = names({ ids: failedSources, labels: sourceLabels });
  // An issue source of a plugin that already failed above is not named twice.
  const unchecked = names({
    ids: failedIssueSources.filter(
      (id) =>
        // id-display: matching an issue source to its plugin, never shown
        !failedSources.includes(id.split(".")[0] ?? id),
    ),
    labels: issueSourceLabels,
  });
  const parts = [
    ...(unread.length > 0 ? [`Could not read ${sentenceList(unread)}.`] : []),
    // Issue source labels are titles ("Dependency problems"): a list, not prose.
    ...(unchecked.length > 0 ? [`Not checked: ${unchecked.join(", ")}.`] : []),
  ];
  return parts.length > 0
    ? `${parts.join(" ")} Problems may be missing here.`
    : undefined;
}
