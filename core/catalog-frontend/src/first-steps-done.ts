import { usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";

/**
 * Done detection of the "Add a system" First steps step: done once the catalog
 * has a system. It is the entities query Home already makes, so it adds no new
 * request. Returns `undefined` while loading; a failed, denied or disabled read
 * counts as not done (the step stays offered, never falsely checked off).
 */
export function useHasSystem(): boolean | undefined {
  const catalogClient = usePluginClient(CatalogApi);
  const read = catalogClient.getEntities.useGatedQuery(
    {},
    { staleTime: 30_000 },
  );
  if (read.state === "loading") return undefined;
  if (read.state !== "ready") return false;
  return read.data.systems.length > 0;
}
