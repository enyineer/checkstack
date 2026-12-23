import type { JobSpec } from "@checkstack/backend-api";

/**
 * Hourly retention sweep for findability counters. One pod runs each fire and
 * the DELETE is idempotent, so a failed run is simply retried by the next tick.
 *
 * Persisted strings (derived from the plugin id and this id): queue and
 * recurring-job key `navigation-findability-sweep`, consumer group
 * `navigation-findability-sweep-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const findabilitySweepJob = {
  id: "findability-sweep",
  label: "Delete old search and navigation statistics",
  cron: "17 * * * *",
} satisfies JobSpec;
