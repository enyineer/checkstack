import { z } from "zod";
import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

/**
 * Digest flush: every minute ONE pod claims the due held notifications and
 * delivers one digest per (user, channel). Persisted strings: queue and
 * recurring-job key `notification-digest-flush`, consumer group
 * `notification-digest-flush-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const digestFlushJob = {
  id: "digest-flush",
  label: "Send notification summaries",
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
  label: "Delete old notifications",
  cron: "41 3 * * *",
  names: {
    queue: "notification-retention-purge",
    group: "notification-retention-purge-worker",
    jobId: "notification-retention-purge",
  },
} satisfies JobSpec;

/**
 * Directory sync of personal channels: once a day ONE pod re-reads each
 * channel's directory (suggestions, pauses, resumes, coverage). Persisted
 * strings: queue and recurring-job key `notification-identity-sync`, consumer
 * group `notification-identity-sync-worker`.
 */
export const identitySyncJob = {
  id: "identity-sync",
  label: "Update the people of all delivery channels",
  cron: "17 4 * * *",
} satisfies JobSpec;

/**
 * One directory sync of ONE personal channel, queued on demand (Sync now, a
 * discovery change, the post-upgrade check). Retried on failure, e.g. when
 * the directory is briefly unreachable.
 */
export const identitySyncWorker = { id: "identity-sync-run", label: "Update the people of one delivery channel", staleAfterSeconds: "never", retries: 5 } satisfies WorkerSpec;
export const IdentitySyncPayloadSchema = z.object({ strategyId: z.string() });

/** Dedupe a queued sync per channel and minute (N pods, one job). */
export function identitySyncJobId({ strategyId, at }: { strategyId: string; at: Date }): string {
  return `identity-sync:${strategyId}:${Math.floor(at.getTime() / 60_000)}`;
}
