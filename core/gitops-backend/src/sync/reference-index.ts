import type { SafeDatabase } from "@checkstack/backend-api";
import { entityKeyOf, extractEntityRefs, namespaceOf } from "@checkstack/gitops-common";
import { notLike } from "drizzle-orm";
import * as schema from "../schema";
import { hasObjectId } from "./provenance-event.logic";

/** `entityKeyOf` (`<Kind>::<name>` for our kinds) to the object id it resolved to, null when to nothing. */
export type ResolvedRefs = Record<string, string | null>;

export interface ReferenceIndex {
  /**
   * Whether every reference of an unchanged file still points at the object it
   * pointed at when the file was last applied. The file text alone cannot tell:
   * an object that was deleted and created again has a new id, and whatever
   * linked to the old one is gone.
   */
  areCurrent(args: {
    /** The row's `resolvedRefs`; null on a row older than that column. */
    stored: ResolvedRefs | null | undefined;
    spec: unknown;
  }): Promise<boolean>;
  /** An object this sync applied, so files after it are compared with its id. */
  record(args: {
    namespace: string;
    kind: string;
    entityName: string;
    entityId: string;
  }): void;
}

interface CurrentObjects {
  owners: Map<string, { entityId: string; synced: boolean }>;
  /** `<Kind>::<name>::<id>` of objects that exist but are no longer tracked. */
  detached: Set<string>;
}

/**
 * The ids references point at now, read once per sync and only when a file has
 * references. A change another provider makes meanwhile is seen by the next sync.
 */
export function createReferenceIndex({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ReferenceIndex {
  let current: CurrentObjects | undefined;

  const load = async (): Promise<CurrentObjects> => {
    const { provenance, detachedObjects } = schema;
    const rows = await db
      .select({
        namespace: provenance.namespace,
        kind: provenance.kind,
        entityName: provenance.entityName,
        entityId: provenance.entityId,
        status: provenance.status,
      })
      .from(provenance)
      .where(notLike(provenance.entityId, "pending-%"));
    const detached = await db.select().from(detachedObjects);
    return {
      owners: new Map(
        rows
          .filter(({ entityId }) => hasObjectId(entityId))
          .map(({ namespace, kind, entityName, entityId, status }) => [
            entityKeyOf({ namespace, kind, name: entityName }),
            { entityId, synced: status === "synced" },
          ]),
      ),
      detached: new Set(
        detached.map(
          ({ namespace, kind, entityName, entityId }) =>
            `${entityKeyOf({ namespace, kind, name: entityName })}::${entityId}`,
        ),
      ),
    };
  };

  return {
    async areCurrent({ stored, spec }) {
      const keys = stored ? Object.keys(stored) : extractEntityRefs(spec).map((ref) =>
            entityKeyOf({ namespace: namespaceOf(ref.apiVersion), kind: ref.kind, name: ref.name }),
          );
      if (keys.length === 0) return true;
      current ??= await load();
      const { owners, detached } = current;
      // Unknown: apply the file once more, which stores them. Not while one of
      // them resolves to nothing, or a file that was fine becomes an error.
      if (!stored) return !keys.every((key) => owners.get(key)?.synced);
      return Object.entries(stored).every(([key, entityId]) => {
        const owner = owners.get(key);
        if (entityId === null) return !owner?.synced;
        if (owner) return owner.entityId === entityId;
        return detached.has(`${key}::${entityId}`);
      });
    },
    record({ namespace, kind, entityName, entityId }) {
      current?.owners.set(entityKeyOf({ namespace, kind, name: entityName }), {
        entityId,
        synced: true,
      });
    },
  };
}
