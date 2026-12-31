import type { JobSpec } from "@checkstack/backend-api";

/**
 * Starts and completes maintenance windows at their scheduled time. A status
 * check does not retry; the next minute is the retry.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const statusTransitionJob = {
  id: "status-transition",
  label: "Start and end maintenance windows",
  cron: "* * * * *",
  names: {
    queue: "maintenance-status-transitions",
    group: "maintenance-status-worker",
    jobId: "maintenance-status-transition-check",
  },
} satisfies JobSpec;
