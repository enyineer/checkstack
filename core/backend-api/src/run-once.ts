/**
 * Makes an async stop/flush function idempotent. The first call runs `fn`; every
 * later call (also while the first is still running) returns that SAME promise,
 * so a second caller waits for the work instead of starting it again.
 *
 * Use it to share ONE stop function between `env.registerShutdownHook` and
 * `env.registerCleanup`: the platform may fire both (process shutdown, then
 * plugin removal), and the work must run exactly once. A rejected first run is
 * not retried: the error is reported once to whoever called first.
 */
export function runOnce<Args extends unknown[]>(
  fn: (...args: Args) => Promise<void>,
): (...args: Args) => Promise<void> {
  let started: Promise<void> | undefined;
  return (...args) => {
    started ??= fn(...args);
    return started;
  };
}
