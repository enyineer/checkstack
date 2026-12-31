import type { RpcClient } from "@checkstack/backend-api";
import { IntegrationApi } from "@checkstack/integration-common";
import type { ConnectionDirectory } from "./template-requirements";

/**
 * The template gallery's view of the instance's integration connections,
 * read through the integration plugin's contract with the trusted service
 * client. Only existence and provider names are read - never a connection's
 * name or config - so serving it to every automation reader leaks nothing.
 * Reads go to the shared database on every call, so every pod answers alike.
 */
export function createIntegrationConnectionDirectory({
  rpcClient,
}: {
  rpcClient: RpcClient;
}): ConnectionDirectory {
  const integration = () => rpcClient.forPlugin(IntegrationApi);
  return {
    async providerNames() {
      const providers = await integration().listProviders();
      return new Map(providers.map((p) => [p.qualifiedId, p.displayName]));
    },
    async hasConnection(providerId) {
      const connections = await integration().listConnectionSummaries({
        providerId,
      });
      return connections.length > 0;
    },
  };
}
