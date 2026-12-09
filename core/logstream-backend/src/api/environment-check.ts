import type { RpcClient } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { createEnvironmentValidator } from "@checkstack/telemetry-backend";

/**
 * Catalog-backed stream environment gate: an id is valid when the catalog's
 * `getEnvironment` read returns a record for it. Without an RPC client (unit
 * tests) every id is accepted.
 */
export function createCatalogEnvironmentValidator({
  rpcClient,
}: {
  rpcClient: RpcClient | undefined;
}) {
  return createEnvironmentValidator({
    environmentExists: async (environmentId) => {
      if (!rpcClient) return true;
      const environment = await rpcClient
        .forPlugin(CatalogApi)
        .getEnvironment({ environmentId });
      return environment !== null;
    },
  });
}
