import {
  listAccessibleInBatches,
  type ResolvedResource,
  type ResourceResolver,
} from "@checkstack/backend-api";
import { PICK_FETCH_CAP } from "./pick-resources";

/** How many matches are looked at, one attempt after the other. */
const SEARCH_LIMITS = [50, 500, 5000, PICK_FETCH_CAP];

/**
 * The first `limit` matches the caller is permitted, for a search that knows
 * nothing about access. It asks for more matches until enough are permitted,
 * the search has no more, or the largest limit is reached.
 */
export async function searchPermitted({
  search,
  permit,
  limit,
}: {
  search: (limit: number) => ReturnType<ResourceResolver["search"]>;
  /** The ids of these the caller may use. */
  permit: (ids: string[]) => Promise<string[]>;
  limit: number;
}): Promise<ResolvedResource[]> {
  const asked = new Set<string>();
  const permitted = new Set<string>();
  let results: ResolvedResource[] = [];
  for (const searchLimit of SEARCH_LIMITS) {
    const { items } = await search(searchLimit);
    const fresh = items.map(({ id }) => id).filter((id) => !asked.has(id));
    // A search with a smaller limit of its own returns the same again.
    if (fresh.length === 0) break;
    for (const id of fresh) asked.add(id);
    const accessible = await listAccessibleInBatches({ objectIds: fresh, list: permit });
    for (const id of accessible) permitted.add(id);
    results = items.filter(({ id }) => permitted.has(id));
    if (results.length >= limit || items.length < searchLimit) break;
  }
  return results.slice(0, limit);
}
