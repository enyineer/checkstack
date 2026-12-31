/**
 * Run a source type's code for at most `timeoutMs`. The abort signal asks it to
 * stop; when it does not listen, the promise rejects all the same, so a source
 * type that hangs can never keep a worker busy or a failure from being recorded.
 */
export async function runBounded<T>({
  run,
  timeoutMs,
  timeoutMessage,
}: {
  run: (abortSignal: AbortSignal) => Promise<T>;
  timeoutMs: number;
  timeoutMessage: string;
}): Promise<T> {
  const controller = new AbortController();
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    timeout.reject(new Error(timeoutMessage));
    controller.abort();
  }, timeoutMs);
  try {
    return await Promise.race([run(controller.signal), timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}
