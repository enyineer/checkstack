import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  Sha256Accumulator,
  StorageObjectTooLargeError,
  bytesToStream,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import { STORAGE_POSTGRES_MAX_OBJECT_BYTES } from "@checkstack/storage-common";
import { storagePostgresObject } from "./schema";

type Schema = { storagePostgresObject: typeof storagePostgresObject };

/**
 * Small objects as `bytea` rows. A write is bounded by the 25 MB hard cap: the
 * declared size is checked BEFORE any byte is read, and the accumulator cuts a
 * stream off as soon as it exceeds the declared size, so a hostile or runaway
 * stream cannot fill memory. The row is inserted only after the bytes verify.
 */
const where = ({ namespace, sha256 }: { namespace: string; sha256: string }) =>
  and(
    eq(storagePostgresObject.namespace, namespace),
    eq(storagePostgresObject.sha256, sha256),
  );

export function createPostgresBackend({
  db,
  maxObjectBytes = STORAGE_POSTGRES_MAX_OBJECT_BYTES,
}: {
  db: SafeDatabase<Schema>;
  maxObjectBytes?: number;
}): StorageBackend {
  return {
    async put({ namespace, sha256, size, contentType, body }) {
      if (size > maxObjectBytes) {
        await body.cancel().catch(() => {});
        throw new StorageObjectTooLargeError({
          size,
          maxObjectBytes,
          adapterName: "PostgreSQL",
        });
      }
      const accumulator = new Sha256Accumulator({ sha256, size });
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulator.update({ chunk: value });
          chunks.push(value);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      }
      accumulator.assertMatches();
      await db
        .insert(storagePostgresObject)
        .values({
          namespace,
          sha256,
          size,
          contentType,
          data: new Uint8Array(Buffer.concat(chunks)),
        })
        .onConflictDoNothing({
          target: [
            storagePostgresObject.namespace,
            storagePostgresObject.sha256,
          ],
        });
    },

    async get({ namespace, sha256, range }) {
      const [row] = await db
        .select({
          data: storagePostgresObject.data,
          contentType: storagePostgresObject.contentType,
        })
        .from(storagePostgresObject)
        .where(where({ namespace, sha256 }))
        .limit(1);
      if (!row) return;
      const start = range?.start ?? 0;
      const end =
        range?.endInclusive === undefined
          ? row.data.byteLength
          : Math.min(range.endInclusive + 1, row.data.byteLength);
      return {
        stream: bytesToStream({ bytes: row.data.subarray(start, end) }),
        size: row.data.byteLength,
        contentType: row.contentType,
      };
    },

    async head({ namespace, sha256 }) {
      const [row] = await db
        .select({
          size: storagePostgresObject.size,
          contentType: storagePostgresObject.contentType,
        })
        .from(storagePostgresObject)
        .where(where({ namespace, sha256 }))
        .limit(1);
      return row ? { size: row.size, contentType: row.contentType } : undefined;
    },

    async delete({ namespace, sha256 }) {
      await db
        .delete(storagePostgresObject)
        .where(where({ namespace, sha256 }));
    },

    async list({ namespace, cursor, limit = 1000 }) {
      const rows = await db
        .select({
          sha256: storagePostgresObject.sha256,
          size: storagePostgresObject.size,
        })
        .from(storagePostgresObject)
        .where(
          and(
            eq(storagePostgresObject.namespace, namespace),
            cursor ? gt(storagePostgresObject.sha256, cursor) : sql`true`,
          ),
        )
        .orderBy(asc(storagePostgresObject.sha256))
        .limit(limit + 1);
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      return {
        items,
        ...(rows.length > limit && last ? { nextCursor: last.sha256 } : {}),
      };
    },
  };
}
