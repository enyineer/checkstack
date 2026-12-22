import { encrypt, decryptConfigSecrets, DecryptionError, isEncrypted } from "@checkstack/backend-api/host";
import { SafeDatabase } from "@checkstack/backend-api";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import {
  ConfigService,
  VersionedPluginRecord,
  Versioned,
  isSecretSchema,
  parseStoredConfig,
  type Logger,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  toRecord,
} from "@checkstack/common";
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
   * Recursively decrypt secret fields in a config object (the shared
   * implementation, see `decryptConfigSecrets`). FAIL LOUD + FAIL CLOSED: the
   * previous behaviour silently substituted the raw ciphertext as if it were
   * the plaintext secret. Instead the failure is logged (key and plugin only,
   * never the value or ciphertext) and a typed DecryptionError fails the WHOLE
   * config read: a config is consumed as a unit, and a partial object with a
   * silently-missing secret is more surprising than a clear hard error.
   */
  private decryptSecrets(
    schema: z.ZodTypeAny,
    data: Record<string, unknown>
  ): Record<string, unknown> {
    return decryptConfigSecrets({
      schema,
      data,
      onFailure: ({ key, error }) => {
        this.logger.error("Failed to decrypt secret config field", {
          pluginId: this.pluginId,
          configKey: key,
          error: extractErrorMessage(error),
        });
        throw new DecryptionError(
          `Failed to decrypt secret config field "${key}" for plugin "${this.pluginId}"`,
          { cause: error }
        );
      },
    });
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
        data: toRecord(versionedRecord),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [pluginConfigs.pluginId, pluginConfigs.configId],
        set: {
          data: toRecord(versionedRecord),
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

    // Migrate the raw stored payload (the typed schema is applied afterwards,
    // once the secret fields are decrypted)
    const migrated = await config.migrateRecord(storedRecord);
    const migratedData = z
      .record(z.string(), z.unknown())
      .parse(migrated.data);

    // The row keeps its version until somebody saves it. A read that wrote the
    // newer version back would break pods of the previous release, which still
    // read this row while an upgrade is rolled out.
    return this.decryptSecrets(config.schema, migratedData);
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

    // Validate with schema. A limit applies to NEW values: a stored config that
    // only exceeds a limit tightened since it was saved loads, works and can be
    // saved again as it is, so there is nothing for an operator to do (hence
    // debug). Any other validation issue still throws.
    return parseStoredConfig({
      schema: config.schema,
      data: decryptedData,
      onBoundViolation: ({ paths }) => {
        this.logger.debug(
          `Stored config "${configId}" of plugin "${this.pluginId}" is above a newer limit ` +
            `at: ${paths.join(", ") || "(root)"}. Its values keep working as stored.`,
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
