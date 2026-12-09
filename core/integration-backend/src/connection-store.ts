/**
 * Generic connection store for integration providers.
 * Each connection is stored individually using ConfigService with the provider's
 * actual connectionSchema, which enables proper secret encryption and redaction.
 *
 * Key pattern: integration_connection_{providerId}_{connectionId}
 * Index pattern: integration_connection_index_{providerId} (tracks connection IDs)
 */
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import type {
  ConfigService,
  Logger,
  Migration,
} from "@checkstack/backend-api";
import type { IntegrationProviderRegistry } from "./provider-registry";
import type {
  ProviderConnection,
  ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import {
  inflateConnectionCredentials,
  extractInlineCredentials,
  deleteConnectionCredentials,
  pruneConnectionCredentials,
  type ConnectionCredentialDeps,
} from "./connection-credentials";
import {
  migrateConnectionCredentials,
  type ConnectionForMigration,
} from "./connection-credentials-migration";

// Schema for connection metadata (stored separately from config)
const ConnectionMetadataSchema = z.object({
  id: z.string(),
  providerId: z.string(),
  name: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

// Schema for provider's connection index (list of connection IDs)
const ConnectionIndexSchema = z.object({
  connectionIds: z.array(z.string()),
});

const CONNECTION_STORAGE_VERSION = 1;

/**
 * Configuration key for a single connection's config.
 */
function getConnectionConfigKey(
  providerId: string,
  connectionId: string
): string {
  const sanitizedProvider = providerId.replaceAll(".", "_");
  return `integration_connection_${sanitizedProvider}_${connectionId}`;
}

/**
 * Configuration key for a single connection's metadata.
 */
function getConnectionMetadataKey(
  providerId: string,
  connectionId: string
): string {
  const sanitizedProvider = providerId.replaceAll(".", "_");
  return `integration_connection_meta_${sanitizedProvider}_${connectionId}`;
}

/**
 * Configuration key for provider's connection index.
 */
function getConnectionIndexKey(providerId: string): string {
  const sanitizedProvider = providerId.replaceAll(".", "_");
  return `integration_connection_index_${sanitizedProvider}`;
}

/** Thrown by the store when a connection id does not resolve. */
export class ConnectionNotFoundError extends Error {
  constructor(connectionId: string) {
    super(`Connection not found: ${connectionId}`);
    this.name = "ConnectionNotFoundError";
  }
}

export interface ConnectionStore {
  /** List all connections for a provider (secrets redacted) */
  listConnections(providerId: string): Promise<ProviderConnectionRedacted[]>;

  /** Get a single connection (secrets redacted) */
  getConnection(
    connectionId: string
  ): Promise<ProviderConnectionRedacted | undefined>;

  /** Get a connection with full credentials (internal use only) */
  getConnectionWithCredentials(
    connectionId: string
  ): Promise<ProviderConnection | undefined>;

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

interface ConnectionStoreDeps {
  configService: ConfigService;
  providerRegistry: IntegrationProviderRegistry;
  logger: Logger;
  /**
   * Unified secret-credential resolution. When provided,
   * `getConnectionWithCredentials` inflates `x-secret` fields through the
   * ONE secrets channel: `${{ secrets.NAME }}` references resolve via the
   * active backend (local or Vault), inline values resolve from the local
   * internal store. Optional so tests / older boots without the secrets
   * platform degrade to the legacy inline-config behavior.
   */
  credentials?: ConnectionCredentialDeps;
}

/** The public store plus the internal one-time credential migration. */
export type ConnectionStoreWithMigration = ConnectionStore & {
  /** Consolidate legacy inline credentials onto the secrets platform. */
  runCredentialMigration(): Promise<void>;
  /**
   * Every connection with its RAW stored config (secret templates intact,
   * never resolved). Internal: used to report `${{ secrets.NAME }}`
   * references to the secrets platform. Not on the public interface.
   */
  listRawConnectionConfigs(): Promise<RawConnectionConfig[]>;
};

export interface RawConnectionConfig {
  id: string;
  providerId: string;
  name: string;
  config: Record<string, unknown>;
}

export function createConnectionStore(
  deps: ConnectionStoreDeps
): ConnectionStoreWithMigration {
  const { configService, providerRegistry, logger, credentials } = deps;

  // Cache of connectionId -> providerId for efficient lookups
  const connectionProviderCache = new Map<string, string>();

  /**
   * Get the list of connection IDs for a provider.
   */
  async function getConnectionIndex(providerId: string): Promise<string[]> {
    const key = getConnectionIndexKey(providerId);
    const data = await configService.get(
      key,
      ConnectionIndexSchema,
      CONNECTION_STORAGE_VERSION
    );
    return data?.connectionIds ?? [];
  }

  /**
   * Save the list of connection IDs for a provider.
   */
  async function setConnectionIndex(
    providerId: string,
    connectionIds: string[]
  ): Promise<void> {
    const key = getConnectionIndexKey(providerId);
    await configService.set(
      key,
      ConnectionIndexSchema,
      CONNECTION_STORAGE_VERSION,
      { connectionIds }
    );
  }

  /**
   * Get connection metadata.
   */
  async function getConnectionMetadata(
    providerId: string,
    connectionId: string
  ): Promise<z.infer<typeof ConnectionMetadataSchema> | undefined> {
    const key = getConnectionMetadataKey(providerId, connectionId);
    return configService.get(
      key,
      ConnectionMetadataSchema,
      CONNECTION_STORAGE_VERSION
    );
  }

  /**
   * Save connection metadata.
   */
  async function setConnectionMetadata(
    providerId: string,
    connectionId: string,
    metadata: z.infer<typeof ConnectionMetadataSchema>
  ): Promise<void> {
    const key = getConnectionMetadataKey(providerId, connectionId);
    await configService.set(
      key,
      ConnectionMetadataSchema,
      CONNECTION_STORAGE_VERSION,
      metadata
    );
  }

  /**
   * Get connection config (with full credentials).
   */
  async function getConnectionConfigRaw(
    providerId: string,
    connectionId: string
  ): Promise<Record<string, unknown> | undefined> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider?.connectionSchema) return undefined;

    const key = getConnectionConfigKey(providerId, connectionId);
    const config = await configService.get(
      key,
      provider.connectionSchema.schema,
      provider.connectionSchema.version,
      provider.connectionSchema.migrations as
        | Migration<unknown, unknown>[]
        | undefined
    );
    return config as Record<string, unknown> | undefined;
  }

  /**
   * Get connection config (secrets redacted).
   */
  async function getConnectionConfigRedacted(
    providerId: string,
    connectionId: string
  ): Promise<Record<string, unknown> | undefined> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider?.connectionSchema) return undefined;

    const key = getConnectionConfigKey(providerId, connectionId);
    const config = await configService.getRedacted(
      key,
      provider.connectionSchema.schema,
      provider.connectionSchema.version,
      provider.connectionSchema.migrations as
        | Migration<unknown, unknown>[]
        | undefined
    );
    return config as Record<string, unknown> | undefined;
  }

  /**
   * Save connection config.
   */
  async function setConnectionConfig(
    providerId: string,
    connectionId: string,
    config: Record<string, unknown>
  ): Promise<void> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider?.connectionSchema) {
      throw new Error(`Provider ${providerId} has no connectionSchema`);
    }

    const key = getConnectionConfigKey(providerId, connectionId);
    await configService.set(
      key,
      provider.connectionSchema.schema,
      provider.connectionSchema.version,
      config
    );
  }

  /**
   * Persist a connection config, extracting any INLINE `x-secret` value into
   * an internal secret first (so the stored config holds references /
   * markers, never raw inline credentials). `${{ secrets.NAME }}`
   * references are left as-is (they resolve via the active backend at use
   * time). Falls back to plain storage when the credentials deps are absent.
   */
  async function persistConnectionConfig(
    providerId: string,
    connectionId: string,
    config: Record<string, unknown>,
    // The raw PREVIOUS stored config (update path only). When given, any
    // internal secret it extracted that the rewritten config no longer
    // references is pruned, so switching a field from inline to a reference /
    // clearing it never orphans the old credential.
    previousConfig?: Record<string, unknown>
  ): Promise<void> {
    const provider = providerRegistry.getProvider(providerId);
    if (credentials && provider?.connectionSchema) {
      const { config: rewritten } = await extractInlineCredentials({
        providerId,
        connectionId,
        config,
        schema: provider.connectionSchema.schema,
        internalSecrets: credentials.internalSecrets,
      });
      await setConnectionConfig(providerId, connectionId, rewritten);
      if (previousConfig) {
        await pruneConnectionCredentials({
          providerId,
          connectionId,
          oldConfig: previousConfig,
          newConfig: rewritten,
          internalSecrets: credentials.internalSecrets,
        });
      }
      return;
    }
    await setConnectionConfig(providerId, connectionId, config);
  }

  /**
   * Delete connection config and metadata, plus any internal secrets its config
   * extracted (scanned from the stored markers so they are not orphaned).
   *
   * Cleanup is BEST-EFFORT and must NEVER block the deletion itself: reading the
   * stored config to find its markers goes through ConfigService (decrypt +
   * schema.parse), which can throw if the decryption key rotated or the provider
   * evolved its `connectionSchema` incompatibly. If it throws, we log and still
   * remove the config + metadata rather than leaving an undeletable connection.
   *
   * NOTE: integration markers are ConfigService-encrypted at rest, so a raw-byte
   * scan is impossible (unlike health-checks, which store plaintext JSONB); the
   * markers can only be read via the current schema. A credential field DROPPED
   * from the schema WITHOUT a migration therefore can't be scanned and its
   * internal secret orphans - a known limitation, still strictly better than the
   * prior behaviour of orphaning every secret on delete.
   */
  async function deleteConnectionData(
    providerId: string,
    connectionId: string
  ): Promise<void> {
    if (credentials) {
      try {
        const raw = await getConnectionConfigRaw(providerId, connectionId);
        if (raw) {
          await deleteConnectionCredentials({
            providerId,
            connectionId,
            config: raw,
            internalSecrets: credentials.internalSecrets,
          });
        }
      } catch (error) {
        logger.warn(
          `Could not clean up internal secrets for connection ${connectionId} ` +
            `(provider ${providerId}); proceeding with deletion. Some internal ` +
            `secrets may be orphaned: ${extractErrorMessage(error)}`
        );
      }
    }

    const configKey = getConnectionConfigKey(providerId, connectionId);
    await configService.delete(configKey);

    const metaKey = getConnectionMetadataKey(providerId, connectionId);
    await configService.delete(metaKey);
  }

  return {
    async listConnections(providerId) {
      // Validate provider exists and has connectionSchema
      const provider = providerRegistry.getProvider(providerId);
      if (!provider?.connectionSchema) {
        return [];
      }

      const connectionIds = await getConnectionIndex(providerId);
      const connections: ProviderConnectionRedacted[] = [];

      for (const connectionId of connectionIds) {
        const metadata = await getConnectionMetadata(providerId, connectionId);
        const configPreview = await getConnectionConfigRedacted(
          providerId,
          connectionId
        );

        if (metadata && configPreview) {
          connectionProviderCache.set(connectionId, providerId);
          connections.push({
            id: metadata.id,
            providerId: metadata.providerId,
            name: metadata.name,
            configPreview,
            createdAt: metadata.createdAt,
            updatedAt: metadata.updatedAt,
          });
        }
      }

      return connections;
    },

    async getConnection(connectionId) {
      let providerId = connectionProviderCache.get(connectionId);

      if (!providerId) {
        providerId = await this.findConnectionProvider(connectionId);
      }

      if (!providerId) {
        return;
      }

      const metadata = await getConnectionMetadata(providerId, connectionId);
      const configPreview = await getConnectionConfigRedacted(
        providerId,
        connectionId
      );

      if (!metadata || !configPreview) return;

      return {
        id: metadata.id,
        providerId: metadata.providerId,
        name: metadata.name,
        configPreview,
        createdAt: metadata.createdAt,
        updatedAt: metadata.updatedAt,
      };
    },

    async getConnectionWithCredentials(connectionId) {
      let providerId = connectionProviderCache.get(connectionId);

      if (!providerId) {
        providerId = await this.findConnectionProvider(connectionId);
      }

      if (!providerId) {
        return;
      }

      const metadata = await getConnectionMetadata(providerId, connectionId);
      const config = await getConnectionConfigRaw(providerId, connectionId);

      if (!metadata || !config) return;

      // Inflate x-secret fields through the unified secrets channel:
      // `${{ secrets.NAME }}` references resolve via the active backend
      // (local or Vault); inline values resolve from the local internal
      // store. When the credentials deps are absent (legacy / tests), the
      // raw config is used as-is.
      const provider = providerRegistry.getProvider(providerId);
      let resolvedConfig = config;
      if (credentials && provider?.connectionSchema) {
        const inflated = await inflateConnectionCredentials({
          providerId,
          connectionId,
          config,
          schema: provider.connectionSchema.schema,
          deps: credentials,
        });
        resolvedConfig = inflated.config;
      }

      return {
        id: metadata.id,
        providerId: metadata.providerId,
        name: metadata.name,
        config: resolvedConfig,
        createdAt: metadata.createdAt,
        updatedAt: metadata.updatedAt,
      };
    },

    async createConnection({ providerId, name, config }) {
      const now = new Date();
      const id = crypto.randomUUID();

      const metadata = {
        id,
        providerId,
        name,
        createdAt: now,
        updatedAt: now,
      };

      // Save metadata and config separately. Inline credentials are
      // extracted to internal secrets so the stored config holds references.
      await setConnectionMetadata(providerId, id, metadata);
      await persistConnectionConfig(providerId, id, config);

      // Add to index
      const connectionIds = await getConnectionIndex(providerId);
      connectionIds.push(id);
      await setConnectionIndex(providerId, connectionIds);

      connectionProviderCache.set(id, providerId);
      logger.info(
        `Created connection "${name}" (${id}) for provider ${providerId}`
      );

      // Return the caller's config as submitted (so the create call's return
      // is consistent with what was requested). The stored form is
      // reference-ized; the router returns the redacted preview separately.
      return { ...metadata, config };
    },

    async updateConnection({ connectionId, updates }) {
      const providerId =
        connectionProviderCache.get(connectionId) ??
        (await this.findConnectionProvider(connectionId));

      if (!providerId) {
        throw new ConnectionNotFoundError(connectionId);
      }

      const metadata = await getConnectionMetadata(providerId, connectionId);
      const existingConfig = await getConnectionConfigRaw(
        providerId,
        connectionId
      );

      if (!metadata || !existingConfig) {
        throw new ConnectionNotFoundError(connectionId);
      }

      const updatedMetadata = {
        ...metadata,
        name: updates.name ?? metadata.name,
        updatedAt: new Date(),
      };

      const updatedConfig = updates.config
        ? { ...existingConfig, ...updates.config }
        : existingConfig;

      await setConnectionMetadata(providerId, connectionId, updatedMetadata);
      await persistConnectionConfig(
        providerId,
        connectionId,
        updatedConfig,
        existingConfig
      );

      logger.info(
        `Updated connection "${updatedMetadata.name}" (${connectionId})`
      );
      return { ...updatedMetadata, config: updatedConfig };
    },

    async deleteConnection(connectionId) {
      const providerId =
        connectionProviderCache.get(connectionId) ??
        (await this.findConnectionProvider(connectionId));

      if (!providerId) {
        return false;
      }

      // Delete config and metadata
      await deleteConnectionData(providerId, connectionId);

      // Remove from index
      const connectionIds = await getConnectionIndex(providerId);
      const filtered = connectionIds.filter((id) => id !== connectionId);

      if (filtered.length === connectionIds.length) {
        return false;
      }

      await setConnectionIndex(providerId, filtered);
      connectionProviderCache.delete(connectionId);

      logger.info(
        `Deleted connection ${connectionId} from provider ${providerId}`
      );
      return true;
    },

    async findConnectionProvider(connectionId) {
      // Check cache first
      const cached = connectionProviderCache.get(connectionId);
      if (cached) return cached;

      // Iterate through providers that have connectionSchema
      for (const provider of providerRegistry.getProviders()) {
        if (!provider.connectionSchema) continue;

        const connectionIds = await getConnectionIndex(provider.qualifiedId);
        if (connectionIds.includes(connectionId)) {
          connectionProviderCache.set(connectionId, provider.qualifiedId);
          return provider.qualifiedId;
        }
      }

      return;
    },

    // Not part of the public ConnectionStore interface (so callers are
    // unchanged) — invoked once from afterPluginsReady to consolidate any
    // legacy inline credentials onto the secrets platform.
    async listRawConnectionConfigs() {
      const out: RawConnectionConfig[] = [];
      for (const provider of providerRegistry.getProviders()) {
        const ids = await getConnectionIndex(provider.qualifiedId);
        for (const connectionId of ids) {
          const [metadata, config] = await Promise.all([
            getConnectionMetadata(provider.qualifiedId, connectionId),
            getConnectionConfigRaw(provider.qualifiedId, connectionId),
          ]);
          if (!metadata || !config) continue;
          out.push({
            id: connectionId,
            providerId: provider.qualifiedId,
            name: metadata.name,
            config,
          });
        }
      }
      return out;
    },

    async runCredentialMigration() {
      if (!credentials) return;
      await migrateConnectionCredentials({
        configService,
        internalSecrets: credentials.internalSecrets,
        secretResolver: credentials.secretResolver,
        logger,
        loadConnections: async () => {
          const out: ConnectionForMigration[] = [];
          for (const provider of providerRegistry.getProviders()) {
            if (!provider.connectionSchema) continue;
            const ids = await getConnectionIndex(provider.qualifiedId);
            for (const connectionId of ids) {
              const config = await getConnectionConfigRaw(
                provider.qualifiedId,
                connectionId,
              );
              if (!config) continue;
              out.push({
                providerId: provider.qualifiedId,
                connectionId,
                schema: provider.connectionSchema.schema,
                schemaVersion: provider.connectionSchema.version,
                config,
              });
            }
          }
          return out;
        },
        persistConfig: async ({ providerId, connectionId, config }) => {
          // The config is already reference-ized by the migration; store it
          // verbatim (do not re-extract).
          await setConnectionConfig(providerId, connectionId, config);
        },
      });
    },
  };
}
