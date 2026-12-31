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

/**
 * Ids of every resource item per resource type, sorted and de-duplicated, so
 * a decorator can issue one bulk read for the whole band (see
 * `NavItemDecoratorContext.siblingIds`). Pure.
 */
export function siblingIdsByType({
  items,
}: {
  items: ReadonlyArray<{
    target:
      | { kind: "resource"; resourceType: string; resourceId: string }
      | { kind: "page" };
  }>;
}): Map<string, readonly string[]> {
  const ids = new Map<string, Set<string>>();
  for (const { target } of items) {
    if (target.kind !== "resource") continue;
    const set = ids.get(target.resourceType) ?? new Set<string>();
    set.add(target.resourceId);
    ids.set(target.resourceType, set);
  }
  return new Map(
    [...ids].map(([type, set]) => [type, [...set].toSorted()] as const),
  );
}

/**
 * The key order after moving `activeKey` to the position of `overKey`
 * (drag or keyboard reordering). Unknown keys leave the order unchanged. Pure.
 */
export function moveKey({
  keys,
  activeKey,
  overKey,
}: {
  keys: readonly string[];
  activeKey: string;
  overKey: string;
}): string[] {
  const from = keys.indexOf(activeKey);
  const to = keys.indexOf(overKey);
  if (from === -1 || to === -1 || from === to) return [...keys];
  const next = [...keys];
  next.splice(from, 1);
  next.splice(to, 0, activeKey);
  return next;
}

/**
 * Entries in a locally chosen key order (the optimistic order while a
 * reorder is saving). Entries missing from `order` keep their relative order
 * after the listed ones. Pure.
 */
export function applyOrder<T extends { item: { key: string } }>({
  entries,
  order,
}: {
  entries: readonly T[];
  order: readonly string[] | undefined;
}): T[] {
  if (!order) return [...entries];
  const rank = new Map(order.map((key, index) => [key, index] as const));
  return entries.toSorted(
    (a, b) =>
      (rank.get(a.item.key) ?? Number.MAX_SAFE_INTEGER) -
      (rank.get(b.item.key) ?? Number.MAX_SAFE_INTEGER),
  );
}
