import { extractErrorMessage } from "@checkstack/common";

const DEFAULT_INTERVAL_MS = 5 * 60_000;
const DEFAULT_RETRY_MS = 15_000;

/**
 * Keep one host at the desired package set. A pass runs when asked to and at
 * regular intervals (cheap: nothing to do when the host is already there); a
 * failed pass is tried again sooner, so one lost connection does not leave the
 * host without its packages until the next restart.
 */
export function createConvergeLoop({
  converge,
  logger,
  intervalMs = DEFAULT_INTERVAL_MS,
  retryMs = DEFAULT_RETRY_MS,
}: {
  converge(): Promise<void>;
  logger?: { warn(message: string): void };
  intervalMs?: number;
  retryMs?: number;
}): {
  /** Run a pass now. Never rejects: a failure is logged and retried. */
  run(): Promise<void>;
  /** Start the regular passes. */
  start(): void;
  stop(): void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const schedule = (delayMs: number) => {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => void run(), delayMs);
    timer.unref?.();
  };

  const run = async (): Promise<void> => {
    try {
      await converge();
      schedule(intervalMs);
    } catch (error) {
      logger?.warn(
        `Installing the script packages on this server failed and is tried again: ${extractErrorMessage(error)}`,
      );
      schedule(retryMs);
    }
  };

  return {
    run,
    start: () => schedule(intervalMs),
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
