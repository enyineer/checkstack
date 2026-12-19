/**
 * Readable names for the triage source ids Home reports as "not checked".
 *
 * The backend sends a label for every source it reports (`sourceLabels` on
 * `getIssues`), taken from the title each plugin registers, so this package
 * needs no list of other plugins' ids. The fallback only covers a response
 * without labels.
 */

/** `my-source_id` -> `My source id`: the fallback for an unlabelled id. */
function humanize({ sourceId }: { sourceId: string }): string {
  const words = sourceId.replaceAll(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The readable title of one triage source id. */
export function sourceTitle({
  sourceId,
  labels,
}: {
  sourceId: string;
  labels?: Readonly<Record<string, string>>;
}): string {
  return labels?.[sourceId] ?? humanize({ sourceId });
}

/** A comma-separated list of readable source titles, in the given order. */
export function sourceTitles({
  sourceIds,
  labels,
}: {
  sourceIds: string[];
  labels?: Readonly<Record<string, string>>;
}): string {
  return sourceIds
    .map((sourceId) => sourceTitle({ sourceId, labels }))
    .join(", ");
}
