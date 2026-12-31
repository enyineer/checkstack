import type { JobSpec } from "@checkstack/backend-api";

/**
 * Housekeeping of expired snoozes, stale acknowledgements and old probe
 * windows. Persisted strings: queue and recurring-job key `triage-state-sweep`,
 * consumer group `triage-state-sweep-worker`. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const stateSweepJob = {
  id: "state-sweep",
  label: "Clear reminders that have ended",
  cron: "*/15 * * * *",
} satisfies JobSpec;
