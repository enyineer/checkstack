import type { Logger } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted`: a deleted catalog environment is
 * cleared from every stream that pointed at it. Any other resource type is
 * ignored. Idempotent: a repeated delivery matches no rows. Every stream that
 * changed is announced as an `updated` stream (`changedFields: ["environmentId"]`)
 * by `clearEnvironment` itself, inside the transaction that clears the id.
 */
export function createResourceDeletedListener({
  clearEnvironment,
  logger,
}: {
  /**
   * Clears the environment, records the `updated` lifecycle event in the same
   * transaction, and returns the ids of the streams it changed.
   */
  clearEnvironment: (args: { environmentId: string }) => Promise<string[]>;
  logger: Pick<Logger, "info">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ resourceType, ids }) => {
    if (resourceType !== catalogResourceTypes.environment) return;
    for (const environmentId of ids) {
      const clearedIds = await clearEnvironment({ environmentId });
      if (clearedIds.length === 0) continue;
      logger.info(
        `metricstream: cleared deleted environment ${environmentId} from ${clearedIds.length} stream(s)`,
      );
    }
  };
}

/**
 * Reaction to a deleted catalog system (an entity tombstone): drop its stream
 * links; every stream that lost one is announced as an `updated` stream
 * (`changedFields: ["systemLinks"]`) by `removeSystemLinks` itself, inside the
 * transaction that drops the links.
 */
export function createSystemDeletedHandler({
  removeSystemLinks,
  logger,
}: {
  /**
   * Drops the links of the system, records the `updated` lifecycle event in the
   * same transaction, and returns the ids of the streams changed.
   */
  removeSystemLinks: (args: { systemId: string }) => Promise<string[]>;
  logger: Pick<Logger, "debug">;
}): (args: { systemId: string }) => Promise<void> {
  return async ({ systemId }) => {
    const streamIds = await removeSystemLinks({ systemId });
    if (streamIds.length === 0) return;
    logger.debug(
      `metricstream: removed ${streamIds.length} stream link(s) of deleted system ${systemId}`,
    );
  };
}
