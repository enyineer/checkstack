import type { WorkerSpec } from "@checkstack/backend-api";

/**
 * Syncs one provider's repository. Providers schedule themselves with a
 * recurring job per provider (`gitops-sync-<providerId>`), enqueued on this
 * worker's queue.
 *
 * Persisted strings follow the naming convention: queue `gitops-sync`,
 * consumer group `gitops-sync-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const syncWorker = { id: "sync", label: "Sync from Git", staleAfterSeconds: "never" } satisfies WorkerSpec;

/** The queue every provider's recurring sync job is scheduled on. */
export const SYNC_QUEUE = "gitops-sync";
