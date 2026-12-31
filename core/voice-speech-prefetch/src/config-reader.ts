import {
  DecryptionError,
  decryptConfigSecrets,
} from "@checkstack/backend-api/host";
import type { Pool } from "pg";
import { type ConfigService } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  parseStoredConfig,
  type Versioned,
  type VersionedPluginRecord,
} from "@checkstack/common";
import { z } from "zod";

/**
 * A READ-ONLY view of the platform's `plugin_configs` rows of ONE plugin: the
 * same rows the app's `ConfigService` reads (proxy, certificates and mirror
 * rules of the outbound network; the storage adapter selection), read the same
 * way: migrated to the current version, secrets decrypted with the same
 * `ENCRYPTION_MASTER_KEY`, validated by the same schema. It writes nothing: a
 * one-shot command must never change the platform's settings.
 */
const readOnly = (): never => {
  throw new Error(
    "The prefetch reads the platform settings; it never writes them.",
  );
};

export function createDatabaseConfigReader({
  pool,
  pluginId,
}: {
  pool: Pick<Pool, "query">;
  pluginId: string;
}): ConfigService {
  async function load<T>({
    id,
    config,
  }: {
    id: string;
    config: Versioned<T>;
  }): Promise<Record<string, unknown> | undefined> {
    const result = await pool.query<{
      data: VersionedPluginRecord<Record<string, unknown>>;
    }>(
      "SELECT data FROM plugin_configs WHERE plugin_id = $1 AND config_id = $2 LIMIT 1",
      [pluginId, id],
    );
    const stored = result.rows[0]?.data;
    if (!stored) return undefined;
    const migrated = await config.migrateRecord(stored);
    const data = z.record(z.string(), z.unknown()).parse(migrated.data);
    return decryptConfigSecrets({
      schema: config.schema,
      data,
      onFailure: ({ key, error }) => {
        throw new DecryptionError(
          `Failed to decrypt secret config field "${key}" for plugin "${pluginId}". Is ENCRYPTION_MASTER_KEY the key the app uses? (${extractErrorMessage(error)})`,
          { cause: error },
        );
      },
    });
  }

  return {
    async get<T>({
      id,
      config,
    }: {
      id: string;
      config: Versioned<T>;
    }): Promise<T | undefined> {
      const data = await load({ id, config });
      if (data === undefined) return undefined;
      return parseStoredConfig({
        schema: config.schema,
        data,
        onBoundViolation: () => {},
      });
    },
    getRedacted: readOnly,
    // The prefetch reader serves a handful of known ids at boot, never a page.
    async getMany<T>({
      entries,
    }: {
      entries: ReadonlyArray<{ id: string; config: Versioned<T> }>;
    }): Promise<Map<string, T>> {
      const found = new Map<string, T>();
      for (const { id, config } of entries) {
        const data = await load({ id, config });
        if (data === undefined) continue;
        found.set(
          id,
          parseStoredConfig({ schema: config.schema, data, onBoundViolation: () => {} }),
        );
      }
      return found;
    },
    set: readOnly,
    delete: readOnly,
    async list(): Promise<string[]> {
      const result = await pool.query<{ config_id: string }>(
        "SELECT config_id FROM plugin_configs WHERE plugin_id = $1",
        [pluginId],
      );
      return result.rows.map((row) => row.config_id);
    },
  };
}
