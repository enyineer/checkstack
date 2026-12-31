import type { JobSpec } from "@checkstack/backend-api";

/**
 * Weekly SLO digest: every Monday 09:00 UTC, summarizes the previous week and
 * emits the `slo.weekly-digest.generated` hook (automations) and sends it to the "SLO
 * digest" followers.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const weeklyDigestJob = {
  id: "weekly-digest",
  label: "Send the weekly SLO summary",
  cron: "0 9 * * 1",
  // A digest that is days late is not sent; the next one covers its own week.
  staleAfterSeconds: 24 * 60 * 60,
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
  label: "Save the SLO values of the day",
  cron: "0 0 * * *",
  names: {
    queue: "slo-daily-snapshots",
    group: "slo-snapshot-worker",
    jobId: "slo-daily-snapshot-run",
  },
} satisfies JobSpec;

/** How often the downtime and the budgets are brought up to date, in seconds. */
export const OPEN_DOWNTIME_BUDGET_INTERVAL_SECONDS = 5 * 60;

/**
 * Every 5 minutes: records a downtime (or its end) whose event never arrived,
 * and re-evaluates the error budget of every objective with an open downtime
 * or a used-up budget. "Error budget drops below X%" therefore fires within
 * that interval of the crossing instead of when the outage ends, and a missed
 * SLO that is met again closes its problem. Runs once per tick cluster-wide.
 *
 * The id predates the wider scope and stays, because it is persisted.
 */
export const openDowntimeBudgetJob = {
  id: "open-downtime-budget",
  label: "Bring the SLOs up to date",
  intervalSeconds: OPEN_DOWNTIME_BUDGET_INTERVAL_SECONDS,
} satisfies JobSpec;
