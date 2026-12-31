import { extractErrorMessage } from "@checkstack/common";

export interface WaitForOptions<T> {
  /** Returns a truthy value (returned to the caller) once the condition holds. A throw counts as "not yet". */
  check: () => T | Promise<T>;
  timeoutMs?: number;
  intervalMs?: number;
  /** Shown in the timeout error. */
  description?: string;
}

/**
 * Poll `check` until it returns a truthy value, then return that value. Throws
 * (with the last error) when `timeoutMs` (default 15s) passes first.
 */
export async function waitFor<T>({
  check,
  timeoutMs = 15_000,
  intervalMs = 100,
  description = "condition",
}: WaitForOptions<T>): Promise<NonNullable<Awaited<T>>> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      const value = await check();
      if (value) return value as NonNullable<Awaited<T>>;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const reason =
        lastError === undefined ? "" : `: last error: ${extractErrorMessage(lastError)}`;
      throw new Error(`waitFor(${description}) timed out after ${timeoutMs}ms${reason}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
