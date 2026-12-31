/**
 * Generic connection store for integration providers.
 * Each connection is stored individually using ConfigService with the provider's
 * actual connectionSchema, which enables proper secret encryption and redaction.
 *
 * Key pattern: integration_connection_{providerId}_{connectionId}
 * Index pattern: integration_connection_index_{providerId} (tracks connection IDs)
 */
import { z } from "zod";
import { extractErrorMessage, noLongerExistsText } from "@checkstack/common";
import { Versioned } from "@checkstack/common";
import {
  listConfigSecrets,
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
} from "@checkstack/backend-api";
import { assertKeptSecretsStayWithDestination } from "@checkstack/secrets-backend-api";
import { collectSecretNames } from "@checkstack/secrets-common";
import type { AdvisoryLockService, ConfigService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { IntegrationProviderRegistry } from "./provider-registry";
import { stringLeaves } from "./string-leaves";
import {
  parseConnectionConfig,
  type ConnectionStore,
} from "@checkstack/integration-backend-api";
import type {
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
  credentialBackupKey,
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

// Every provider's connection schema is an object; the store handles the
// stored config generically as a record (secret extraction / inflation).
const ConnectionConfigRecordSchema = z.record(z.string(), z.unknown());

const CONNECTION_STORAGE_VERSION = 1;

const connectionMetadataConfig = new Versioned({
  version: CONNECTION_STORAGE_VERSION,
  schema: ConnectionMetadataSchema,
});
const connectionIndexConfig = new Versioned({
  version: CONNECTION_STORAGE_VERSION,
  schema: ConnectionIndexSchema,
});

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

/**
 * The config a connection ends up with: the patch on top of the existing one,
 * where a blank or absent secret (at any depth) keeps the stored value and the
 * clear sentinel removes it. The router validates exactly this value.
 */
export function mergeConnectionUpdate({
  schema,
  existing,
  patch,
}: {
  schema: z.ZodType | undefined;
  existing: Record<string, unknown>;
  patch: Record<string, unknown>;
}): Record<string, unknown> {
  const incoming = { ...existing, ...patch };
  return schema
    ? mergeConfigSecrets({ schema, incoming, stored: existing })
    : incoming;
}

/**
 * Refuse a patch that changes where the connection points while keeping a
 * stored credential: it has to be entered again.
 */
async function assertCredentialsStayWithAddress({
  schema,
  existing,
  patch,
}: {
  schema: z.ZodType | undefined;
  existing: Record<string, unknown>;
  patch: Record<string, unknown>;
}): Promise<void> {
  if (!schema) return;
  // What an edit form round-trips: no secret values, references kept.
  const shown = redactConfigSecrets({
    schema,
    data: existing,
    keep: (value) => collectSecretNames({ value }).length > 0,
  });
  await assertKeptSecretsStayWithDestination({
    schema,
    stored: existing,
    incoming: { ...shown, ...patch },
    what: "connection settings",
  });
}

/** Thrown by the store when a connection id does not resolve. */
export class ConnectionNotFoundError extends Error {
  constructor(connectionId: string) {
    super(noLongerExistsText({ thing: "connection" }), { cause: { connectionId } });
    this.name = "ConnectionNotFoundError";
  }
}

interface ConnectionStoreDeps {
  configService: ConfigService;
  /** Serializes changes of a provider's connection list across replicas. */
  advisoryLock: Pick<AdvisoryLockService, "withXactLock">;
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
  const { configService, advisoryLock, providerRegistry, logger, credentials } = deps;

  // Cache of connectionId -> providerId for efficient lookups
  const connectionProviderCache = new Map<string, string>();

  /**
   * Get the list of connection IDs for a provider.
   */
  async function getConnectionIndex(providerId: string): Promise<string[]> {
    const key = getConnectionIndexKey(providerId);
    const data = await configService.get({ id: key, config: connectionIndexConfig });
    return data?.connectionIds ?? [];
  }

  /**
   * Change the list of connection IDs for a provider. The list is one stored
   * row that is read, changed and written back, so concurrent changes (also on
   * other replicas) take turns; otherwise the last one would drop the others'.
   * Answers whether the list changed.
   */
  async function changeConnectionIndex({
    providerId,
    change,
  }: {
    providerId: string;
    change: (connectionIds: readonly string[]) => string[];
  }): Promise<boolean> {
    const key = getConnectionIndexKey(providerId);
    return advisoryLock.withXactLock({
      key: `integration:connection-index:${providerId}`,
      fn: async () => {
        const before = await getConnectionIndex(providerId);
        const connectionIds = change(before);
        if (connectionIds.length === before.length) return false;
        await configService.set({
          id: key,
          config: connectionIndexConfig,
          data: { connectionIds },
        });
        return true;
      },
    });
  }

  /**
   * Get connection metadata.
   */
  async function getConnectionMetadata(
    providerId: string,
    connectionId: string
  ): Promise<z.infer<typeof ConnectionMetadataSchema> | undefined> {
    const key = getConnectionMetadataKey(providerId, connectionId);
    return configService.get({ id: key, config: connectionMetadataConfig });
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
    await configService.set({
      id: key,
      config: connectionMetadataConfig,
      data: metadata,
    });
  }

  /**
   * Get connection config (with full credentials).
   */
  async function getConnectionConfigRaw(
    providerId: string,
    connectionId: string
  ): Promise<Record<string, unknown> | undefined> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider) return undefined;

    const key = getConnectionConfigKey(providerId, connectionId);
    const config = await configService.get({ id: key, config: provider.config });
    return config === undefined
      ? undefined
      : ConnectionConfigRecordSchema.parse(config);
  }

  /**
   * Get connection config (secrets redacted).
   */
  async function getConnectionConfigRedacted(
    providerId: string,
    connectionId: string
  ): Promise<Record<string, unknown> | undefined> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider) return undefined;

    const key = getConnectionConfigKey(providerId, connectionId);
    const config = await configService.getRedacted({ id: key, config: provider.config });
    return config === undefined
      ? undefined
      : ConnectionConfigRecordSchema.parse(config);
  }

  /** The secret fields of a connection that hold a stored value. */
  async function getStoredSecretFields(
    providerId: string,
    connectionId: string
  ): Promise<string[]> {
    const provider = providerRegistry.getProvider(providerId);
    if (!provider) return [];
    const raw = await getConnectionConfigRaw(providerId, connectionId);
    return storedSecretFieldsOf({ schema: provider.config.schema, data: raw });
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
    if (!provider) {
      throw new Error(`Provider ${providerId} is not registered`);
    }

    const key = getConnectionConfigKey(providerId, connectionId);
    await configService.set({
      id: key,
      config: provider.config,
      data: config,
      // Callers pass the whole config: kept secrets are merged in before the
      // extraction, so what is absent here was removed.
      complete: true,
    });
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
    if (credentials && provider) {
      const { config: rewritten } = await extractInlineCredentials({
        providerId,
        connectionId,
        config,
        schema: provider.config.schema,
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
   * prior behavior of orphaning every secret on delete.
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
    await configService.delete({ id: configKey });

    const metaKey = getConnectionMetadataKey(providerId, connectionId);
    await configService.delete({ id: metaKey });
    // The pre-migration backup holds the same credentials.
    await configService.delete({
      id: credentialBackupKey({ providerId, connectionId }),
    });
  }

  return {
    async listConnections(providerId) {
      // Validate the provider exists
      const provider = providerRegistry.getProvider(providerId);
      if (!provider) {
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
            storedSecretFields: await getStoredSecretFields(
              providerId,
              connectionId
            ),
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
        storedSecretFields: await getStoredSecretFields(
          providerId,
          connectionId
        ),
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
      if (credentials && provider) {
        const inflated = await inflateConnectionCredentials({
          providerId,
          connectionId,
          config,
          schema: provider.config.schema,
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

    async getConnectionForProvider({ provider, connectionId }) {
      const registered = providerRegistry.getProviderByDefinition(provider);
      if (!registered) {
        throw new Error(
          `Integration provider "${provider.id}" is not registered; pass the same definition object you registered.`
        );
      }
      // Through `this` (not the closure) so a proxy over the store sees it.
      const connection = await this.getConnectionWithCredentials(connectionId);
      if (!connection || connection.providerId !== registered.qualifiedId) {
        return;
      }
      return {
        ...connection,
        config: parseConnectionConfig({
          config: provider.config,
          raw: connection.config,
          providerId: registered.qualifiedId,
        }),
      };
    },

    getSecretValues({ providerId, config }) {
      const provider = providerRegistry.getProvider(providerId);
      // Without the provider nothing says which values are secret.
      return provider
        ? listConfigSecrets({
            schema: provider.config.schema,
            data: config,
          }).flatMap(({ value }) => stringLeaves(value))
        : stringLeaves(config);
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
      await changeConnectionIndex({
        providerId,
        change: (connectionIds) => [...connectionIds, id],
      });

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

      if (updates.config) {
        await assertCredentialsStayWithAddress({
          schema: providerRegistry.getProvider(providerId)?.config.schema,
          existing: existingConfig,
          patch: updates.config,
        });
      }

      const updatedConfig = updates.config
        ? mergeConnectionUpdate({
            schema: providerRegistry.getProvider(providerId)?.config.schema,
            existing: existingConfig,
            patch: updates.config,
          })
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
      const removed = await changeConnectionIndex({
        providerId,
        change: (connectionIds) =>
          connectionIds.filter((id) => id !== connectionId),
      });
      if (!removed) return false;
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
                schema: provider.config.schema,
                schemaVersion: provider.config.version,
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
