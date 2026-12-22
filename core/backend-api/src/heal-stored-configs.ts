import { extractErrorMessage, type Versioned } from "@checkstack/common";
import type { AdvisoryLockService } from "./advisory-lock";
import type { ConfigService } from "./config-service";
import type { Logger } from "./types";

/**
 * Boot step: read every stored config a plugin knows the schema of, once. A
 * read migrates the row to the current version and encrypts a secret that an
 * older release stored in the clear (`ConfigServiceImpl`), so nobody has to
 * open and save a config for that to happen, and a config that is rarely used
 * does not stay in the clear.
 *
 * Call it from `afterPluginsReady`, when every contributed definition is
 * registered. Ids that hold nothing are skipped. A config that cannot be read
 * is left as it is and reported by whoever uses it.
 */
export async function healStoredConfigs({
  owner,
  configService,
  configs,
  advisoryLock,
  logger,
}: {
  /** The plugin whose configs these are; one pod at a time reads them. */
  owner: string;
  configService: ConfigService;
  configs: ReadonlyArray<{ id: string; config: Versioned<unknown> }>;
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
  logger: Pick<Logger, "debug">;
}): Promise<void> {
  const lock = await advisoryLock.tryAcquire(`heal-stored-configs:${owner}`);
  if (!lock) return;
  try {
    const stored = new Set(await configService.list());
    for (const { id, config } of configs) {
      if (!stored.has(id)) continue;
      try {
        await configService.get({ id, config });
      } catch (error) {
        logger.debug(
          `Stored config "${id}" could not be read at start: ${extractErrorMessage(error)}`,
        );
      }
    }
  } finally {
    await lock.release();
  }
}
