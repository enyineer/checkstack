/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted` (platform consumer: no catalog
 * import, so it removes what it stores for every id regardless of type; ids
 * are UUIDs and cannot collide across types). Idempotent.
 */
export function createResourceDeletedListener({
  removeSystemReferences,
}: {
  removeSystemReferences: (args: { systemId: string }) => Promise<unknown>;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return async ({ ids }) => {
    for (const systemId of ids) {
      await removeSystemReferences({ systemId });
    }
  };
}
