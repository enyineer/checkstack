import { and, asc, eq, gt, inArray, lt, max, ne, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import * as schema from "./schema";

/**
 * Orphan grant sweep.
 *
 * A team grant (relation tuple) names an object by opaque id. When the object is
 * deleted by a path that never told auth (a cascade, a GitOps reconcile, an older
 * release), its tuples stay behind and the team page lists a grant on something
 * that no longer exists. This sweep removes them.
 *
 * SAFETY (the whole point of the design - a wrong delete removes a live grant):
 * - Only tuples whose object type has a registered resolver are examined; with no
 *   resolver auth cannot know whether the object exists, so it never deletes.
 * - Existence is decided by the OWNING plugin: its `resolve` is asked, set
 *   based and in pages, which ids it still knows. Only ids it did not return are
 *   deleted. A resolver that throws skips that type entirely.
 * - Type-level tuples (`object_id = '*'`) are never touched.
 * - Tuples written in the last {@link ORPHAN_GRACE_MS} are never touched, so an
 *   in-flight create (row committed, tuple written a moment later, or the
 *   reverse after a failover) cannot be raced.
 * - Idempotent: a second run finds nothing.
 */

/** Tuples younger than this are never swept. */
export const ORPHAN_GRACE_MS = 10 * 60 * 1000;
/** Object ids resolved per owning-plugin call. */
export const ORPHAN_SWEEP_PAGE_SIZE = 500;

/** The narrow slice of a resource resolver the sweep needs. */
export interface ExistenceResolver {
  resolve(args: { ids: string[] }): Promise<Map<string, unknown>>;
}

/** Storage the sweep reads and writes (a test seam over `relation_tuple`). */
export interface OrphanSweepStore {
  /** Distinct object types that have at least one concrete-object tuple. */
  listObjectTypes(): Promise<string[]>;
  /**
   * One page of distinct object ids of a type (ascending, after `afterId`),
   * restricted to objects whose NEWEST tuple is older than `olderThan`.
   */
  listObjectIds(args: {
    objectType: string;
    afterId?: string;
    limit: number;
    olderThan: Date;
  }): Promise<string[]>;
  /** Delete every tuple of the given objects; returns how many tuples went. */
  deleteObjects(args: {
    objectType: string;
    objectIds: string[];
  }): Promise<number>;
}

export interface OrphanSweepResult {
  /** Object types examined (had a resolver). */
  typesChecked: number;
  /** Object types skipped: no resolver, or the resolver failed. */
  typesSkipped: { objectType: string; reason: "no-resolver" | "resolver-failed" }[];
  /** Objects confirmed missing and cleaned, by type. */
  removedObjects: Record<string, string[]>;
  /** Tuples deleted in total. */
  removedTuples: number;
}

/**
 * Remove grants on objects their owning plugin confirms no longer exist.
 * `resolverFor` returns the resolver of a type, or undefined when none is
 * registered. `onTypeChanged` runs after a type lost tuples (cache busting).
 */
export async function sweepOrphanGrants({
  store,
  resolverFor,
  logger,
  now = new Date(),
  onTypeChanged,
  pageSize = ORPHAN_SWEEP_PAGE_SIZE,
}: {
  store: OrphanSweepStore;
  resolverFor: (objectType: string) => ExistenceResolver | undefined;
  logger: Pick<Logger, "info" | "warn" | "debug">;
  now?: Date;
  onTypeChanged?: (objectType: string) => Promise<void>;
  pageSize?: number;
}): Promise<OrphanSweepResult> {
  const result: OrphanSweepResult = {
    typesChecked: 0,
    typesSkipped: [],
    removedObjects: {},
    removedTuples: 0,
  };
  const olderThan = new Date(now.getTime() - ORPHAN_GRACE_MS);

  for (const objectType of await store.listObjectTypes()) {
    const resolver = resolverFor(objectType);
    if (!resolver) {
      result.typesSkipped.push({ objectType, reason: "no-resolver" });
      continue;
    }
    result.typesChecked += 1;
    try {
      const removed: string[] = [];
      let afterId: string | undefined;
      for (;;) {
        const ids = await store.listObjectIds({
          objectType,
          afterId,
          limit: pageSize,
          olderThan,
        });
        if (ids.length === 0) break;
        afterId = ids.at(-1);
        const known = await resolver.resolve({ ids });
        const missing = ids.filter((id) => !known.has(id));
        if (missing.length > 0) {
          result.removedTuples += await store.deleteObjects({
            objectType,
            objectIds: missing,
          });
          removed.push(...missing);
        }
        if (ids.length < pageSize) break;
      }
      if (removed.length > 0) {
        result.removedObjects[objectType] = removed;
        await onTypeChanged?.(objectType);
        logger.info(
          `[auth-backend] Removed team grants of ${removed.length} deleted ${objectType} object(s).`,
        );
      }
    } catch (error) {
      // A resolver that cannot answer proves nothing: leave the type alone.
      result.typesSkipped.push({ objectType, reason: "resolver-failed" });
      logger.warn(
        `[auth-backend] Orphan grant sweep skipped ${objectType}: ${String(error)}`,
      );
    }
  }
  return result;
}

/** The drizzle-backed {@link OrphanSweepStore} over `relation_tuple`. */
export function createOrphanSweepStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): OrphanSweepStore {
  const tuple = schema.relationTuple;
  return {
    async listObjectTypes() {
      const rows = await db
        .selectDistinct({ objectType: tuple.objectType })
        .from(tuple)
        .where(ne(tuple.objectId, "*"));
      return rows.map((row) => row.objectType).toSorted();
    },
    async listObjectIds({ objectType, afterId, limit, olderThan }) {
      const rows = await db
        .select({ objectId: tuple.objectId })
        .from(tuple)
        .where(
          and(
            eq(tuple.objectType, objectType),
            ne(tuple.objectId, "*"),
            afterId === undefined ? undefined : gt(tuple.objectId, afterId),
          ),
        )
        .groupBy(tuple.objectId)
        // The cut-off is encoded by the column (UTC): a bare Date next to a raw
        // expression is sent as local time.
        .having(lt(max(tuple.createdAt), sql.param(olderThan, tuple.createdAt)))
        .orderBy(asc(tuple.objectId))
        .limit(limit);
      return rows.map((row) => row.objectId);
    },
    async deleteObjects({ objectType, objectIds }) {
      if (objectIds.length === 0) return 0;
      const deleted = await db
        .delete(tuple)
        .where(
          and(
            eq(tuple.objectType, objectType),
            inArray(tuple.objectId, objectIds),
          ),
        )
        .returning({ objectId: tuple.objectId });
      return deleted.length;
    },
  };
}
