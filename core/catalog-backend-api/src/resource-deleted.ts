import {
  coreHooks,
  type AfterPluginsReadyContext,
} from "@checkstack/backend-api";
import type { ResourceType } from "@checkstack/common";

/**
 * Clean up what a plugin stores for a catalog resource once that is deleted:
 * ids are plain text everywhere, so nothing cascades. Once per cluster, and
 * again after a failure, so the handler must be safe to repeat.
 *
 * The event is recorded in the transaction that deletes the resource. The
 * tombstone of the reactive entity is sent after it and can be lost with the
 * process; it is for reactions to a change, not for this.
 */
export function onCatalogResourceDeleted({
  onHook,
  resourceType,
  workerGroup,
  handler,
}: {
  onHook: AfterPluginsReadyContext["onHook"];
  /** `catalogResourceTypes.system`, for example. */
  resourceType: ResourceType;
  /** Unique within the plugin. */
  workerGroup: string;
  handler: (args: { id: string }) => Promise<void>;
}): void {
  onHook({
    hook: coreHooks.resourceDeleted,
    listener: async (deleted) => {
      if (deleted.resourceType !== resourceType) return;
      for (const id of deleted.ids) await handler({ id });
    },
    options: { mode: "work-queue", workerGroup, staleAfterSeconds: "never" },
  });
}
