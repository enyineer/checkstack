import type { JobSpec } from "@checkstack/backend-api";

/**
 * Hourly baseline analysis of recent health-check runs.
 *
 * Persisted strings are pinned: they predate the naming convention. The queue
 * default of 3 attempts is kept. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const baselineAnalyzerJob = {
  id: "baseline-analyzer",
  label: "Learn what is usual for each value",
  cron: "0 * * * *",
  retries: 3,
  names: {
    queue: "anomaly-baseline-analyzer",
    group: "anomaly-workers",
    jobId: "hourly-baseline-analysis",
  },
} satisfies JobSpec;
