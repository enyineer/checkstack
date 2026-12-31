/**
 * Format a count with its noun: `1 run` / `3 runs`.
 *
 * Every count the UI prints goes through this helper, so no surface ever shows
 * "1 runs" or "Delete 1 systems". The plural form defaults to the singular plus
 * "s"; irregular nouns ("series", "people") pass `plural` explicitly.
 *
 * @example
 * ```ts
 * countLabel({ count: 1, singular: "run" }); // "1 run"
 * countLabel({ count: 3, singular: "run" }); // "3 runs"
 * countLabel({ count: 2, singular: "series", plural: "series" }); // "2 series"
 * countLabel({ count: 8640, singular: "run" }); // "8,640 runs"
 * ```
 */
export function countLabel({
  count,
  singular,
  plural = `${singular}s`,
}: {
  count: number;
  /** The singular noun ("run", "system", "series"). */
  singular: string;
  /** The plural noun; defaults to `singular + "s"`. */
  plural?: string;
}): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : plural}`;
}
