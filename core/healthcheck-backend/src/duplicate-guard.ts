import { ORPCError } from "@orpc/server";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { withDuplicateLock } from "./duplicate-lock";
import {
  collectDuplicateKeys,
  findCollectorDuplicate,
} from "./validate-configuration";
import type * as schema from "./schema";

/**
 * Run `write` after the collector duplicate guard, atomically. Advisory locks
 * on the collectors' duplicate keys are held across guard AND write, so two
 * concurrent requests (on any pod) cannot both pass the guard: the second
 * waits, then sees the first and gets `CONFLICT`.
 *
 * EVERY path that persists a health check configuration must go through this
 * (the router's create/update/createAndAssign AND the GitOps reconciler);
 * otherwise a path can create the duplicate the collector forbids.
 */
export async function runWithDuplicateGuard<T>({
  database,
  collectorRegistry,
  strategyConfig,
  collectors,
  existingConfigurationId,
  write,
}: {
  database: SafeDatabase<typeof schema>;
  collectorRegistry: CollectorRegistry;
  strategyConfig: Record<string, unknown>;
  collectors:
    | ReadonlyArray<{
        id?: string;
        collectorId: string;
        config: Record<string, unknown>;
      }>
    | undefined;
  existingConfigurationId?: string;
  write: () => Promise<T>;
}): Promise<T> {
  const keys = await collectDuplicateKeys({
    strategyConfig,
    collectors: collectors ?? [],
    collectorRegistry,
  });
  return withDuplicateLock({
    database,
    keys,
    run: async () => {
      const duplicate = await findCollectorDuplicate({
        strategyConfig,
        collectors: collectors ?? [],
        collectorRegistry,
        existingConfigurationId,
      });
      if (duplicate) {
        throw new ORPCError("CONFLICT", { message: duplicate.message });
      }
      return write();
    },
  });
}
