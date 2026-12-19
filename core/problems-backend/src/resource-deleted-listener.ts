import type { Logger } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted` (platform consumer: no catalog
 * import, so it removes the problems of every id regardless of type; ids are
 * UUIDs and cannot collide across types). A failure is logged and rethrown so
 * the work queue retries. Idempotent: a repeated delivery removes nothing.
 */
export function createResourceDeletedListener({
  deleteForSystem,
  logger,
}: {
  deleteForSystem: (args: { systemId: string }) => Promise<number>;
  logger: Pick<Logger, "debug" | "warn">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ ids }) => {
    for (const systemId of ids) {
      try {
        const removed = await deleteForSystem({ systemId });
        logger.debug(
          `[problems] removed ${removed} problem(s) of deleted resource ${systemId}`,
        );
      } catch (error) {
        logger.warn(
          `[problems] removing problems of deleted resource ${systemId} failed: ${extractErrorMessage(error)}`,
        );
        throw error;
      }
    }
  };
}
