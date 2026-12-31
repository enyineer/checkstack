import type { MyFollow } from "@checkstack/notification-common";

/**
 * Heading for one kind of followed thing, from its resource kind:
 * "system" -> "Systems", "health-check" -> "Health checks",
 * "slo-digest" -> "SLO digests". Short words (3 letters or fewer) other than
 * the first are kept as acronyms; the first is upper-cased when it is one.
 */
export function kindHeading(resourceKind: string): string {
  const words = resourceKind.split(/[-_\s]+/).filter(Boolean);
  if (words.length === 0) return resourceKind;
  const last = words.length - 1;
  return words
    .map((word, i) => {
      const plural = i === last && !word.endsWith("s") ? `${word}s` : word;
      if (word.length <= 3 && words.length > 1) return plural.toUpperCase().replace(/S$/, "s");
      return i === 0 ? plural.charAt(0).toUpperCase() + plural.slice(1) : plural;
    })
    .join(" ");
}

/** Follows grouped by kind, "Everything" first, then kinds in a stable order. */
export function groupFollows(follows: readonly MyFollow[]): Array<{ heading: string; follows: MyFollow[] }> {
  const byKind = new Map<string, MyFollow[]>();
  for (const follow of follows) {
    const list = byKind.get(follow.targetLabel) ?? [];
    list.push(follow);
    byKind.set(follow.targetLabel, list);
  }
  return [...byKind.entries()]
    .toSorted(([a], [b]) => (a === "Everything" ? -1 : b === "Everything" ? 1 : a.localeCompare(b)))
    .map(([kind, list]) => ({
      heading: kind === "Everything" ? kind : kindHeading(kind),
      follows: list.toSorted((x, y) => x.label.localeCompare(y.label)),
    }));
}
