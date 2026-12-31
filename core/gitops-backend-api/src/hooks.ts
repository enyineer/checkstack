import { pluginMetadata } from "@checkstack/gitops-common";
import { defineHook } from "@checkstack/common";
import { z } from "zod";

/**
 * GitOps hooks other plugins may subscribe to.
 *
 * `syncEventRecorded` fires after a sync-history event (created, updated,
 * failed, deleted, ...) was stored for a managed entity. The system hub uses it
 * to refresh a system's "Synced from Git" history. Cluster-wide: subscribe in
 * work-queue mode to act once per event. Best-effort: the history row is
 * already stored, so a delivery failure only delays a refresh.
 */
export const gitopsHooks = {
  syncEventRecorded: defineHook({
    plugin: pluginMetadata,
    id: "sync.event-recorded",
    legacyIds: ["gitops.sync.eventRecorded"],
    version: 1,
    description: "A GitOps sync event was recorded.",
    payload: z.object({
      /**
       * Namespace of the kind. Absent on an event queued before the upgrade,
       * which is always one of Checkstack's own kinds.
       */
      namespace: z.string().optional(),
      /** The entity kind, e.g. `"System"`. */
      kind: z.string(),
      /** The platform id of the managed entity. */
      entityId: z.string(),
    }),
    bestEffort: true,
  }),
  /**
   * A provider's sync finished without error. A provider's own post-sync work
   * (for example the Backstage team sync reading the catalog again) subscribes
   * in work-queue mode so it runs once per provider, not once per pod.
   */
  providerSyncCompleted: defineHook({
    plugin: pluginMetadata,
    id: "sync.provider-completed",
    legacyIds: ["gitops.sync.providerCompleted"],
    version: 1,
    description: "A GitOps provider finished a sync run.",
    payload: z.object({
      /** The provider whose sync completed. */
      providerId: z.string(),
    }),
    bestEffort: true,
  }),
} as const;
