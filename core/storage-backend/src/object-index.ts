import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { StoredObject } from "@checkstack/storage-backend-api";
import { storageObject } from "./schema";

/**
 * The platform's record of every stored object and the adapter that holds it.
 * Postgres is the source of truth, so every pod answers the same.
 */
export interface ObjectIndex {
  get(args: {
    namespace: string;
    sha256: string;
  }): Promise<StoredObject | undefined>;
  /** Insert, or keep the existing row (first writer wins). Returns the row that stands. */
  insert(args: {
    object: Omit<StoredObject, "createdAt">;
  }): Promise<StoredObject>;
  /** Re-point a row at the adapter that now holds the bytes (a lost object re-stored). */
  repoint(args: {
    namespace: string;
    sha256: string;
    adapterId: string;
  }): Promise<void>;
  /** Flip a row to `to` only while it still says `from` (a move step). True when it flipped. */
  moveRow(args: {
    namespace: string;
    sha256: string;
    from: string;
    to: string;
  }): Promise<boolean>;
  remove(args: { namespace: string; sha256: string }): Promise<void>;
  list(args: {
    namespace: string;
    cursor?: string;
    limit: number;
  }): Promise<{ items: StoredObject[]; nextCursor?: string }>;
  /** Objects of `namespaces` NOT on `adapterId`: the work set of a move (oldest first). */
  listNotOnAdapter(args: {
    namespaces: readonly string[];
    adapterId: string;
    limit: number;
  }): Promise<StoredObject[]>;
  countNotOnAdapter(args: {
    namespaces: readonly string[];
    adapterId: string;
  }): Promise<{ objects: number; bytes: number }>;
  /** A page of a namespace in SHA-256 order (for the clean-up, which walks every object). */
  page(args: {
    namespace: string;
    limit: number;
    afterSha256?: string;
  }): Promise<StoredObject[]>;
  /** Object count and bytes grouped by namespace and adapter. */
  usage(): Promise<
    { namespace: string; adapterId: string; objects: number; bytes: number }[]
  >;
}

type Schema = { storageObject: typeof storageObject };

function toObject(row: typeof storageObject.$inferSelect): StoredObject {
  return {
    namespace: row.namespace,
    sha256: row.sha256,
    size: row.size,
    contentType: row.contentType,
    adapterId: row.adapterId,
    createdAt: row.createdAt,
  };
}

/** Cursor of a listing: `<ISO created_at>|<sha256>` (stable even while rows are added). */
function encodeCursor(object: StoredObject): string {
  return `${object.createdAt.toISOString()}|${object.sha256}`;
}

function decodeCursor(cursor: string): { createdAt: Date; sha256: string } {
  const [iso, sha256] = cursor.split("|");
  const createdAt = new Date(iso ?? "");
  if (Number.isNaN(createdAt.getTime()) || !sha256) {
    throw new Error("Invalid storage listing cursor.");
  }
  return { createdAt, sha256 };
}

export function createObjectIndex({
  db,
}: {
  db: SafeDatabase<Schema>;
}): ObjectIndex {
  return {
    async get({ namespace, sha256 }) {
      const [row] = await db
        .select()
        .from(storageObject)
        .where(
          and(
            eq(storageObject.namespace, namespace),
            eq(storageObject.sha256, sha256),
          ),
        )
        .limit(1);
      return row ? toObject(row) : undefined;
    },

    async insert({ object }) {
      await db
        .insert(storageObject)
        .values(object)
        .onConflictDoNothing({
          target: [storageObject.namespace, storageObject.sha256],
        });
      const [row] = await db
        .select()
        .from(storageObject)
        .where(
          and(
            eq(storageObject.namespace, object.namespace),
            eq(storageObject.sha256, object.sha256),
          ),
        )
        .limit(1);
      if (!row) throw new Error("Storage index insert did not persist.");
      return toObject(row);
    },

    async repoint({ namespace, sha256, adapterId }) {
      await db
        .update(storageObject)
        .set({ adapterId })
        .where(
          and(
            eq(storageObject.namespace, namespace),
            eq(storageObject.sha256, sha256),
          ),
        );
    },

    async moveRow({ namespace, sha256, from, to }) {
      const updated = await db
        .update(storageObject)
        .set({ adapterId: to })
        .where(
          and(
            eq(storageObject.namespace, namespace),
            eq(storageObject.sha256, sha256),
            eq(storageObject.adapterId, from),
          ),
        )
        .returning({ sha256: storageObject.sha256 });
      return updated.length > 0;
    },

    async remove({ namespace, sha256 }) {
      await db
        .delete(storageObject)
        .where(
          and(
            eq(storageObject.namespace, namespace),
            eq(storageObject.sha256, sha256),
          ),
        );
    },

    async list({ namespace, cursor, limit }) {
      const conditions = [eq(storageObject.namespace, namespace)];
      if (cursor) {
        const after = decodeCursor(cursor);
        // Newest first: rows strictly after the cursor in (created_at desc, sha256 desc).
        conditions.push(
          sql`(${storageObject.createdAt}, ${storageObject.sha256}) < (${after.createdAt.toISOString()}, ${after.sha256})`,
        );
      }
      const rows = await db
        .select()
        .from(storageObject)
        .where(and(...conditions))
        .orderBy(desc(storageObject.createdAt), desc(storageObject.sha256))
        .limit(limit + 1);
      const items = rows.slice(0, limit).map((row) => toObject(row));
      const last = items.at(-1);
      return {
        items,
        ...(rows.length > limit && last
          ? { nextCursor: encodeCursor(last) }
          : {}),
      };
    },

    async listNotOnAdapter({ namespaces, adapterId, limit }) {
      if (namespaces.length === 0) return [];
      const rows = await db
        .select()
        .from(storageObject)
        .where(
          and(
            inArray(storageObject.namespace, [...namespaces]),
            ne(storageObject.adapterId, adapterId),
          ),
        )
        .orderBy(asc(storageObject.createdAt), asc(storageObject.sha256))
        .limit(limit);
      return rows.map((row) => toObject(row));
    },

    async countNotOnAdapter({ namespaces, adapterId }) {
      if (namespaces.length === 0) return { objects: 0, bytes: 0 };
      const [row] = await db
        .select({
          objects: count(),
          bytes: sql<number>`coalesce(sum(${storageObject.size}), 0)`.mapWith(
            Number,
          ),
        })
        .from(storageObject)
        .where(
          and(
            inArray(storageObject.namespace, [...namespaces]),
            ne(storageObject.adapterId, adapterId),
          ),
        );
      return { objects: row?.objects ?? 0, bytes: row?.bytes ?? 0 };
    },

    async page({ namespace, limit, afterSha256 }) {
      const conditions = [eq(storageObject.namespace, namespace)];
      if (afterSha256) {
        conditions.push(sql`${storageObject.sha256} > ${afterSha256}`);
      }
      const rows = await db
        .select()
        .from(storageObject)
        .where(and(...conditions))
        .orderBy(asc(storageObject.sha256))
        .limit(limit);
      return rows.map((row) => toObject(row));
    },

    async usage() {
      const rows = await db
        .select({
          namespace: storageObject.namespace,
          adapterId: storageObject.adapterId,
          objects: count(),
          bytes: sql<number>`coalesce(sum(${storageObject.size}), 0)`.mapWith(
            Number,
          ),
        })
        .from(storageObject)
        .groupBy(storageObject.namespace, storageObject.adapterId);
      return rows;
    },
  };
}
