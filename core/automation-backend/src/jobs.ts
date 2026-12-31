import {
  OUTWARD_STALE_AFTER_SECONDS,
  type JobSpec,
  type WorkerSpec,
} from "@checkstack/backend-api";

/**
 * The durable queues of the dispatch engine. The engine enqueues onto them (the
 * `*_QUEUE_NAME` constants in `dispatch/`); these workers consume them, once
 * per job across the cluster, with the queue's default of 3 attempts.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`, and checked against the engine's queue
 * constants by `jobs.test.ts`.
 */

/** Resumes a run suspended by a `delay` action when its scheduled job pops. */
export const delayResumeWorker = {
  id: "delay-resume",
  label: "Continue an automation after a wait",
  // A run that is too late to continue is ended, not left waiting.
  staleAfterSeconds: "never",
  retries: 3,
  names: { queue: "automation-delay", group: "automation-delay-resume" },
} satisfies WorkerSpec;

/**
 * Runs a step again that failed for now, when its scheduled job pops. A queue of
 * its own: an instance of an older release would continue after the step.
 */
export const stepRetryWorker = {
  id: "step-retry",
  label: "Try an automation step again",
  // A run that is too late to continue is ended, not left waiting.
  staleAfterSeconds: "never",
  retries: 3,
} satisfies WorkerSpec;

/** Fires a `for:` dwell when its scheduled job pops, after re-confirming state. */
export const dwellFireWorker = {
  id: "dwell-fire",
  label: "Start an automation after a set time",
  // Fires late only when what it waited on is true now.
  staleAfterSeconds: "never",
  retries: 3,
  names: { queue: "automation-dwell", group: "automation-dwell-fire" },
} satisfies WorkerSpec;

/** Applies the timeout policy of a reactive `wait_until` at its deadline. */
export const waitTimeoutWorker = {
  id: "wait-timeout",
  label: "End an automation step that waited too long",
  // A run that is too late to continue is ended, not left waiting.
  staleAfterSeconds: "never",
  retries: 3,
  names: {
    queue: "automation-wait-timeout",
    group: "automation-wait-timeout",
  },
} satisfies WorkerSpec;

/** Starts the runs that waited for the run before them (`queued` mode). */
export const queuedRunStartWorker = {
  id: "queue-drain",
  label: "Start a waiting automation run",
  // What waits is in the database; a late job starts what still waits.
  staleAfterSeconds: "never",
  retries: 3,
} satisfies WorkerSpec;

/** Runs each Stage-2 dispatch job enqueued by Stage-1 routing. */
export const dispatchRunWorker = {
  id: "dispatch-run",
  label: "Start an automation",
  // Decides by when the change happened.
  staleAfterSeconds: "never",
  retries: 3,
  names: { queue: "automation-dispatch", group: "automation-dispatch-run" },
} satisfies WorkerSpec;

/**
 * Fires the built-in `time.cron` / `time.interval` / `time.template` triggers.
 * The per-automation recurring schedules are dynamic (see
 * `createTimeTriggerScheduler`) and live on this queue; this worker is the one
 * consumer. The
 * default naming already yields the historic queue `automation-builtin-triggers`
 * and group `automation-builtin-triggers-worker`. No retries: a missed fire is
 * preferable to a duplicate one.
 */
export const builtinTriggerWorker = {
  id: "builtin-triggers",
  label: "Start an automation on its schedule",
  // A tick from when no instance ran starts nothing.
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
  retries: 0,
} satisfies WorkerSpec;

/**
 * Brings the schedules of the time triggers in line with the enabled
 * automations. A change of an automation does it at once; this is the backstop,
 * also for an instance of an older release that canceled them while it shut
 * down.
 */
export const timeTriggerSchedulesJob = {
  id: "time-trigger-schedules",
  label: "Update automation schedules",
  intervalSeconds: 60,
} satisfies JobSpec;

/**
 * Run retention: once a day ONE pod deletes finished runs older than the
 * configured window (see `retention.ts`). Default naming: queue and
 * recurring-job key `automation-run-retention`, consumer group
 * `automation-run-retention-worker`. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const runRetentionJob = {
  id: "run-retention",
  label: "Delete old automation runs",
  cron: "23 4 * * *",
} satisfies JobSpec;
