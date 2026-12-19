import { coreHooks } from "./hooks";
import type { OutboxExecutor } from "./event-bus-types";
import type { EmitHookFn } from "./rpc";

/** The three lifecycle moments every team-scoped resource type announces. */
export type ResourceLifecycleEvent = "created" | "updated" | "deleted";

/** Most ids one delivery carries; larger batches are split (see the hook payload). */
const MAX_IDS_PER_DELIVERY = 1000;

/**
 * Announce that resources of a team-scopable type were created, updated or
 * deleted: the ONE call an owning plugin makes from every write path (RPC
 * handler, bulk operation, GitOps sync, import, AI or automation action).
 *
 * The three hooks are OUTBOX hooks: the event is recorded in the database
 * (through `tx` when the write runs in a transaction, so it commits or rolls
 * back with it) and relayed to the bus with at-least-once retry. Pass `tx`
 * whenever the write is transactional; otherwise call it right AFTER the write
 * committed, never for a rolled-back write. It carries ids only; listeners re-read the
 * record through the owner's API with their own access.
 *
 * - `resourceType` is the owner's exported qualified type constant
 *   (`catalogResourceTypes.system`), never a literal.
 * - An empty `ids` list is a no-op, duplicate ids are collapsed, and a batch
 *   over 1000 ids is split across several deliveries.
 * - `changedFields` (top-level field names) applies to `"updated"` only.
 *
 * @example
 * ```ts
 * await emitResourceLifecycle({
 *   emitHook: context.emitHook,
 *   event: "created",
 *   resourceType: incidentResourceTypes.incident,
 *   ids: [incident.id],
 * });
 * ```
 */
export async function emitResourceLifecycle({
  emitHook,
  event,
  resourceType,
  ids,
  changedFields,
  tx,
}: {
  emitHook: EmitHookFn;
  event: ResourceLifecycleEvent;
  resourceType: string;
  ids: readonly string[];
  changedFields?: readonly string[];
  /**
   * The transaction doing the write: the event is recorded through it, so it
   * commits or rolls back WITH the write. Without it the event is recorded in
   * its own statement right after the write (never lost to a bus outage, but
   * a crash between the two statements loses it).
   */
  tx?: OutboxExecutor;
}): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  for (let start = 0; start < unique.length; start += MAX_IDS_PER_DELIVERY) {
    const batch = unique.slice(start, start + MAX_IDS_PER_DELIVERY);
    switch (event) {
      case "created": {
        await emitHook({
          hook: coreHooks.resourceCreated,
          payload: { resourceType, ids: batch },
          ...(tx ? { tx } : {}),
        });
        break;
      }
      case "updated": {
        await emitHook({
          hook: coreHooks.resourceUpdated,
          payload: {
            resourceType,
            ids: batch,
            ...(changedFields && changedFields.length > 0
              ? { changedFields: [...new Set(changedFields)] }
              : {}),
          },
          ...(tx ? { tx } : {}),
        });
        break;
      }
      case "deleted": {
        await emitHook({
          hook: coreHooks.resourceDeleted,
          payload: { resourceType, ids: batch },
          ...(tx ? { tx } : {}),
        });
        break;
      }
    }
  }
}
