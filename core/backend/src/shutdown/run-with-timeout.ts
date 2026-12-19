/**
 * Timer primitives, injectable so the shutdown orchestration is testable
 * without real time.
 */
export interface ShutdownClock {
  now: () => number;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export const systemClock: ShutdownClock = {
  now: () => Date.now(),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class ShutdownTimeoutError extends Error {
  constructor({ name, timeoutMs }: { name: string; timeoutMs: number }) {
    super(`${name} did not finish within ${timeoutMs}ms`);
    this.name = "ShutdownTimeoutError";
  }
}

export type TimedRunOutcome =
  | { status: "ok" }
  | { status: "timeout" }
  | { status: "error"; error: unknown };

/**
 * Run `run` with its own time budget. Never throws: the outcome says whether
 * it finished, failed or timed out. On timeout the abort signal fires so a
 * cooperative callee can stop, and we stop waiting for it regardless.
 */
export async function runWithTimeout({
  run,
  timeoutMs,
  clock,
}: {
  run: (context: { signal: AbortSignal; deadline: number }) => Promise<void>;
  timeoutMs: number;
  clock: ShutdownClock;
}): Promise<TimedRunOutcome> {
  const controller = new AbortController();
  const deadline = clock.now() + timeoutMs;
  let handle: unknown;
  const timeout = new Promise<TimedRunOutcome>((resolve) => {
    handle = clock.setTimer(() => {
      controller.abort();
      resolve({ status: "timeout" });
    }, timeoutMs);
  });
  const work = (async (): Promise<TimedRunOutcome> => {
    try {
      await run({ signal: controller.signal, deadline });
      return { status: "ok" };
    } catch (error) {
      return { status: "error", error };
    }
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clock.clearTimer(handle);
  }
}
