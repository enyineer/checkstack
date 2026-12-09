import {
  filterCatalogIdsForCaller,
  type CatalogAccessAuth,
  type CatalogAccessCaller,
} from "./caller-access";

/**
 * Private systems propagate to the objects attached to them.
 *
 * An object linked to catalog systems (an incident, a maintenance, an SLO) is
 * visible to a caller when they can READ **any** of its linked systems; an
 * object linked to NO system has nothing to inherit and stays governed by its
 * own rules. Concretely, an incident attached only to a team-private system is
 * hidden from a caller who holds the global incident read rule but is not on a
 * team granted that system, while an incident that also touches a public
 * system stays visible (maintainer decision for multi-system objects: read =
 * any linked system).
 *
 * Handler-enforced counterpart of the system-scoped reads (`parentScope`); the
 * owning plugin supplies `loadSystemIds` (one set-based query for all ids).
 * Services are trusted. Fails CLOSED: an auth error hides every linked object.
 *
 * @returns the subset of `ids` the caller may see.
 */
export async function filterIdsBySystemVisibility({
  user,
  auth,
  ids,
  loadSystemIds,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  ids: Iterable<string>;
  /** Linked system ids per object id. Ids with no links may be absent. */
  loadSystemIds: (ids: string[]) => Promise<Map<string, string[]>>;
}): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  if (user?.type === "service") return new Set(unique);

  const links = await loadSystemIds(unique);
  const readable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    ids: [...links.values()].flat(),
  });
  return new Set(
    unique.filter((id) => {
      const systemIds = links.get(id) ?? [];
      return systemIds.length === 0 || systemIds.some((s) => readable.has(s));
    }),
  );
}

/** Single-object convenience over {@link filterIdsBySystemVisibility}. */
export async function canSeeBySystemVisibility({
  user,
  auth,
  id,
  loadSystemIds,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  id: string;
  loadSystemIds: (ids: string[]) => Promise<Map<string, string[]>>;
}): Promise<boolean> {
  const visible = await filterIdsBySystemVisibility({
    user,
    auth,
    ids: [id],
    loadSystemIds,
  });
  return visible.has(id);
}
