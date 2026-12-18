import type { Logger } from "@checkstack/backend-api";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted` (platform consumer: no catalog
 * import, so it removes the system-scoped memories of every id regardless of
 * type; ids are UUIDs and cannot collide across types). Idempotent.
 */
export function createResourceDeletedListener({
  deleteForSystem,
  logger,
}: {
  deleteForSystem: (args: { systemId: string }) => Promise<number>;
  logger: Pick<Logger, "debug">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ ids }) => {
    for (const systemId of ids) {
      const removed = await deleteForSystem({ systemId });
      logger.debug(
        `[ai] removed ${removed} memor${removed === 1 ? "y" : "ies"} of deleted resource ${systemId}`,
      );
    }
  };
}
