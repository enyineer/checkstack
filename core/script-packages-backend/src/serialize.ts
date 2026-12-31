/**
 * Wrap an async function so concurrent calls run one at a time, in order.
 * Reconciles on one host extract into the same cache dir and flip the same
 * `current` symlink, so the broadcast-hook reconcile and the startup
 * backstop must never overlap (overlapping tar extracts fail with
 * "Failed to restore metadata"). A failure of one call does not poison the
 * queue.
 */
export function serializeCalls<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
): (...args: TArgs) => Promise<TResult> {
  let tail: Promise<unknown> = Promise.resolve();
  return (...args) => {
    const run = tail.then(
      () => fn(...args),
      () => fn(...args),
    );
    tail = run.catch(() => {});
    return run;
  };
}
