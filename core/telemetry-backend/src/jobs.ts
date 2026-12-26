import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

/**
 * Converges every source's pull schedule with the database once a minute (the
 * backstop for a missed CRUD hook or a pod restart). A failed run is retried by
 * the queue's default of 3 attempts.
 *
 * Persisted strings are pinned: the group predates the naming convention.
 * Queue and recurring-job key `telemetry-reconcile` come from the defaults.
 * Pinned by `scripts/persisted-ids.test.ts`.
 */
export const pullReconcileJob = {
  id: "reconcile",
  label: "Update telemetry source schedules",
  intervalSeconds: 60,
  retries: 3,
  names: { group: "telemetry-reconcile" },
} satisfies JobSpec;

/**
 * Runs one pull of a source when its recurring `telemetry-pull:<sourceId>` job
 * fires. Those schedules are dynamic (one per pull source) and are managed by
 * the pull reconciler on `queueManager`; this worker is their single consumer.
 *
 * Persisted strings are pinned: queue `telemetry-pull`, group `telemetry-pull`.
 */
export const pullWorker = {
  id: "pull",
  label: "Collect data from a telemetry source",
  // A pull reads the present; a pile of old ones would only repeat it.
  staleAfterSeconds: 24 * 60 * 60,
  names: { queue: "telemetry-pull", group: "telemetry-pull" },
} satisfies WorkerSpec;
