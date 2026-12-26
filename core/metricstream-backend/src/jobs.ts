import type { JobSpec } from "@checkstack/backend-api";

/**
 * The `metricstream-maintenance` recurring jobs. They share ONE queue and consumer group
 * (the queue and group names below are persisted in the queue backend), each
 * with a stable recurring-job key so every pod converges to one schedule per
 * job. Persisted strings are pinned: they predate the naming convention.
 * Pinned by `scripts/persisted-ids.test.ts`.
 */
const MAINTENANCE_NAMES = {
  queue: "metricstream-maintenance",
  group: "metricstream-maintenance-worker",
} as const;

/** A failing pass is retried by the queue (its default of 3 attempts). */
const MAINTENANCE_RETRIES = 3;

/** Silence detection (minutely). */
export const silenceMaintenanceJob = {
  id: "silence",
  label: "Find metric streams that stopped",
  intervalSeconds: 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "metricstream-silence-minutely" },
} satisfies JobSpec;

/** Minute to hourly rollup (hourly). */
export const rollupMaintenanceJob = {
  id: "rollup",
  label: "Summarize metrics",
  intervalSeconds: 60 * 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "metricstream-rollup-hourly" },
} satisfies JobSpec;

/** Retention cleanup (daily). */
export const cleanupMaintenanceJob = {
  id: "cleanup",
  label: "Delete old metrics",
  intervalSeconds: 24 * 60 * 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "metricstream-cleanup-daily" },
} satisfies JobSpec;

/** Every maintenance job spec of the plugin, for the persisted-ids test. */
export const metricstreamMaintenanceJobs = [silenceMaintenanceJob, rollupMaintenanceJob, cleanupMaintenanceJob] as const;
