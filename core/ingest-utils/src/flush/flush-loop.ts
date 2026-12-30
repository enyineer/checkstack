/**
 * The single-inflight flush loop skeleton shared by ingest pipelines: a periodic
 * timer plus a size-triggered `flushNow`, guaranteeing at most ONE flush cycle
 * runs at a time. The caller supplies `runCycle` (its own drain -> prepare ->
 * write orchestration) and drives the size trigger by calling `flushNow` when
 * its buffer crosses a threshold.
 *
 * This deliberately owns ONLY the timer + single-inflight mechanism; retry,
 * per-key writing, and drop accounting stay in the caller's `runCycle` since
 * they are source-specific. Pure module: no IO of its own.
 */

export interface FlushLoop {
  /**
   * Run one flush cycle now, unless one is already in flight (then the in-flight
   * promise is returned). Also invoked by the periodic timer and the caller's
   * size trigger. Never rejects: a cycle that throws goes to `onError`.
   */
  flushNow(): Promise<void>;
  /**
   * Flush everything, for shutdown: wait for a cycle in flight, then run cycles
   * until nothing is pending. `flushNow` alone returns the cycle in flight,
   * which misses whatever arrived after it took its items.
   */
  drain(): Promise<void>;
  /** Start the periodic flush timer (idempotent). */
  start(): void;
  /** Stop the timer (test cleanup / shutdown). */
  stop(): void;
}

/** Bounds `drain` while senders keep adding items. */
export const MAX_DRAIN_CYCLES = 50;

export function createFlushLoop({
  runCycle,
  hasPending,
  intervalMs,
  onError = (error) => console.error("A flush cycle failed.", error),
}: {
  /** The caller's flush orchestration for one cycle (drain + write). */
  runCycle: () => Promise<void>;
  /** Whether items wait to be flushed. */
  hasPending: () => boolean;
  /** Timer period between automatic flush cycles. */
  intervalMs: number;
  /**
   * Told when a cycle throws. Nobody awaits a cycle of the timer, so its error
   * would otherwise end the process.
   */
  onError?: (error: unknown) => void;
}): FlushLoop {
  let inflight: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  function flushNow(): Promise<void> {
    if (inflight) return inflight;
    inflight = runCycle()
      .catch(onError)
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  async function drain(): Promise<void> {
    await inflight;
    for (let cycle = 0; cycle < MAX_DRAIN_CYCLES && hasPending(); cycle++) {
      await flushNow();
    }
  }

  function start(): void {
    if (timer) return;
    timer = setInterval(() => {
      void flushNow();
    }, intervalMs);
    // Do not keep the process alive solely for the flush timer.
    timer.unref?.();
  }

  function stop(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { flushNow, drain, start, stop };
}
