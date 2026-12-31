import type { SafeDatabase } from "@checkstack/backend-api";
import { and, eq } from "drizzle-orm";
import * as schema from "../schema";
import { hasObjectId } from "./provenance-event.logic";

type Db = SafeDatabase<typeof schema>;
type ProvenanceRow = typeof schema.provenance.$inferSelect;

interface DetachedKey {
  namespace: string;
  kind: string;
  entityName: string;
  /**
   * The repository that created the object. Only a file of the same repository
   * takes it up again; another one never takes over an object by its name.
   */
  repository: string;
}

const whereKey = ({ namespace, kind, entityName, repository }: DetachedKey) =>
  and(
    eq(schema.detachedObjects.namespace, namespace),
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
  for (const row of rows) {
    const { namespace, kind, entityName, repository, entityId, deprecatedSpellingAllowed } = row;
    if (!hasObjectId(entityId)) continue;
    await db
      .insert(schema.detachedObjects)
      .values({ namespace, kind, entityName, repository, entityId, deprecatedSpellingAllowed })
      .onConflictDoUpdate({
        target: [
          schema.detachedObjects.namespace,
          schema.detachedObjects.kind,
          schema.detachedObjects.entityName,
          schema.detachedObjects.repository,
        ],
        set: { entityId, deprecatedSpellingAllowed, detachedAt: new Date() },
      });
  }
}

/** The object this repository created under the name before, if any. */
export async function findDetachedObject({
  db,
  ...key
}: DetachedKey & { db: Db }): Promise<
  { entityId: string; deprecatedSpellingAllowed: boolean } | undefined
> {
  const rows = await db
    .select({
      entityId: schema.detachedObjects.entityId,
      deprecatedSpellingAllowed: schema.detachedObjects.deprecatedSpellingAllowed,
    })
    .from(schema.detachedObjects)
    .where(whereKey(key));
  return rows[0];
}

/** The name is tracked again: forget the detached object. */
export async function adoptDetachedObject({
  db,
  ...key
}: DetachedKey & { db: Db }): Promise<void> {
  await db.delete(schema.detachedObjects).where(whereKey(key));
}
