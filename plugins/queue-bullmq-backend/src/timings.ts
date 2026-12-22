export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Every interval of this backend. Tests shorten them; operators cannot. */
export interface BullMQTimings {
  /** How often a pod renews the leases of its consumer groups. */
  heartbeatMs: number;
  /** An `"instance"` group of a dead pod disappears after this. */
  instanceLeaseMs: number;
  /**
   * A `"shared"` group nobody consumed for this long is forgotten. Long enough
   * for a platform that is switched off over a holiday.
   */
  sharedLeaseMs: number;
  /**
   * How long a pod runs before it deletes anything because nobody seems to use
   * it: after a long downtime everything looks unused until its plugin started.
   */
  settledAfterMs: number;
  /**
   * How long the router of a queue without any group waits for more groups to
   * register before it hands out the jobs that were held.
   */
  backlogSettleMs: number;
  /** BullMQ's lock on a running job; renewed while the handler runs. */
  lockDurationMs: number;
  /** How often a job whose pod died is looked for. */
  stalledIntervalMs: number;
  /** First run and interval of the housekeeping (see `housekeeping.ts`). */
  housekeepingDelayMs: number;
  housekeepingIntervalMs: number;
  /** A queue no pod opened for this long is deleted. */
  unusedQueueMs: number;
}

export const DEFAULT_TIMINGS: BullMQTimings = {
  heartbeatMs: 30 * SECOND,
  instanceLeaseMs: 5 * MINUTE,
  sharedLeaseMs: 7 * DAY,
  settledAfterMs: 10 * MINUTE,
  backlogSettleMs: 5 * SECOND,
  lockDurationMs: 30 * SECOND,
  stalledIntervalMs: 30 * SECOND,
  housekeepingDelayMs: MINUTE,
  housekeepingIntervalMs: HOUR,
  unusedQueueMs: 30 * DAY,
};
