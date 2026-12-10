import { SafeDatabase } from "@checkstack/backend-api";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import {
  ConfigService,
  VersionedPluginRecord,
  Versioned,
  encrypt,
  decrypt,
  DecryptionError,
  isEncrypted,
  isSecretSchema,
  parseStoredConfig,
  type Logger,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { pluginConfigs } from "../schema";
import { rootLogger } from "../logger";

/**
 * Implementation of ConfigService.
 * Provides plugin-scoped configuration management with automatic secret handling.
 */
export class ConfigServiceImpl implements ConfigService {
  private readonly logger: Logger;

  constructor(
    private readonly pluginId: string,
    private readonly db: SafeDatabase<Record<string, unknown>>,
    logger?: Logger
  ) {
    // Use the injected structured logger when provided; otherwise derive a
    // plugin-scoped child from the backend root logger. The rest of the
    // backend logs through this `Logger`, never `console.*`.
    this.logger =
      logger ??
      (rootLogger.child
        ? rootLogger.child({ plugin: pluginId })
        : rootLogger);
  }

  /**
   * Recursively encrypt secret fields in a config object.
   */
  private encryptSecrets(
    schema: z.ZodTypeAny,
    data: Record<string, unknown>
  ): Record<string, unknown> {
    if (!("shape" in schema)) return data;

    const objectSchema = schema as z.ZodObject<z.ZodRawShape>;
    const result: Record<string, unknown> = { ...data };

    for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
      const value = data[key];

      if (isSecretSchema(fieldSchema as z.ZodTypeAny)) {
        // Encrypt secret field (only if not already encrypted)
        if (
          typeof value === "string" &&
          value.trim() !== "" &&
          !isEncrypted(value)
        ) {
          result[key] = encrypt(value);
        }
      } else if (
        typeof value === "object" &&
        value !== null &&
        fieldSchema instanceof z.ZodObject
      ) {
        // Recursively handle nested objects
        result[key] = this.encryptSecrets(
          fieldSchema,
          value as Record<string, unknown>
        );
      } else if (
        typeof value === "object" &&
        value !== null &&
        fieldSchema instanceof z.ZodArray &&
        Array.isArray(value) &&
        fieldSchema.element instanceof z.ZodObject
      ) {
        // Handle arrays of objects
        result[key] = value.map((item) =>
          this.encryptSecrets(fieldSchema.element as z.ZodTypeAny, item)
        );
      }
    }

    return result;
  }

  /**
   * Recursively decrypt secret fields in a config object.
   */
  private decryptSecrets(
    schema: z.ZodTypeAny,
    data: Record<string, unknown>
  ): Record<string, unknown> {
    if (!("shape" in schema)) return data;

    const objectSchema = schema as z.ZodObject<z.ZodRawShape>;
    const result: Record<string, unknown> = { ...data };

    for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
      const value = data[key];

      if (isSecretSchema(fieldSchema as z.ZodTypeAny)) {
        // Decrypt secret field.
        if (typeof value === "string" && isEncrypted(value)) {
          try {
            result[key] = decrypt(value);
          } catch (error) {
            // FAIL LOUD + FAIL CLOSED. The previous behaviour silently
            // substituted the raw ciphertext as if it were the plaintext
            // secret, so a downstream consumer would use ciphertext as the
            // real secret and the operator never learned decryption broke.
            //
            // Instead we surface the failure via the structured logger (never
            // the secret value or ciphertext - only the key and plugin) and
            // re-throw a typed DecryptionError. We fail the WHOLE config read
            // (not just this field): a config object is consumed as a unit, and
            // returning a partial object with a silently-missing secret is more
            // surprising than a clear hard error that the config-read caller
            // surfaces to the operator.
            this.logger.error("Failed to decrypt secret config field", {
              pluginId: this.pluginId,
              configKey: key,
              error: extractErrorMessage(error),
            });
            throw new DecryptionError(
              `Failed to decrypt secret config field "${key}" for plugin "${this.pluginId}"`,
              { cause: error }
            );
          }
        }
      } else if (
        typeof value === "object" &&
        value !== null &&
        fieldSchema instanceof z.ZodObject
      ) {
        // Recursively handle nested objects
        result[key] = this.decryptSecrets(
          fieldSchema,
          value as Record<string, unknown>
        );
      } else if (
        typeof value === "object" &&
        value !== null &&
        fieldSchema instanceof z.ZodArray &&
        Array.isArray(value) &&
        fieldSchema.element instanceof z.ZodObject
      ) {
        // Handle arrays of objects
        result[key] = value.map((item) =>
          this.decryptSecrets(fieldSchema.element as z.ZodTypeAny, item)
        );
      }
    }

    return result;
  }

  /**
   * Remove secret fields from a config object.
   */
  private redactSecrets(
    schema: z.ZodTypeAny,
    data: Record<string, unknown>
  ): Record<string, unknown> {
    if (!("shape" in schema)) return data;

    const objectSchema = schema as z.ZodObject<z.ZodRawShape>;
    const result: Record<string, unknown> = { ...data };

    for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
      if (isSecretSchema(fieldSchema as z.ZodTypeAny)) {
        // Remove secret fields entirely
        delete result[key];
      }
    }

    return result;
  }

  async set<T>({
    id: configId,
    config,
    data,
  }: {
    id: string;
    config: Versioned<T>;
    data: T;
  }): Promise<void> {
    const schema = config.schema;
    const version = config.version;
    // Get existing config if any
    const existing = await this.db
      .select()
      .from(pluginConfigs)
      .where(
        and(
          eq(pluginConfigs.pluginId, this.pluginId),
          eq(pluginConfigs.configId, configId)
        )
      )
      .limit(1);

    const existingRecord = existing[0]?.data as
      | VersionedPluginRecord<Record<string, unknown>>
      | undefined;

    // Merge with existing secrets (preserve unchanged secrets)
    let processedData = data as Record<string, unknown>;
    if (existingRecord && "shape" in schema) {
      const objectSchema = schema as unknown as z.ZodObject<z.ZodRawShape>;
      const result: Record<string, unknown> = { ...processedData };

      for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
        if (isSecretSchema(fieldSchema as z.ZodTypeAny)) {
          const newValue = processedData[key];

          if (typeof newValue === "string" && newValue.trim() !== "") {
            // New secret value provided - will be encrypted below
          } else if (existingRecord.data[key]) {
            // Preserve existing encrypted value
            result[key] = existingRecord.data[key];
          }
        }
      }

      processedData = result;
    }

    // Encrypt secrets
    const encryptedData = this.encryptSecrets(schema, processedData);

    // Create versioned plugin record
    const versionedRecord: VersionedPluginRecord<Record<string, unknown>> = {
      version,
      pluginId: this.pluginId,
      data: encryptedData,
    };

    // Upsert to database
    await this.db
      .insert(pluginConfigs)
      .values({
        pluginId: this.pluginId,
        configId,
        data: versionedRecord as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [pluginConfigs.pluginId, pluginConfigs.configId],
        set: {
          data: versionedRecord as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
  }

  /** Load the stored row, migrate it to the current version and decrypt it. */
  private async load<T>({
    id: configId,
    config,
  }: {
    id: string;
    config: Versioned<T>;
  }): Promise<Record<string, unknown> | undefined> {
    const result = await this.db
      .select()
      .from(pluginConfigs)
      .where(
        and(
          eq(pluginConfigs.pluginId, this.pluginId),
          eq(pluginConfigs.configId, configId)
        )
      )
      .limit(1);

    if (result.length === 0) return undefined;

    const storedRecord = result[0].data as VersionedPluginRecord<
      Record<string, unknown>
    >;

    // Migrate the raw stored payload (the typed schema is applied afterwards)
    const migrating = new Versioned<Record<string, unknown>>({
      version: config.version,
      schema: z.record(z.string(), z.unknown()),
      migrations: config.migrations,
    });
    const migratedData = await migrating.parse(storedRecord);

    // Decrypt secrets
    const decryptedData = this.decryptSecrets(config.schema, migratedData);

    // Auto-save if migrated
    if (migrating.needsMigration(storedRecord)) {
      await this.set({ id: configId, config, data: decryptedData as T });
    }
    return decryptedData;
  }

  async get<T>({
    id: configId,
    config,
  }: {
    id: string;
    config: Versioned<T>;
  }): Promise<T | undefined> {
    const decryptedData = await this.load({ id: configId, config });
    if (decryptedData === undefined) return undefined;

    // Validate with schema. Bounds enforce on WRITE; a stored config that only
    // exceeds a limit tightened since it was saved still loads (with ONE
    // warning) so an upgrade never locks an operator out. Any other validation
    // issue still throws.
    return parseStoredConfig({
      schema: config.schema,
      data: decryptedData,
      onBoundViolation: ({ paths }) => {
        this.logger.warn(
          `Stored config "${configId}" of plugin "${this.pluginId}" exceeds the 1.0 limit ` +
            `at: ${paths.join(", ") || "(root)"}. Loaded as stored; save the config to fix.`,
          { pluginId: this.pluginId, configId, paths }
        );
      },
    });
  }

  async getRedacted<T>({
    id: configId,
    config,
  }: {
    id: string;
    config: Versioned<T>;
  }): Promise<Partial<T> | undefined> {
    const decryptedData = await this.load({ id: configId, config });
    if (decryptedData === undefined) return undefined;
    // Redact secrets for return
    return this.redactSecrets(config.schema, decryptedData) as Partial<T>;
  }

  async delete({ id: configId }: { id: string }): Promise<void> {
    await this.db
      .delete(pluginConfigs)
      .where(
        and(
          eq(pluginConfigs.pluginId, this.pluginId),
          eq(pluginConfigs.configId, configId)
        )
      );
  }

  async list(): Promise<string[]> {
    const results = await this.db
      .select({ configId: pluginConfigs.configId })
      .from(pluginConfigs)
      .where(eq(pluginConfigs.pluginId, this.pluginId));

    return results.map((r) => r.configId);
  }
}
