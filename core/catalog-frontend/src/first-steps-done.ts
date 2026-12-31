import { usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";

/**
 * Done detection of the "Add a system" First steps step: done once the catalog
 * has a system. It is the entities query Home already makes, so it adds no new
 * request. Returns `undefined` while it is not known: loading, or the read
 * failed. Nobody is told to add a first system because a server did not answer.
 * Somebody who may not read systems has none to show (not done).
 */
export function useHasSystem(): boolean | undefined {
  const catalogClient = usePluginClient(CatalogApi);
  const read = catalogClient.getEntities.useGatedQuery(
    {},
    { staleTime: 30_000 },
  );
  if (read.state === "loading" || read.state === "error") return undefined;
  if (read.state !== "ready") return false;
  return read.data.systems.length > 0;
}
