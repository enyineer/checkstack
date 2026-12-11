import { createScopedCache, type CacheManager } from "@checkstack/cache-api";
import type { JobDefinition, Logger } from "@checkstack/backend-api";
import { db } from "../db";
import {
  createVerificationService,
  deriveVerificationPepper,
  type VerificationServiceImpl,
} from "./verification-service";
import { createDrizzleVerificationStore } from "./verification-store";

/** Cache scope of the issue rate limits. */
export const VERIFICATION_CACHE_SCOPE = "core.verification";

/** The sweep job: expired challenges and old audit events. Hourly, once per cluster. */
export const VERIFICATION_SWEEP_JOB_ID = "verification-sweep";

/**
 * Build the platform verification service: Postgres storage in the core
 * schema, rate limits on the shared platform cache, codes peppered with a key
 * derived from `ENCRYPTION_MASTER_KEY`.
 */
export function createCoreVerificationService({
  cacheManager,
  logger,
}: {
  cacheManager: CacheManager;
  logger: Logger;
}): VerificationServiceImpl {
  const masterKeyHex = process.env.ENCRYPTION_MASTER_KEY;
  if (!masterKeyHex) {
    throw new Error(
      "ENCRYPTION_MASTER_KEY environment variable is required for verification codes",
    );
  }
  return createVerificationService({
    store: createDrizzleVerificationStore({ db }),
    // Resolved per call: the active cache backend can change at runtime.
    getCache: () =>
      createScopedCache({
        pluginId: VERIFICATION_CACHE_SCOPE,
        provider: cacheManager.getProvider(),
      }),
    pepper: deriveVerificationPepper({ masterKeyHex }),
    logger,
  });
}

export function verificationSweepJob({
  getService,
}: {
  getService: () => Promise<VerificationServiceImpl>;
}): JobDefinition {
  return {
    id: VERIFICATION_SWEEP_JOB_ID,
    intervalSeconds: 3600,
    run: async ({ logger }) => {
      const service = await getService();
      const removed = await service.sweep();
      if (removed.challenges > 0 || removed.events > 0) {
        logger.debug(
          `[verification] Swept ${removed.challenges} expired challenge(s) and ${removed.events} old audit event(s)`,
        );
      }
    },
  };
}
