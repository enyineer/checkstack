import {
  decryptConfigSecrets,
  DecryptionError,
  encryptConfigSecrets,
  hasUnencryptedSecret,
} from "@checkstack/backend-api/host";
import { SafeDatabase } from "@checkstack/backend-api";
import { eq, and, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  ConfigService,
  mergeConfigSecrets,
  redactConfigSecrets,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  toRecord,
  VersionedPluginRecord,
  Versioned,
  parseStoredConfig,
  type Logger,
} from "@checkstack/common";
import { pluginConfigs } from "../schema";
import { rootLogger } from "../logger";

/**
 * How long a secret that an older release stored in the clear waits before it
 * is encrypted in place. A pod of that release cannot decrypt it where it did
 * not expect ciphertext, so the rewrite waits until a rolling upgrade is over.
 * Reads work either way.
 */
export const REENCRYPT_DELAY_MS = 10 * 60_000;

/**
 * Implementation of ConfigService.
 * Provides plugin-scoped configuration management with automatic secret handling.
 */
export class ConfigServiceImpl implements ConfigService {
  private readonly logger: Logger;
  private readonly reencryptDelayMs: number;
  /** Configs with a pending rewrite, so repeated reads schedule only one. */
  private readonly pendingReencrypts = new Set<string>();

  constructor(
    private readonly pluginId: string,
    private readonly db: SafeDatabase<Record<string, unknown>>,
    logger?: Logger,
    { reencryptDelayMs = REENCRYPT_DELAY_MS }: { reencryptDelayMs?: number } = {}
  ) {
    this.reencryptDelayMs = reencryptDelayMs;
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
   * Decrypt every secret of a config object, at any depth (the shared
   * implementation, see `decryptConfigSecrets`). FAIL LOUD + FAIL CLOSED: the
   * previous behavior silently substituted the raw ciphertext as if it were
   * the plaintext secret. Instead the failure is logged (field path and plugin only,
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

  /** The stored payload carried to the current shape, secrets still encrypted. */
  private async migrated<T>({
    config,
    record,
  }: {
    config: Versioned<T>;
    record: VersionedPluginRecord<Record<string, unknown>>;
  }): Promise<Record<string, unknown>> {
    const { data } = await config.migrateRecord(record);
    return z.record(z.string(), z.unknown()).parse(data);
  }

  async set<T>({
    id: configId,
    config,
    data,
    complete = false,
  }: {
    id: string;
    config: Versioned<T>;
    data: T;
    complete?: boolean;
  }): Promise<void> {
    if (complete) {
      await this.write({
        configId,
        config,
        data: data as Record<string, unknown>,
      });
      return;
    }
    const existingRecord = await this.readRecord(configId);

    let stored: Record<string, unknown> | undefined;
    if (existingRecord) {
      try {
        // Kept secrets are matched in the CURRENT shape: a migration may have
        // renamed or moved the field.
        stored = await this.migrated({ config, record: existingRecord });
      } catch {
        // A row that no longer migrates must not block the save that repairs it.
        stored = existingRecord.data;
      }
    }

    await this.write({
      configId,
      config,
      data: mergeConfigSecrets({
        schema: config.schema,
        incoming: data as Record<string, unknown>,
        stored,
      }),
    });
  }

  /** Encrypt and upsert a complete config. */
  private async write<T>({
    configId,
    config,
    data,
    onlyIfStillStored,
  }: {
    configId: string;
    config: Versioned<T>;
    data: Record<string, unknown>;
    /**
     * Write only while the row still holds this record, so a rewrite that a
     * READ triggers never undoes a save another pod made in between.
     */
    onlyIfStillStored?: VersionedPluginRecord<Record<string, unknown>>;
  }): Promise<void> {
    const versionedRecord: VersionedPluginRecord<Record<string, unknown>> = {
      version: config.version,
      pluginId: this.pluginId,
      data: encryptConfigSecrets({ schema: config.schema, data }),
    };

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
        ...(onlyIfStillStored
          ? {
              setWhere: sql`${pluginConfigs.data}::jsonb = ${JSON.stringify(onlyIfStillStored)}::jsonb`,
            }
          : {}),
      });
  }

