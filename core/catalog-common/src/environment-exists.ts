import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "./rpc-contract";

type CatalogClient = InferClient<typeof CatalogApi>;

/**
 * Whether an environment id names a catalog environment, for plugins that
 * store an `environmentId` (telemetry streams, ...) and must refuse an
 * unknown one. Pass the result to the platform's environment validator.
 * Without a client (unit tests) every id is accepted.
 */
export function catalogEnvironmentExists({
  client,
}: {
  client: CatalogClient | undefined;
}): (environmentId: string) => Promise<boolean> {
  return async (environmentId) => {
    if (!client) return true;
    const environment = await client.getEnvironment({ environmentId });
    return environment !== null;
  };
}
