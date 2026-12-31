import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

/**
 * Daily retention: aggregates old raw runs into hourly buckets, rolls hourly
 * into daily and deletes expired daily aggregates.
 *
 * Persisted strings are pinned: they predate the naming convention. The queue
 * default of 3 attempts is kept. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const retentionJob = {
  id: "retention",
  label: "Delete old health check runs",
  intervalSeconds: 24 * 60 * 60,
  retries: 3,
  names: {
    queue: "health-check-retention",
    group: "retention-worker",
    jobId: "health-check-retention-daily",
  },
} satisfies JobSpec;

/**
 * Brings the recurring health check jobs and the open problems in line with the
 * checks, their assignments and the systems' environments. Changes are applied
 * right away; this catches what was missed. No retries: the next run is the
 * retry.
 */
export const reconcileJob = {
  id: "schedule-reconcile",
  label: "Update the health check schedule",
  intervalSeconds: 60,
  retries: 0,
} satisfies JobSpec;

/**
 * Runs one health check per queued job. The per-assignment recurring schedules
 * are dynamic (one per configuration and system) and stay on `queueManager`;
 * this worker is the single consumer of their queue. No retries: the next
 * scheduled tick is the retry.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const healthCheckExecutorWorker = {
  id: "executor",
  label: "Run a health check",
  // A check looks at the present, so a late one is fine; a pile of old ones is not.
  staleAfterSeconds: 24 * 60 * 60,
  retries: 0,
  names: { queue: "health-checks", group: "health-check-executor" },
} satisfies WorkerSpec;

/**
 * Recomputes the bare-system rollup entity after a per-environment health
 * change. Jobs are enqueued by the rollup debounce subscription with a
 * per-window job id. The queue's default of 3 attempts applies.
 */
export const healthRollupWorker = {
  id: "rollup",
  label: "Update the health of a system",
  staleAfterSeconds: "never",
  names: { queue: "health-rollup", group: "health-rollup" },
} satisfies WorkerSpec;
