import type { SafeDatabase } from "@checkstack/backend-api";
import { and, eq } from "drizzle-orm";
import * as schema from "../schema";
import { hasObjectId } from "./provenance-event.logic";

type Db = SafeDatabase<typeof schema>;
type ProvenanceRow = typeof schema.provenance.$inferSelect;

interface DetachedKey {
  kind: string;
  entityName: string;
  /**
   * The repository that created the object. Only a file of the same repository
   * takes it up again; another one never takes over an object by its name.
   */
  repository: string;
}

const whereKey = ({ kind, entityName, repository }: DetachedKey) =>
  and(
    eq(schema.detachedObjects.kind, kind),
    eq(schema.detachedObjects.entityName, entityName),
    eq(schema.detachedObjects.repository, repository),
  );

/**
 * Remember the objects of provenance rows that are about to be deleted while the
 * objects stay. Call it in the transaction that deletes the rows.
 */
export async function detachObjects({
  db,
  rows,
}: {
  db: Pick<Db, "insert">;
  rows: readonly ProvenanceRow[];
}): Promise<void> {
  for (const { kind, entityName, repository, entityId } of rows) {
    if (!hasObjectId(entityId)) continue;
    await db
      .insert(schema.detachedObjects)
      .values({ kind, entityName, repository, entityId })
      .onConflictDoUpdate({
        target: [
          schema.detachedObjects.kind,
          schema.detachedObjects.entityName,
          schema.detachedObjects.repository,
        ],
        set: { entityId, detachedAt: new Date() },
      });
  }
}

/** The id of the object this repository created under the name before, if any. */
export async function findDetachedObject({
  db,
  ...key
}: DetachedKey & { db: Db }): Promise<string | undefined> {
  const rows = await db
    .select({ entityId: schema.detachedObjects.entityId })
    .from(schema.detachedObjects)
    .where(whereKey(key));
  return rows[0]?.entityId;
}

/** The name is tracked again: forget the detached object. */
export async function adoptDetachedObject({
  db,
  ...key
}: DetachedKey & { db: Db }): Promise<void> {
  await db.delete(schema.detachedObjects).where(whereKey(key));
}
