import type { Logger } from "@checkstack/backend-api";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted` (platform consumer: no catalog
 * import, so it forgets every id regardless of type; ids are UUIDs and cannot
 * collide across types). Idempotent.
 */
export function createResourceDeletedListener({
  forgetSystem,
  logger,
}: {
  forgetSystem: (args: { systemId: string }) => Promise<void>;
  logger: Pick<Logger, "debug">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ ids }) => {
    for (const systemId of ids) {
      await forgetSystem({ systemId });
      logger.debug(
        `removed acknowledgement and snoozes of deleted resource ${systemId}`,
      );
    }
  };
}
