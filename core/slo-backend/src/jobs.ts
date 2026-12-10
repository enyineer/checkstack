import type { JobSpec } from "@checkstack/backend-api";

/**
 * Weekly SLO digest: every Monday 09:00 UTC, summarizes the previous week and
 * emits a hook integration channels (Slack, Teams, ...) deliver.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const weeklyDigestJob = {
  id: "weekly-digest",
  cron: "0 9 * * 1",
  names: {
    queue: "slo-weekly-digest",
    group: "slo-digest-worker",
    jobId: "slo-weekly-digest-run",
  },
} satisfies JobSpec;

/**
 * Daily SLO snapshot and streak calculation: once a day at UTC midnight,
 * persists daily snapshots and updates streak counters of every objective.
 *
 * Persisted strings are pinned, like {@link weeklyDigestJob}.
 */
export const dailySnapshotJob = {
  id: "daily-snapshot",
  cron: "0 0 * * *",
  names: {
    queue: "slo-daily-snapshots",
    group: "slo-snapshot-worker",
    jobId: "slo-daily-snapshot-run",
  },
} satisfies JobSpec;
