import type {
  OptionsPage,
  OptionsResolverArgs,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";

/** Systems offered before the picker has to search on the server. */
const STATE_ENTITY_PAGE_SIZE = 200;

/**
 * Options of the automation `state` condition's entity picker: the systems the
 * signed-in user can read (systems are the entities whose live health state a
 * `state` condition reads). Config fields holding a system id use
 * `field.resource` instead and need no list here. `listSystems` filters by a
 * name `query` and caps at `limit`, so a catalog larger than one page is
 * searched on the server as the user types (`truncated`).
 */
export async function resolveStateEntityOptions({
  rpcApi,
  query,
  limit = STATE_ENTITY_PAGE_SIZE,
}: OptionsResolverArgs): Promise<OptionsPage> {
  const { systems } = await rpcApi
    .forPlugin(CatalogApi)
    .listSystems({ query: query?.trim() || undefined, limit });
  const items = systems
    .map((system) => ({
      value: system.id,
      label: system.name,
      description: system.id,
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
  return { items, ...(systems.length >= limit ? { truncated: true } : {}) };
}
