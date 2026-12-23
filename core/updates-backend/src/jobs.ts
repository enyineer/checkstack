import type { JobSpec } from "@checkstack/backend-api";

/**
 * One update check per cluster per day. 04:17 UTC: off the round hour, after
 * the previous day's releases have settled. The persisted names are derived
 * from the plugin id and the job id by the framework convention.
 */
export const dailyCheckJob = {
  id: "daily-check",
  label: "Look for a new Checkstack version",
  cron: "17 4 * * *",
  // A failed check is retried before the next day's run.
  retries: 2,
} satisfies JobSpec;
