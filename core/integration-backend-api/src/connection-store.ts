import { pluginMetadata } from "@checkstack/integration-common";
import { createServiceRef } from "@checkstack/backend-api";
import type {
  ProviderConnection,
  ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import type { IntegrationProvider, TypedProviderConnection } from "./provider";

/** The stored connections of every integration provider. */
export interface ConnectionStore {
  /** List all connections for a provider (secrets redacted) */
  listConnections(providerId: string): Promise<ProviderConnectionRedacted[]>;

  /** Get a single connection (secrets redacted) */
  getConnection(
    connectionId: string
  ): Promise<ProviderConnectionRedacted | undefined>;

  /**
   * Get a connection with full credentials as a generic record (platform
   * use: masking, secret reporting). Provider plugins use
   * {@link ConnectionStore.getConnectionForProvider} instead, which types and
   * parses the config through the provider's schema.
   */
  getConnectionWithCredentials(
    connectionId: string
  ): Promise<ProviderConnection | undefined>;

  /**
   * Get a connection of `provider` with full credentials, its config parsed
   * through the provider's own versioned connection schema (the type is
   * inferred from `provider.config`). `undefined` when the id does not resolve
   * to a connection of this provider. Throws when `provider` was never
   * registered or the stored config no longer matches its schema.
   *
   * Resolves through `getConnectionWithCredentials` on the same object, so a
   * wrapper that intercepts that method (the automation run's secret masking)
   * also sees these reads. Call it as a method, never detached.
   */
  getConnectionForProvider<TConnection>(params: {
    provider: IntegrationProvider<TConnection>;
    connectionId: string;
  }): Promise<TypedProviderConnection<TConnection> | undefined>;

  /**
   * The secret values in the credentials of a connection that
   * `getConnectionWithCredentials` returned: what must never be stored or
   * shown. The rest of the config (a base URL, an account name) is not secret.
   */
  getSecretValues(
    connection: Pick<ProviderConnection, "providerId" | "config">
  ): string[];

  /** Create a new connection */
  createConnection(params: {
    providerId: string;
    name: string;
    config: Record<string, unknown>;
  }): Promise<ProviderConnection>;

  /** Update an existing connection */
  updateConnection(params: {
    connectionId: string;
    updates: {
      name?: string;
      config?: Record<string, unknown>;
    };
  }): Promise<ProviderConnection>;

  /** Delete a connection */
  deleteConnection(connectionId: string): Promise<boolean>;

  /** Find which provider owns a connection */
  findConnectionProvider(connectionId: string): Promise<string | undefined>;
}

/**
 * The connection store. A plugin depends on it to read a connection's
 * credentials when one of its automation actions runs:
 * `deps: { connections: connectionStoreRef }`.
 */
export const connectionStoreRef = createServiceRef<ConnectionStore>({ plugin: pluginMetadata, id: "connectionStore" });
