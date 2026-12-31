import type { JobDefinition } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { db } from "../db";
import {
  createVerificationService,
  deriveVerificationPepper,
  type VerificationServiceImpl,
} from "./verification-service";
import { createDrizzleVerificationStore } from "./verification-store";

/** The sweep job: expired challenges and old audit events. Hourly, once per cluster. */
export const VERIFICATION_SWEEP_JOB_ID = "verification-sweep";

/**
 * Build the platform verification service: challenges, audit trail and the
 * issue rate limits in the core Postgres schema (the limits are counted
 * atomically there, so they hold exactly across pods), codes peppered with a
 * key derived from `ENCRYPTION_MASTER_KEY`.
 */
export function createCoreVerificationService({
  logger,
}: {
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
    label: "Delete expired confirmation codes",
    intervalSeconds: 3600,
    run: async ({ logger }) => {
      const service = await getService();
      const removed = await service.sweep();
      if (removed.challenges > 0 || removed.events > 0 || removed.rateWindows > 0) {
        logger.debug(
          `[verification] Swept ${removed.challenges} expired challenge(s), ${removed.events} old audit event(s) and ${removed.rateWindows} ended rate window(s)`,
        );
      }
    },
  };
}
