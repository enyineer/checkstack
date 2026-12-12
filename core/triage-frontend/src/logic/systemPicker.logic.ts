import type { SelectedResource } from "@checkstack/ui";

/**
 * PURE: remember the names of every system the user has seen, so a picked
 * system keeps its name after a later search no longer lists it.
 */
export function rememberNames({
  known,
  systems,
}: {
  known: ReadonlyMap<string, string>;
  systems: ReadonlyArray<{ id: string; name: string }>;
}): Map<string, string> {
  const next = new Map(known);
  for (const system of systems) next.set(system.id, system.name);
  return next;
}

/**
 * PURE: the picked systems as the picker shows them. A system no search has
 * listed yet has no known name and is shown by id; it stays pickable (the
 * server validates the scope on create).
 */
export function resolveRememberedSystems({
  ids,
  names,
}: {
  ids: readonly string[];
  names: ReadonlyMap<string, string>;
}): SelectedResource[] {
  return ids.map((id) => ({ id, name: names.get(id) ?? null, accessible: true }));
}
