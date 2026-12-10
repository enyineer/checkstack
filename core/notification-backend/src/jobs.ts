import type { JobSpec } from "@checkstack/backend-api";

/**
 * Digest flush: every minute ONE pod claims the due held notifications and
 * delivers one digest per (user, channel). Persisted strings: queue and
 * recurring-job key `notification-digest-flush`, consumer group
 * `notification-digest-flush-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const digestFlushJob = {
  id: "digest-flush",
  cron: "* * * * *",
  names: {
    queue: "notification-digest-flush",
    group: "notification-digest-flush-worker",
    jobId: "notification-digest-flush",
  },
} satisfies JobSpec;

/**
 * Retention purge: once a day ONE pod deletes notifications older than the
 * configured retention window (when enabled). Persisted strings: queue and
 * recurring-job key `notification-retention-purge`, consumer group
 * `notification-retention-purge-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const retentionPurgeJob = {
  id: "retention-purge",
  cron: "41 3 * * *",
  names: {
    queue: "notification-retention-purge",
    group: "notification-retention-purge-worker",
    jobId: "notification-retention-purge",
  },
} satisfies JobSpec;
