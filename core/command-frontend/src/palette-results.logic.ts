/**
 * The order of the palette's result sources. Client-side slot sources (the
 * navigation plugin's Recent rows) lead while the query is empty, so opening
 * the palette shows where the user just was; once the user types, pages come
 * first and slot rows follow, then the backend search. Pure.
 */
export function mergePaletteResults<T>({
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
  return query.trim() === ""
    ? [...slot, ...pages, ...backend]
    : [...pages, ...slot, ...backend];
}
