/**
 * Bound a call that has no timeout of its own. Playwright's `page.evaluate`,
 * `page.title` and friends wait for the page's execution context, and a page
 * stuck in a navigation (a request the network dropped) never provides one:
 * without a bound the whole run would hang on its way to reporting the failure.
 * The underlying call is abandoned, not cancelled; the process ends with the run.
 */
export async function withTimeout<T>({
  run,
  ms,
  fallback,
}: {
  run: () => Promise<T>;
  ms: number;
  fallback: T;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run().catch(() => fallback),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
