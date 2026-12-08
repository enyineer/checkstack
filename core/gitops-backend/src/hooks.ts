import { createHook } from "@checkstack/backend-api";

/**
 * GitOps hooks other plugins may subscribe to.
 *
 * `syncEventRecorded` fires after a sync-history event (created, updated,
 * failed, deleted, ...) was stored for a managed entity. The system hub uses it
 * to refresh a system's "Synced from Git" history. Cluster-wide: subscribe in
 * work-queue mode to act once per event.
 */
export const gitopsHooks = {
  syncEventRecorded: createHook<{
    /** The entity kind, e.g. `"System"`. */
    kind: string;
    /** The platform id of the managed entity. */
    entityId: string;
  }>("gitops.sync.eventRecorded"),
} as const;
