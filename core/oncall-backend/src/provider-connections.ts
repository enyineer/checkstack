import type { ConnectionStore } from "@checkstack/integration-backend-api";
import { z } from "zod";
import { parseStoredConfig, type Versioned } from "@checkstack/common";

/**
 * The part of the integration platform's connection store the providers need:
 * a connection with its credentials resolved (secrets from the secrets
 * platform). The values are handed to the provider and never logged.
 */
export interface ProviderConnections {
  get(args: { connectionId: string }): Promise<
    | {
        id: string;
        providerId: string;
        name: string;
        config: Record<string, unknown>;
      }
    | undefined
  >;
  list(args: {
    integrationProviderId: string;
  }): Promise<Array<{ id: string; name: string }>>;
}

/**
 * Adapt the integration platform's connection store. The store is fetched per
 * call (the integration plugin registers it in its own init, which may run
 * after this plugin's). `getConnectionWithCredentials` resolves the secrets, so
 * the config the provider receives is usable as is.
 */
export function createProviderConnections({
  getStore,
}: {
  getStore: () => Promise<ConnectionStore>;
}): ProviderConnections {
  return {
    get: async ({ connectionId }) => {
      const store = await getStore();
      const connection = await store.getConnectionWithCredentials(connectionId);
      if (!connection) return;
      return {
        id: connection.id,
        providerId: connection.providerId,
        name: connection.name,
        config: connection.config,
      };
    },
    list: async ({ integrationProviderId }) => {
      const store = await getStore();
      const connections = await store.listConnections(integrationProviderId);
      return connections.map((c) => ({ id: c.id, name: c.name }));
    },
  };
}

/**
 * Resolve the connection a schedule or sync target reads through into the
 * config a provider's methods receive: the connection is read (credentials
 * resolved), must belong to `providerId` (the integration provider of the same
 * qualified id), and its config is parsed with the provider's own versioned
 * `config` (tolerating bounds tightened since it was saved). A missing
 * connection, or one that belongs to another provider, is a clear error rather
 * than a confusing provider failure.
 */
export async function resolveProviderConfig<TConfig>({
  connections,
  connectionId,
  providerId,
  providerLabel,
  config,
}: {
  connections: ProviderConnections;
  connectionId: string | null | undefined;
  /** The qualified provider id; also the id of its integration connection kind. */
  providerId: string;
  /** What error messages call the provider. */
  providerLabel: string;
  config: Versioned<TConfig>;
}): Promise<TConfig> {
  if (!connectionId) {
    throw new Error(
      `No ${providerLabel} connection is set. Pick one in the editor.`,
    );
  }
  const connection = await connections.get({ connectionId });
  if (!connection) {
    throw new Error(`The ${providerLabel} connection no longer exists.`);
  }
  if (connection.providerId !== providerId) {
    throw new Error(
      `The connection "${connection.name}" is not a ${providerLabel} connection.`,
    );
  }
  try {
    return parseStoredConfig({
      schema: config.schema,
      data: connection.config,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      // Field paths and messages only: the values are credentials.
      const issues = error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new Error(
        `The ${providerLabel} connection "${connection.name}" no longer matches what the provider expects (${issues}). Open it under Integrations and save it again.`,
      );
    }
    throw error;
  }
}
