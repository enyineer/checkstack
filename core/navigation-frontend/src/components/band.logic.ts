/** An item with the link it opens. */
export interface BandEntry<T> {
  item: T;
  href: string;
}

/**
 * The band's entries: starred in their saved order, recent newest first
 * minus anything already starred; items no registered route can open are
 * dropped. Pure.
 */
export function bandItems<
  T extends { key: string; position: number; visitedAt: Date },
>({
  starred,
  recent,
  hrefOf,
}: {
  starred: readonly T[];
  recent: readonly T[];
  hrefOf: (item: T) => string | undefined;
}): { starredEntries: BandEntry<T>[]; recentEntries: BandEntry<T>[] } {
  const withHref = (items: readonly T[]) =>
    items.flatMap((item) => {
      const href = hrefOf(item);
      return href === undefined ? [] : [{ item, href }];
    });
  const starredKeys = new Set(starred.map((item) => item.key));
  return {
    starredEntries: withHref(
      starred.toSorted((a, b) => a.position - b.position),
    ),
    recentEntries: withHref(
      recent
        .filter((item) => !starredKeys.has(item.key))
        .toSorted((a, b) => b.visitedAt.getTime() - a.visitedAt.getTime()),
    ),
  };
}
