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
