/**
 * The registry boundary for integration providers: a typed
 * `IntegrationProvider<TConnection>` is checked here with its full generic and
 * erased to the form the registry stores. The erased functions parse raw
 * connection config through the provider's own schema before they call the
 * typed definition, so no caller ever casts a definition (or a connection
 * config) to a hand-written type.
 */
import { z } from "zod";
import { parseStoredConfig, type Versioned } from "@checkstack/backend-api";
import type {
  ErasedIntegrationProvider,
  IntegrationProvider,
} from "./provider-types";

/** A stored or submitted connection config does not match its provider's schema. */
export class ConnectionConfigInvalidError extends Error {
  constructor({ providerId, issues }: { providerId: string; issues: string }) {
    super(`Invalid connection config for provider ${providerId}: ${issues}`);
    this.name = "ConnectionConfigInvalidError";
  }
}

/**
 * Parse a connection config through the provider's versioned schema. Bound
 * violations of a value stored before a limit was tightened are tolerated
 * (`parseStoredConfig`); any other mismatch throws
 * {@link ConnectionConfigInvalidError}. The error names field paths and zod
 * messages only, never the (credential-bearing) values.
 */
export function parseConnectionConfig<TConnection>({
  config,
  raw,
  providerId,
}: {
  config: Versioned<TConnection>;
  raw: unknown;
  providerId: string;
}): TConnection {
  try {
    return parseStoredConfig({ schema: config.schema, data: raw });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new ConnectionConfigInvalidError({ providerId, issues });
    }
    throw error;
  }
}

/**
 * Check a provider definition with its full connection type and return the
 * erased form the registry stores. `integrationProviderExtensionPoint.register`
 * calls this for you; call it yourself only when registering into a registry
 * directly (tests).
 */
export function defineIntegrationProvider<TConnection>(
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

  if (config && testConnection) {
    erased.testConnection = async (raw) =>
      testConnection.call(
        provider,
        parseConnectionConfig({ config, raw, providerId: provider.id }),
      );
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
          if (!config) return;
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
