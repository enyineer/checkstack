import type { JobSpec } from "@checkstack/backend-api";

/**
 * The `tracestream-maintenance` recurring jobs. They share ONE queue and consumer group
 * (the queue and group names below are persisted in the queue backend), each
 * with a stable recurring-job key so every pod converges to one schedule per
 * job. Persisted strings are pinned: they predate the naming convention.
 * Pinned by `scripts/persisted-ids.test.ts`.
 */
const MAINTENANCE_NAMES = {
  queue: "tracestream-maintenance",
  group: "tracestream-maintenance-worker",
} as const;

/** A failing pass is retried by the queue (its default of 3 attempts). */
const MAINTENANCE_RETRIES = 3;

/** Tail-sampling decision pass (minutely). */
export const decisionMaintenanceJob = {
  id: "decision",
  label: "Choose which traces to keep",
  intervalSeconds: 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "tracestream-decision-minutely" },
} satisfies JobSpec;

/** Silence detection (minutely). */
export const silenceMaintenanceJob = {
  id: "silence",
  label: "Find trace streams that stopped",
  intervalSeconds: 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "tracestream-silence-minutely" },
} satisfies JobSpec;

/** Operation-bucket rollup (hourly). */
export const rollupMaintenanceJob = {
  id: "rollup",
  label: "Summarize traces",
  intervalSeconds: 60 * 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "tracestream-rollup-hourly" },
} satisfies JobSpec;

/** Hot span sweep (hourly). */
export const hotsweepMaintenanceJob = {
  id: "hotsweep",
  label: "Delete recent traces that are no longer needed",
  intervalSeconds: 60 * 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "tracestream-hotsweep-hourly" },
} satisfies JobSpec;

/** Full retention cleanup (daily). */
export const cleanupMaintenanceJob = {
  id: "cleanup",
  label: "Delete old traces",
  intervalSeconds: 24 * 60 * 60,
  retries: MAINTENANCE_RETRIES,
  names: { ...MAINTENANCE_NAMES, jobId: "tracestream-cleanup-daily" },
} satisfies JobSpec;

/** Every maintenance job spec of the plugin, for the persisted-ids test. */
export const tracestreamMaintenanceJobs = [decisionMaintenanceJob, silenceMaintenanceJob, rollupMaintenanceJob, hotsweepMaintenanceJob, cleanupMaintenanceJob] as const;
