import type { ShutdownClock } from "./run-with-timeout";

/** Resolves after `ms` using the injected clock. */
export function sleep({
  ms,
  clock,
}: {
  ms: number;
  clock: ShutdownClock;
}): Promise<void> {
  return new Promise((resolve) => {
    clock.setTimer(resolve, ms);
  });
}

/**
 * Waits until `getPending()` reports zero in-flight requests, polling every
 * `intervalMs`, for at most `timeoutMs`. Resolves with the count still pending
 * (0 when fully drained) so the caller can log what was abandoned.
 */
export async function waitForDrain({
  getPending,
  timeoutMs,
  intervalMs = 100,
  clock,
}: {
  getPending: () => number;
  timeoutMs: number;
  intervalMs?: number;
  clock: ShutdownClock;
}): Promise<number> {
  const deadline = clock.now() + timeoutMs;
  let pending = getPending();
  while (pending > 0 && clock.now() < deadline) {
    await sleep({ ms: intervalMs, clock });
    pending = getPending();
  }
  return pending;
}
