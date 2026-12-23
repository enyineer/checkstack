import type { JobSpec } from "@checkstack/backend-api";
import { REPORT_SEND_TIME_UTC } from "@checkstack/usage-reporting-common";

/**
 * One usage report per cluster per day. 03:07 UTC: after the previous UTC day
 * is complete, off the round hour. The ingest Worker's snapshot cron is pinned
 * to run after this time.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const dailyReportJob = {
  id: "daily-report",
  label: "Send the usage report",
  cron: `${REPORT_SEND_TIME_UTC.minute} ${REPORT_SEND_TIME_UTC.hour} * * *`,
  // A failed send is retried by the queue before the next day's run.
  retries: 2,
  names: {
    queue: "usage-reporting-daily",
    group: "usage-reporting-daily-worker",
    jobId: "usage-reporting-daily-report",
  },
} satisfies JobSpec;
