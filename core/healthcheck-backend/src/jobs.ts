import type { JobSpec } from "@checkstack/backend-api";

/**
 * Daily retention: aggregates old raw runs into hourly buckets, rolls hourly
 * into daily and deletes expired daily aggregates.
 *
 * Persisted strings are pinned: they predate the naming convention. The queue
 * default of 3 attempts is kept. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const retentionJob = {
  id: "retention",
  intervalSeconds: 24 * 60 * 60,
  retries: 3,
  names: {
    queue: "health-check-retention",
    group: "retention-worker",
    jobId: "health-check-retention-daily",
  },
} satisfies JobSpec;
