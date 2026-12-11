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
