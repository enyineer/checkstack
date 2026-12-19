import type { Logger } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted`: a deleted catalog system is removed
 * from every maintenance window that targeted it. Any other resource type is
 * ignored. Idempotent: a repeated delivery finds no junction rows.
 */
export function createResourceDeletedListener({
  onSystemDeleted,
  logger,
}: {
  onSystemDeleted: (args: { systemId: string }) => Promise<void>;
  logger: Pick<Logger, "debug">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ resourceType, ids }) => {
    if (resourceType !== catalogResourceTypes.system) return;
    for (const systemId of ids) {
      logger.debug(
        `Cleaning up maintenance targets for deleted system: ${systemId}`,
      );
      await onSystemDeleted({ systemId });
    }
  };
}
