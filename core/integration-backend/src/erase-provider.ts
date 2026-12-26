/**
 * The registry boundary for integration providers: a typed
 * `IntegrationProvider<TConnection>` is checked here with its full generic and
 * erased to the form the registry stores. The erased functions parse raw
 * connection config through the provider's own schema before they call the
 * typed definition, so no caller ever casts a definition (or a connection
 * config) to a hand-written type.
 */
import {
  parseConnectionConfig,
  type IntegrationProvider,
} from "@checkstack/integration-backend-api";
import type { ErasedIntegrationProvider } from "./provider-types";

/**
 * Check a provider definition with its full connection type and return the
 * erased form the registry stores. `integrationProviderExtensionPoint.register`
 * calls this for you; call it yourself only when registering into a registry
 * directly (tests).
 */
export function eraseIntegrationProvider<TConnection>(
  provider: IntegrationProvider<TConnection>,
): ErasedIntegrationProvider {
  const {
    config,
    documentation,
    testConnection,
    getConnectionOptions,
    ...metadata
  } = provider;

  const erased: ErasedIntegrationProvider = {
    ...metadata,
    config,
    documentation,
    definition: provider,
  };

  if (testConnection) {
    erased.testConnection = async ({ config: raw }) =>
      testConnection.call(provider, {
        config: parseConnectionConfig({ config, raw, providerId: provider.id }),
      });
  }

  if (getConnectionOptions) {
    erased.getConnectionOptions = async ({
      providerId,
      getConnectionWithCredentials: getRawConnection,
      ...params
    }) =>
      getConnectionOptions.call(provider, {
        ...params,
        getConnectionWithCredentials: async (connectionId) => {
          const connection = await getRawConnection(connectionId);
          // A connection of another provider is "not found" here: parsing it
          // with this provider's schema would only produce a confusing error.
          if (!connection || connection.providerId !== providerId) {
            return;
          }
          return {
            config: parseConnectionConfig({
              config,
              raw: connection.config,
              providerId,
            }),
          };
        },
      });
  }

  return erased;
}
