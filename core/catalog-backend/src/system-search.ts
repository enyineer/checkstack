import type {
  BackendSearchProvider,
  FilterAccessibleIds,
} from "@checkstack/command-backend";

type SearchResult = Awaited<ReturnType<BackendSearchProvider["search"]>>[number];
import {
  catalogAccess,
  catalogRoutes,
  pluginMetadata,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";

/**
 * Command-palette search over catalog systems.
 *
 * The palette endpoint carries no contract access rule, so this MUST only
 * surface systems the CALLER may read (global rule, team grants, team-private
 * visibility; anonymous callers via the anonymous role) - enforced through the
 * caller-bound `filterAccessibleIds` the command registry hands every provider.
 */
export async function searchCatalogSystems({
  systems,
  query,
  filterAccessibleIds,
}: {
  systems: Array<{ id: string; name: string; description: string | null }>;
  query: string;
  filterAccessibleIds: FilterAccessibleIds;
}): Promise<SearchResult[]> {
  const q = query.toLowerCase();
  const matching = systems.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.description?.toLowerCase().includes(q),
  );
  if (matching.length === 0) return [];

  const readable = await filterAccessibleIds({
    pluginMetadata,
    rule: catalogAccess.system.read,
    ids: matching.map((s) => s.id),
  });

  return matching
    .filter((s) => readable.has(s.id))
    .map((s) => ({
      id: s.id,
      type: "entity" as const,
      title: s.name,
      subtitle: s.description ?? undefined,
      category: "Systems",
      iconName: "Activity",
      route: resolveRoute(catalogRoutes.routes.systemDetail, {
        systemId: s.id,
      }),
    }));
}
