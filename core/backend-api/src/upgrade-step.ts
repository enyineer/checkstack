import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";

/** Waits between the attempts: a database that stalls or restarts is back by then. */
const RETRY_DELAYS_MS = [5000, 30_000, 120_000, 600_000, 1_800_000];

/**
 * Runs a one-time data upgrade that must not stop the platform from starting,
 * and repeats it in the background until it succeeds.
 *
 * Use it in `afterPluginsReady` for work a migration file cannot do (it needs a
 * registry, another plugin or the secret store). `run` must be idempotent and
 * safe to run on several instances at once, and must THROW when anything is
 * left to do. Resolves after the first attempt, whether or not it succeeded.
 */
export async function runUpgradeStep({
  name,
  run,
  logger,
  delaysMs = RETRY_DELAYS_MS,
}: {
  /** What the step does, for the log: "Moving inline secrets of health checks". */
  name: string;
  run: (args: { isRetry: boolean }) => Promise<unknown>;
  logger: Pick<Logger, "info" | "warn" | "error">;
  delaysMs?: readonly number[];
}): Promise<void> {
  const attempt = async ({ index }: { index: number }): Promise<void> => {
    try {
      await run({ isRetry: index > 0 });
      if (index > 0) logger.info(`${name}: done after ${index + 1} attempts`);
    } catch (error) {
      const delayMs = delaysMs[index];
      if (delayMs === undefined) {
        logger.error(
          `${name}: gave up after ${index + 1} attempts, the next start tries again. ${extractErrorMessage(error)}`,
        );
        return;
      }
      logger.warn(
        `${name}: not finished, trying again in ${Math.round(delayMs / 1000)} s. ${extractErrorMessage(error)}`,
      );
      // Never keeps a stopping process alive.
      setTimeout(() => void attempt({ index: index + 1 }), delayMs).unref();
    }
  };
  await attempt({ index: 0 });
}
