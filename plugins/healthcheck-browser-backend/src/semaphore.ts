/**
 * Per-process counting semaphore for browser runs. A Chromium instance costs
 * hundreds of megabytes and a few CPU cores while it runs, so a pod runs only a
 * few at a time; the rest wait here (bounded) instead of starving the pod.
 *
 * The count is per process on purpose: it protects THIS pod's memory, like the
 * queue's own worker concurrency. Capacity across the cluster is `limit x pods`.
 */

export class BrowserCapacityError extends Error {
  constructor(
    readonly limit: number,
    readonly waitedMs: number,
  ) {
    super(
      `This node already runs ${limit} browser check${limit === 1 ? "" : "s"} and none finished within ${Math.round(waitedMs / 1000)} s. Raise CHECKSTACK_BROWSER_MAX_CONCURRENCY or spread the checks.`,
    );
    this.name = "BrowserCapacityError";
  }
}

export class Semaphore {
  private held = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error(`Semaphore limit must be a positive integer, got ${limit}`);
    }
  }

  get active(): number {
    return this.held;
  }

  get waiting(): number {
    return this.waiters.length;
  }

  /**
   * Take a slot, waiting up to `maxWaitMs`. Resolves with the time waited and a
   * `release` that MUST be called exactly once. Rejects with
   * {@link BrowserCapacityError} when no slot freed in time, or with the abort
   * reason when `signal` fires first.
   */
  async acquire({
    maxWaitMs,
    signal,
  }: {
    maxWaitMs: number;
    signal?: AbortSignal;
  }): Promise<{ waitedMs: number; release: () => void }> {
    const started = performance.now();
    const release = (() => {
      let released = false;
      return () => {
        if (released) return;
        released = true;
        // Hand the slot straight to the next waiter (the count stays), so a
        // newcomer can never slip in between the release and the wake-up.
        const next = this.waiters.shift();
        if (next) next();
        else this.held -= 1;
      };
    })();
    if (this.held < this.limit) {
      this.held += 1;
      return { waitedMs: 0, release };
    }
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        cleanup();
        resolve();
      };
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        const index = this.waiters.indexOf(wake);
        if (index !== -1) this.waiters.splice(index, 1);
      };
      const onAbort = () => {
        cleanup();
        reject(signal?.reason ?? new Error("Aborted"));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new BrowserCapacityError(this.limit, performance.now() - started));
      }, maxWaitMs);
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(wake);
    });
    return { waitedMs: Math.round(performance.now() - started), release };
  }
}
