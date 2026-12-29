/**
 * Pod-local bulkhead for slot-hogging health-check jobs: a "suspect" check that
 * keeps running into its timeout, or a heavy one (a browser).
 *
 * A correlated outage can turn hundreds of checks into slot-hoggers at once. The
 * lane caps how many of them run at a time on this pod, so healthy checks keep
 * draining. A job that finds the lane full does NOT hold its worker slot while it
 * waits (that would move the starvation into the shared worker pool): it leaves a
 * callback, returns, and is started again when its turn comes.
 *
 * Turns are first come, first served. Recurring jobs keep a fixed phase, so
 * without a queue the same checks would find the lane full on every tick and
 * never run at all.
 *
 * Two admission gates, combined:
 *   - single-flight: at most ONE in-flight run and ONE waiting run per slice
 *     key, so ticks that arrive meanwhile do not stack up.
 *   - capacity: at most `capacity` jobs running at once.
 *
 * This is pod-local infrastructure, exactly like the queue's own concurrency
 * semaphore: total concurrency across the cluster is `capacity x pods`. The
 * CLASSIFICATION that decides which jobs are suspect derives from durable run
 * history (globally consistent); only this admission bookkeeping is per-pod. A
 * waiting run lost in a restart is replaced by the slice's next tick.
 */

export type AdmissionDenial = "in_flight" | "lane_full";

export type AdmissionResult =
  | { admitted: true }
  | { admitted: false; reason: AdmissionDenial };

export class SuspectLane {
  private held = 0;
  private readonly inFlight = new Set<string>();
  /** Slices waiting for a slot, in order of arrival. */
  private readonly waiting = new Map<string, () => void>();

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error(`SuspectLane capacity must be a positive integer, got ${capacity}`);
    }
  }

  /**
   * Try to admit a job. On `admitted: true` the caller MUST call `release(key)`
   * exactly once (in a `finally`) when the run completes.
   *
   * On `lane_full` the slice waits when `onTurn` is given (it keeps its place
   * when it already does). `onTurn` is called once, with the slot already taken
   * for `key`: from then on the same `release(key)` duty applies. It must not
   * throw.
   */
  tryAdmit(key: string, onTurn?: () => void): AdmissionResult {
    if (this.inFlight.has(key)) return { admitted: false, reason: "in_flight" };
    if (this.held >= this.capacity) {
      if (onTurn && !this.waiting.has(key)) this.waiting.set(key, onTurn);
      return { admitted: false, reason: "lane_full" };
    }
    this.held++;
    this.inFlight.add(key);
    return { admitted: true };
  }

  /** Release a previously-admitted key. Idempotent for an unknown key. */
  release(key: string): void {
    if (!this.inFlight.delete(key)) return;
    const [next] = this.waiting;
    if (!next) {
      this.held--;
      return;
    }
    // Hand the slot straight to the first one waiting (the count stays), so a
    // newcomer can never slip in between.
    const [nextKey, onTurn] = next;
    this.waiting.delete(nextKey);
    this.inFlight.add(nextKey);
    onTurn();
  }

  /** Number of jobs currently holding a slot (for metrics/tests). */
  get active(): number {
    return this.held;
  }
}
