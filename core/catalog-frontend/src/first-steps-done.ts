import { usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";

/**
 * Done detection of the "Add a system" First steps step: done once the catalog
 * has a system. It is the entities query Home already makes, so it adds no new
 * request. Returns `undefined` while loading (a failed request counts as not done).
 */
export function useHasSystem(): boolean | undefined {
  const catalogClient = usePluginClient(CatalogApi);
  const { data, isLoading, isError } = catalogClient.getEntities.useQuery(
    {},
    { staleTime: 30_000 },
  );
  if (isLoading) return undefined;
  if (isError) return false;
  return (data?.systems.length ?? 0) > 0;
}