  private async readRecord(
    configId: string
  ): Promise<VersionedPluginRecord<Record<string, unknown>> | undefined> {
    const rows = await this.db
      .select()
      .from(pluginConfigs)
      .where(
        and(
          eq(pluginConfigs.pluginId, this.pluginId),
          eq(pluginConfigs.configId, configId)
        )
      )
      .limit(1);
    return rows[0]?.data as
      | VersionedPluginRecord<Record<string, unknown>>
      | undefined;
  }

  /**
   * Encrypt the secrets an older release left in the clear (it did not look
   * into every nested field), without anyone saving the config again. Safe on
   * every pod at once and safe to interrupt: the write only lands on the row it
   * read, and the next read after a restart schedules it again.
   */
  private scheduleReencrypt<T>({
    configId,
    config,
  }: {
    configId: string;
    config: Versioned<T>;
  }): void {
    if (this.pendingReencrypts.has(configId)) return;
    this.pendingReencrypts.add(configId);
    const run = async () => {
      try {
        const record = await this.readRecord(configId);
        if (!record) return;
        const { schema } = config;
        const data = await this.migrated({ config, record });
        if (!hasUnencryptedSecret({ schema, data })) return;
        await this.write({
          configId,
          config,
          data,
          onlyIfStillStored: record,
        });
        this.logger.info(
          `Encrypted the secrets of stored config "${configId}" of plugin "${this.pluginId}" in place.`
        );
      } catch (error) {
        this.logger.warn(
          `Could not encrypt the stored config "${configId}" of plugin "${this.pluginId}" yet; it is tried again after the next read: ${extractErrorMessage(error)}`
        );
      } finally {
        this.pendingReencrypts.delete(configId);
      }
    };
    setTimeout(() => void run(), this.reencryptDelayMs).unref();
  }

  /** Load the stored row, migrate it to the current version and decrypt it. */
  private async load<T>({
    id: configId,
    config,
  }: {
    id: string;
    config: Versioned<T>;
  }): Promise<Record<string, unknown> | undefined> {
    return this.loadRecord({
      configId,
      config,
      storedRecord: await this.readRecord(configId),
    });
  }

  /** {@link load} for a row that was already read. */
  private async loadRecord<T>({
    configId,
    config,
    storedRecord,
  }: {
    configId: string;
    config: Versioned<T>;
    storedRecord: VersionedPluginRecord<Record<string, unknown>> | undefined;
  }): Promise<Record<string, unknown> | undefined> {
    if (storedRecord === undefined) return undefined;

    // Migrate the raw stored payload (the typed schema is applied afterwards,
    // once the secret fields are decrypted)
    const migratedData = await this.migrated({ config, record: storedRecord });

    if (hasUnencryptedSecret({ schema: config.schema, data: migratedData })) {
      this.scheduleReencrypt({ configId, config });
    }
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
    return this.parseStored({ configId, config, decryptedData });
  }

  async getMany<T>({
    entries,
    onUnreadable,
  }: {
    entries: ReadonlyArray<{ id: string; config: Versioned<T> }>;
    onUnreadable?: (args: { id: string; error: unknown }) => void;
  }): Promise<Map<string, T>> {
    const result = new Map<string, T>();
    const ids = [...new Set(entries.map((entry) => entry.id))];
    if (ids.length === 0) return result;
    const rows = await this.db
      .select()
      .from(pluginConfigs)
      .where(
        and(
          eq(pluginConfigs.pluginId, this.pluginId),
          inArray(pluginConfigs.configId, ids)
        )
      );
    const recordOf = new Map(
      rows.map((row) => [
        row.configId,
        row.data as VersionedPluginRecord<Record<string, unknown>>,
      ])
    );
    for (const { id: configId, config } of entries) {
      try {
        const decryptedData = await this.loadRecord({
          configId,
          config,
          storedRecord: recordOf.get(configId),
        });
        if (decryptedData === undefined) continue;
        result.set(
          configId,
          this.parseStored({ configId, config, decryptedData })
        );
      } catch (error) {
        if (!onUnreadable) throw error;
        onUnreadable({ id: configId, error });
      }
    }
    return result;
  }

  private parseStored<T>({
    configId,
    config,
    decryptedData,
  }: {
    configId: string;
    config: Versioned<T>;
    decryptedData: Record<string, unknown>;
  }): T {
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
    return redactConfigSecrets({
      schema: config.schema,
      data: decryptedData,
    }) as Partial<T>;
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
