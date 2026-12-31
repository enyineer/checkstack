import type { JobSpec } from "@checkstack/backend-api";

/**
 * The missed-call sweeper: ONE repeatable queue job with a fixed job id. The
 * framework keys the schedule, so N pods keep exactly one schedule and each
 * tick runs once cluster-wide; the claim statement additionally makes a tick
 * that overlaps another (or a pod that runs it late) harmless.
 *
 * Persisted strings (derived from the plugin id and `id`): the queue and the
 * recurring-job key are `healthcheck-push-sweep`. A rename needs a migration
 * that cancels the old schedule.
 */
export const sweepJob = {
  id: "sweep",
  label: "Check for calls that did not arrive",
  intervalSeconds: 15,
} satisfies JobSpec;
