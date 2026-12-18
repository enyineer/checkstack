import { encrypt, decrypt } from "@checkstack/backend-api/host";
import { type SafeDatabase } from "@checkstack/backend-api";
import { qualifyId, Versioned } from "@checkstack/common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import type { SecretMetadata } from "@checkstack/secrets-common";
import { asc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { pluginMetadata } from "./plugin-metadata";
import * as schema from "./schema";

/**
 * Stable id of the default local backend, qualified with this plugin
 * (`secrets-backend-local.local`). It is PERSISTED as the active backend.
 */
export const LOCAL_SECRET_BACKEND_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: "local",
});

type Db = SafeDatabase<typeof schema>;

type SecretRow = typeof schema.secrets.$inferSelect;

/**
 * Map a stored row to its public metadata. Pure + exported so the
 * no-value-leak guarantee is unit-testable: the result carries `hasValue`
 * but never the encrypted/decrypted value.
 */
export function toSecretMetadata(row: SecretRow): SecretMetadata {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    hasValue: row.encryptedValue.length > 0,
    backend: LOCAL_SECRET_BACKEND_ID,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Build the default local {@link SecretBackend}: AES-256-GCM values in the
 * `secrets` table. `set`/`delete` are supported (read-write); `get`
 * decrypts a single value; `list` returns metadata only (never values).
 */
export function createLocalSecretBackend({ db }: { db: Db }): SecretBackend {
  return {
    id: LOCAL_SECRET_BACKEND_ID,
    label: "Local encrypted store",
    description:
      "Secret values are encrypted with the platform master key and kept in the Checkstack database.",
    icon: "KeyRound",
    // Nothing to configure: the local store has no connection settings.
    config: new Versioned({ version: 1, schema: z.object({}) }),
    capabilities: {
      write: true,
      default: true,
      versions: false,
      rotate: false,
    },

    async get({ name }) {
      const rows = await db
        .select()
        .from(schema.secrets)
        .where(eq(schema.secrets.name, name));
      const row = rows[0];
      if (!row) return;
      return { value: decrypt(row.encryptedValue) };
    },

    async set({ name, value, description, createdBy }) {
      const encryptedValue = encrypt(value);
      const existing = await db
        .select()
        .from(schema.secrets)
        .where(eq(schema.secrets.name, name));

      if (existing[0]) {
        await db
          .update(schema.secrets)
          .set({
            encryptedValue,
            // Only overwrite description when explicitly provided.
            ...(description === undefined ? {} : { description }),
            updatedAt: new Date(),
          })
          .where(eq(schema.secrets.name, name));
        return;
      }

      await db.insert(schema.secrets).values({
        id: uuidv4(),
        name,
        encryptedValue,
        description: description ?? null,
        createdBy: createdBy ?? null,
      });
    },

    async delete({ name }) {
      await db.delete(schema.secrets).where(eq(schema.secrets.name, name));
    },

    async list({ cursor, limit }) {
      // Keyset pagination on the unique name: the cursor is the last name of
      // the previous page, so a concurrent write never skips or repeats a row.
      const rows = await db
        .select()
        .from(schema.secrets)
        .where(
          cursor === undefined ? undefined : gt(schema.secrets.name, cursor),
        )
        .orderBy(asc(schema.secrets.name))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      return {
        items: page.map((row) => toSecretMetadata(row)),
        ...(rows.length > limit ? { nextCursor: page.at(-1)?.name } : {}),
      };
    },
  };
}
