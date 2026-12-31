/** What the merge needs to know about a palette row. */
export interface MergeablePaletteResult {
  type: string;
  route?: string;
  title?: string;
}

/** A route without its `#fragment` (a field anchor on the same page). */
function pageOf(route: string): string {
  const hash = route.indexOf("#");
  return hash === -1 ? route : route.slice(0, hash);
}

/** Entities (systems, incidents, ...) shown before the user types anything. */
export const EMPTY_QUERY_ENTITY_LIMIT = 5;

/**
 * The order of the palette's result sources. Pure.
 *
 * - Client-side slot sources (the navigation plugin's Recent rows) lead while
 *   the query is empty, so opening the palette shows where the user just was;
 *   then the commands, and only a few entities (an empty query used to list
 *   every system before any command, UX critic M6).
 * - Once the user types, pages come first, slot rows follow, then the backend
 *   search.
 * - One row per destination: a row whose route an earlier row already opens is
 *   dropped (the same page used to appear under Pages, Settings and a plugin's
 *   command, "Theme" three times), and so is a row with the same title on the
 *   same page (a field anchor named like its section, UX re-check M6).
 */
export function mergePaletteResults<T extends MergeablePaletteResult>({
  query,
  slot,
  pages,
  backend,
}: {
  query: string;
  slot: readonly T[];
  pages: readonly T[];
  backend: readonly T[];
}): T[] {
  const ordered =
    query.trim() === ""
      ? [
          ...slot,
          ...pages,
          ...backend.filter((row) => row.type !== "entity"),
          ...backend
            .filter((row) => row.type === "entity")
            .slice(0, EMPTY_QUERY_ENTITY_LIMIT),
        ]
      : [...pages, ...slot, ...backend];
  const seenRoutes = new Set<string>();
  const seenTitledPages = new Set<string>();
  return ordered.filter((row) => {
    if (row.route === undefined) return true;
    const titledPage =
      row.title === undefined
        ? undefined
        : `${row.title.trim().toLowerCase()}\u0000${pageOf(row.route)}`;
    if (seenRoutes.has(row.route)) return false;
    if (titledPage !== undefined && seenTitledPages.has(titledPage)) return false;
    seenRoutes.add(row.route);
    if (titledPage !== undefined) seenTitledPages.add(titledPage);
    return true;
  });
}
