import { and, eq, sql } from "drizzle-orm";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { encryptClearProviderSecrets } from "./provider-config";
import type { GitOpsProviderTypeRegistry } from "./provider-types";
import * as schema from "./schema";
import { providers } from "./schema";

/**
 * Boot step: encrypt every provider config secret that is stored IN THE CLEAR
 * (written while the platform could not see that the field is a secret, by a
 * provider type installed at runtime under an older release). Runs on every
 * boot, on one pod at a time, and rewrites a row only while it still holds the
 * config that was read, so it is safe to interrupt and to repeat.
 */
export async function encryptClearProviderConfigs({
  db,
  providerTypes,
  advisoryLock,
  logger,
}: {
  db: SafeDatabase<typeof schema>;
  providerTypes: Pick<GitOpsProviderTypeRegistry, "get">;
  advisoryLock: Pick<AdvisoryLockService, "tryAcquire">;
  logger: Pick<Logger, "info" | "warn">;
}): Promise<string[]> {
  const lock = await advisoryLock.tryAcquire("gitops:clear-secret-backfill");
  if (!lock) return [];
  const encrypted: string[] = [];
  let left = 0;
  try {
    const rows = await db
      .select({ id: providers.id, type: providers.type, config: providers.config })
      .from(providers);
    for (const row of rows) {
      const type = providerTypes.get(row.type);
      if (!type) continue;
      try {
        const next = encryptClearProviderSecrets({ type, config: row.config });
        if (next === undefined) continue;
        await db
          .update(providers)
          .set({ config: next })
          .where(
            and(
              eq(providers.id, row.id),
              sql`${providers.config} = ${JSON.stringify(row.config)}::jsonb`,
            ),
          );
        encrypted.push(row.id);
      } catch (error) {
        left += 1;
        logger.warn(
          `GitOps: could not encrypt the stored secrets of provider ${row.id}; it keeps working as stored: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (encrypted.length > 0) {
      logger.info(`GitOps: encrypted the stored secrets of ${encrypted.length} provider(s).`);
    }
    if (left > 0) throw new Error(`the secrets of ${left} provider(s) are left`);
    return encrypted;
  } finally {
    await lock.release();
  }
}
