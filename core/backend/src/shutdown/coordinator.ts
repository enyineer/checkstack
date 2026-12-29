import { runWithTimeout, type ShutdownClock } from "./run-with-timeout";

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 25_000;
export const DEFAULT_STEP_TIMEOUT_MS = 10_000;

/** One stage of the process shutdown. Steps run sequentially, in order. */
export interface ShutdownStep {
  name: string;
  run: (context: { signal: AbortSignal; deadline: number }) => Promise<void>;
  /** Per-step budget; defaults to `DEFAULT_STEP_TIMEOUT_MS`. */
  timeoutMs?: number;
}

export interface ShutdownCoordinatorLogger {
  info: (message: string) => void;
  warn: (message: string, error?: unknown) => void;
  error: (message: string, error?: unknown) => void;
}

/**
 * Reads the global shutdown budget from the environment. Invalid or
 * non-positive values fall back to the default (25s, below the Kubernetes
 * default `terminationGracePeriodSeconds` of 30s).
 */
export function parseShutdownTimeoutMs({
  raw,
}: {
  raw: string | undefined;
}): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : DEFAULT_SHUTDOWN_TIMEOUT_MS;
}

export interface ShutdownCoordinator {
  /**
   * Call on every termination signal. The first call starts the shutdown;
   * a second call forces an immediate exit(1).
   */
  handleSignal: (signalName: string) => void;
  /**
   * Call when the process must not go on. Runs the same steps, but exits with 1
   * so a supervisor starts it again; a shutdown under way continues.
   */
  handleFatalError: () => void;
  isShuttingDown: () => boolean;
  /** Resolves with the exit code once the shutdown finished (testing aid). */
  finished: Promise<number>;
}

/**
 * Pure orchestration of the graceful shutdown: sequential steps, each with its
 * own timeout and error isolation, a single run, a force-exit on the second
 * signal and a global hard timeout. All side effects (exit, timers, clock,
 * logging) are injected.
 */
export function createShutdownCoordinator({
  steps,
  globalTimeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
  defaultStepTimeoutMs = DEFAULT_STEP_TIMEOUT_MS,
  exit,
  logger,
  clock,
}: {
  steps: readonly ShutdownStep[];
  globalTimeoutMs?: number;
  defaultStepTimeoutMs?: number;
  exit: (code: number) => void;
  logger: ShutdownCoordinatorLogger;
  clock: ShutdownClock;
}): ShutdownCoordinator {
  let started = false;
  let exited = false;
  let exitCode = 0;
  const deferred = Promise.withResolvers<number>();
  const resolveFinished = deferred.resolve;
  const finished = deferred.promise;

  const finish = (code: number) => {
    if (exited) return;
    exited = true;
    resolveFinished(code);
    exit(code);
  };

  const run = async () => {
    const globalDeadline = clock.now() + globalTimeoutMs;
    const globalTimer = clock.setTimer(() => {
      logger.error(
        `Graceful shutdown exceeded ${globalTimeoutMs}ms; forcing exit`,
      );
      finish(1);
    }, globalTimeoutMs);

    for (const step of steps) {
      if (exited) return;
      const remaining = globalDeadline - clock.now();
      if (remaining <= 0) {
        logger.error(`Shutdown budget exhausted before step "${step.name}"`);
        finish(1);
        return;
      }
      const outcome = await runWithTimeout({
        run: step.run,
        timeoutMs: Math.min(step.timeoutMs ?? defaultStepTimeoutMs, remaining),
        clock,
      });
      if (outcome.status === "timeout") {
        logger.error(`Shutdown step "${step.name}" timed out; continuing`);
      } else if (outcome.status === "error") {
        logger.error(`Shutdown step "${step.name}" failed; continuing`, outcome.error);
      } else {
        logger.info(`Shutdown step "${step.name}" done`);
      }
    }
    clock.clearTimer(globalTimer);
    finish(exitCode);
  };

  return {
    handleSignal: (signalName) => {
      if (started) {
        logger.warn(`Received ${signalName} again; forcing exit`);
        finish(1);
        return;
      }
      started = true;
      logger.info(`Received ${signalName}; shutting down gracefully`);
      void run();
    },
    handleFatalError: () => {
      exitCode = 1;
      if (started) return;
      started = true;
      logger.info("Shutting down after an unhandled error");
      void run();
    },
    isShuttingDown: () => started,
    finished,
  };
}
