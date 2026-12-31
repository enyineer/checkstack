import type { PaletteSlotResult } from "@checkstack/frontend-api";

/** How many Recent rows the palette shows. */
export const PALETTE_RECENT_LIMIT = 8;

/** Source id of the Recent rows in the palette. */
export const RECENT_PALETTE_SOURCE_ID = "navigation.recent";

/**
 * The palette rows for the user's Recent items: newest first, only items a
 * registered route can open, and (once the user types) only those whose label
 * contains the query. The server already hides resources the user can no
 * longer read, so every label here is safe to show. Pure.
 */
export function recentPaletteResults({
  items,
  hrefOf,
  query,
  limit = PALETTE_RECENT_LIMIT,
}: {
  items: ReadonlyArray<{ key: string; label: string; visitedAt: Date }>;
  hrefOf: (item: { key: string }) => string | undefined;
  query: string;
  limit?: number;
}): PaletteSlotResult[] {
  const needle = query.trim().toLowerCase();
  const results: PaletteSlotResult[] = [];
  const newestFirst = items.toSorted(
    (a, b) => b.visitedAt.getTime() - a.visitedAt.getTime(),
  );
  for (const item of newestFirst) {
    if (needle.length > 0 && !item.label.toLowerCase().includes(needle)) {
      continue;
    }
    const route = hrefOf(item);
    if (route === undefined) continue;
    results.push({
      id: `recent:${item.key}`,
      type: "entity",
      title: item.label,
      iconName: "Clock",
      category: "Recent",
      route,
    });
    if (results.length >= limit) break;
  }
  return results;
}
