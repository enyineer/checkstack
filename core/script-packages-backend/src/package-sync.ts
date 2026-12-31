/**
 * Whether this process is still putting the script packages on its disk.
 *
 * A new container has none, and the queue hands out work that waited (an event
 * for an automation, a check that is due) as soon as a consumer is there. A
 * script that runs before the packages are in place fails for no reason of its
 * own, so it waits for the work in progress first.
 *
 * Pod-local on purpose: it is about this process' own disk. The set every
 * instance converges to is `install_state` in the database.
 */
export class PackageSync {
  private readonly running = new Set<Promise<unknown>>();

  /** Count `work` as in progress until it settles, whatever the outcome. */
  track<T>({ work }: { work: Promise<T> }): Promise<T> {
    this.running.add(work);
    const done = () => void this.running.delete(work);
    work.then(done, done);
    return work;
  }

  /** For work that starts later: in progress until the returned function is called. */
  begin(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    void this.track({ work: promise });
    return resolve;
  }

  /** Resolves when nothing is in progress, or after `timeoutMs`. Never rejects. */
  async settled({ timeoutMs = 120_000 }: { timeoutMs?: number } = {}): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.running.size > 0) {
      const left = deadline - Date.now();
      if (left <= 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.allSettled(this.running),
        new Promise((resolve) => {
          timer = setTimeout(resolve, left);
        }),
      ]);
      clearTimeout(timer);
      // Let the bookkeeping of the settled work run.
      await Promise.resolve();
    }
  }
}

export const packageSync = new PackageSync();
