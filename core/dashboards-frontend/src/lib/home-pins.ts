import { HOME_MAX_PINS } from "@checkstack/dashboards-common";

/**
 * Pure edits of a Home pin list (ordered dashboard ids). Every edit returns
 * the COMPLETE new list, which is what `setMyHomePins` / `setGlobalHomePins`
 * take, so editing the organization's default pins as a user simply saves
 * the edited copy as the user's own list.
 */

/** Append dashboards that are not pinned yet, keeping the list under the cap. */
export function addPins({
  ids,
  add,
}: {
  ids: readonly string[];
  add: readonly string[];
}): string[] {
  const next = [...ids];
  for (const id of add) {
    if (!next.includes(id)) next.push(id);
  }
  return next.slice(0, HOME_MAX_PINS);
}

/** Drop one dashboard from the list. */
export function removePin({
  ids,
  id,
}: {
  ids: readonly string[];
  id: string;
}): string[] {
  return ids.filter((candidate) => candidate !== id);
}

/**
 * Move one dashboard up (`-1`) or down (`1`). Moving past either end leaves
 * the list unchanged.
 */
export function movePin({
  ids,
  id,
  delta,
}: {
  ids: readonly string[];
  id: string;
  delta: -1 | 1;
}): string[] {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  next[from] = ids[to];
  next[to] = id;
  return next;
}

/** Whether `ids` can take more pins. */
export function canAddPins({ ids }: { ids: readonly string[] }): boolean {
  return ids.length < HOME_MAX_PINS;
}
