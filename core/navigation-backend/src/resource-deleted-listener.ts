import type { NavigationStore } from "./store";

/** The `core.resource.deleted` payload fields this listener reads. */
export interface ResourceDeletedPayload {
  resourceType: string;
  ids: string[];
}

/**
 * Reaction to `coreHooks.resourceDeleted` (platform consumer: no catalog
 * import, so it clears a default environment by id whatever the type; ids are
 * UUIDs and cannot collide across types). A user whose default is gone is back
 * on the organization's default. Idempotent.
 */
export function createResourceDeletedListener({
  store,
}: {
  store: Pick<NavigationStore, "forgetEnvironments">;
}): (payload: ResourceDeletedPayload) => Promise<void> {
  return ({ ids }) => store.forgetEnvironments({ ids });
}
