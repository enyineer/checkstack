/** One resource a picker offers. */
export interface PickableResource {
  id: string;
  name: string;
}

/** A selected resource as the picker shows it. */
export interface SelectedResource {
  id: string;
  /** `null` when the person may not read it (shown by id). */
  name: string | null;
  /** The person may still pick it (false: kept visible, labelled). */
  accessible: boolean;
}

/** One page of search results. */
export interface ResourcePage {
  items: PickableResource[];
  hasMore: boolean;
}

/** The selected ids of a single or multiple value. */
export function selectedIds(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  if (typeof value === "string") return value === "" ? [] : [value];
  return value.filter((id) => id !== "");
}

/** Append a page to the loaded results, dropping duplicate ids. */
export function appendPage({
  loaded,
  page,
}: {
  loaded: readonly PickableResource[];
  page: readonly PickableResource[];
}): PickableResource[] {
  const seen = new Set(loaded.map((item) => item.id));
  const out = [...loaded];
  for (const item of page) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** The next value after picking `id`: replaces for single, toggles for multiple. */
export function nextValue({
  value,
  id,
  multiple,
}: {
  value: string | readonly string[] | undefined;
  id: string;
  multiple: boolean;
}): string | string[] | undefined {
  if (!multiple) return id;
  const ids = selectedIds(value);
  return ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id];
}

/** The value after removing `id`. */
export function removeValue({
  value,
  id,
  multiple,
}: {
  value: string | readonly string[] | undefined;
  id: string;
  multiple: boolean;
}): string | string[] | undefined {
  if (!multiple) return undefined;
  return selectedIds(value).filter((existing) => existing !== id);
}

/** How a selected resource reads: its name, or its id when not readable. */
export function selectedLabel(selected: SelectedResource): string {
  return selected.name ?? selected.id;
}

/** Page size of {@link searchLocalResources}. */
export const LOCAL_RESOURCE_PAGE_SIZE = 50;

/**
 * One page of an in-memory list for a `ResourcePicker`, for the few short
 * lists the caller already holds (the caller's own teams, the environments a
 * scope source offers). Sorted by name, filtered by a case-insensitive
 * substring of the query. Resources on the server use a server-side search
 * (`ScopedResourcePicker`) instead.
 */
export function searchLocalResources({
  items,
  query,
  offset,
  pageSize = LOCAL_RESOURCE_PAGE_SIZE,
}: {
  items: readonly PickableResource[];
  query: string;
  offset: number;
  pageSize?: number;
}): ResourcePage {
  const needle = query.trim().toLowerCase();
  const matching = items
    .filter((item) => needle === "" || item.name.toLowerCase().includes(needle))
    .toSorted((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
    );
  return {
    items: matching.slice(offset, offset + pageSize),
    hasMore: offset + pageSize < matching.length,
  };
}

/**
 * The selection over an in-memory list: an id no longer in the list stays
 * visible as not accessible, so an edit never silently drops it.
 */
export function resolveLocalResources({
  items,
  ids,
}: {
  items: readonly PickableResource[];
  ids: readonly string[];
}): SelectedResource[] {
  const byId = new Map(items.map((item) => [item.id, item.name]));
  return ids.map((id) => {
    const name = byId.get(id);
    return name === undefined
      ? { id, name: null, accessible: false }
      : { id, name, accessible: true };
  });
}
