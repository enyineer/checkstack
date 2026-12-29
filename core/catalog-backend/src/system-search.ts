import type {
  ProviderSearchResult,
  SearchContext,
} from "@checkstack/command-backend-api";
import {
  containsPattern,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  catalogAccess,
  catalogRoutes,
  pluginMetadata,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import { asc, ilike, or, sql } from "drizzle-orm";
import * as schema from "./schema";

/** Matches read per round. */
const MATCH_PAGE_SIZE = 200;

export interface SystemSearchRow {
  id: string;
  name: string;
  description: string | null;
}

/** One page of the systems whose name or description contains the query. */
export type ReadSystemMatches = (args: {
  query: string;
  limit: number;
  offset: number;
}) => Promise<SystemSearchRow[]>;

/** Name matches first, then description matches; each by name. */
export function createSystemMatchReader({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ReadSystemMatches {
  return ({ query, limit, offset }) => {
    const pattern = containsPattern(query);
    return db
      .select({
        id: schema.systems.id,
        name: schema.systems.name,
        description: schema.systems.description,
      })
      .from(schema.systems)
      .where(
        query === ""
          ? undefined
          : or(
              ilike(schema.systems.name, pattern),
              ilike(schema.systems.description, pattern),
            ),
      )
      .orderBy(
        sql`CASE WHEN ${schema.systems.name} ILIKE ${pattern} THEN 0 ELSE 1 END`,
        asc(schema.systems.name),
        asc(schema.systems.id),
      )
      .limit(limit)
      .offset(offset);
  };
}

/**
 * Command-palette search over catalog systems.
 *
 * The palette endpoint carries no contract access rule, so this MUST only
 * surface systems the CALLER may read (global rule, team grants, team-private
 * visibility; anonymous callers via the anonymous role) - enforced through the
 * caller-bound `filterAccessibleIds` the command registry hands every provider.
 * It reads matches page by page until `limit` readable ones are found, so
 * neither a large catalog nor many hidden matches empty the result.
 */
export async function searchCatalogSystems({
  readMatches,
  query,
  context: { filterAccessibleIds, limit, signal },
}: {
  readMatches: ReadSystemMatches;
  query: string;
  context: Pick<SearchContext, "filterAccessibleIds" | "limit" | "signal">;
}): Promise<ProviderSearchResult[]> {
  const found: SystemSearchRow[] = [];
  for (let offset = 0; found.length < limit; offset += MATCH_PAGE_SIZE) {
    signal.throwIfAborted();
    const matching = await readMatches({
      query,
      limit: MATCH_PAGE_SIZE,
      offset,
    });
    if (matching.length === 0) break;
    const readable = await filterAccessibleIds({
      pluginMetadata,
      rule: catalogAccess.system.read,
      ids: matching.map((s) => s.id),
    });
    found.push(...matching.filter((s) => readable.has(s.id)));
    if (matching.length < MATCH_PAGE_SIZE) break;
  }

  return found.slice(0, limit).map((s) => ({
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
