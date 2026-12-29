import { eq, inArray, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient, Logger } from "@checkstack/common";
import { healthCheckSystemEnvironments } from "./schema";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;
type CatalogClient = InferClient<typeof CatalogApi>;

/**
 * The environments these systems belong to, as of the last catalog read that
 * succeeded. A system never read is absent: nothing is known about it, which
 * must not be taken for "no environments".
 */
export async function readSystemEnvironments({
  db,
  systemIds,
}: {
  db: Db;
  systemIds: string[];
}): Promise<Map<string, string[]>> {
  if (systemIds.length === 0) return new Map();
  const rows = await db
    .select({
      systemId: healthCheckSystemEnvironments.systemId,
      environmentIds: healthCheckSystemEnvironments.environmentIds,
    })
    .from(healthCheckSystemEnvironments)
    .where(inArray(healthCheckSystemEnvironments.systemId, systemIds));
  return new Map(rows.map((row) => [row.systemId, row.environmentIds]));
}

/** Remember a system's environments. Resolves to whether they changed. */
export async function recordSystemEnvironments({
  db,
  systemId,
  environmentIds,
}: {
  db: Db;
  systemId: string;
  environmentIds: string[];
}): Promise<boolean> {
  const next = environmentIds.toSorted();
  const stored = await readSystemEnvironments({ db, systemIds: [systemId] });
  const known = stored.get(systemId);
  if (known && known.length === next.length && known.every((id, i) => id === next[i])) {
    return false;
  }
  await db
    .insert(healthCheckSystemEnvironments)
    .values({ systemId, environmentIds: next })
    .onConflictDoUpdate({
      target: healthCheckSystemEnvironments.systemId,
      set: { environmentIds: sql`excluded.environment_ids`, updatedAt: new Date() },
    });
  return true;
}

/**
 * The catalog client with every successful `resolveSystemEnvironments` read
 * remembered. The run executor, the schedule reconciler and the push recorder
 * all read through it, so the status follows a system's environments without a
 * catalog read of its own. A failed read changes nothing.
 */
export function trackSystemEnvironments({
  client,
  db,
  logger,
  onChanged,
}: {
  client: CatalogClient;
  db: Db;
  logger: Logger;
  /**
   * The system's environments differ from what was known: its status may too.
   * When it fails, the next read reports the change again.
   */
  onChanged: (systemId: string) => Promise<void>;
}): CatalogClient {
  const resolveSystemEnvironments: CatalogClient["resolveSystemEnvironments"] = async (
    ...args
  ) => {
    const environments = await client.resolveSystemEnvironments(...args);
    const { systemId } = args[0];
    try {
      const changed = await recordSystemEnvironments({
        db,
        systemId,
        environmentIds: environments.map(({ id }) => id),
      });
      if (changed) {
        try {
          await onChanged(systemId);
        } catch (error) {
          // Forgotten again, so that the next read, at the next run, sees the
          // change and tries again.
          await db
            .delete(healthCheckSystemEnvironments)
            .where(eq(healthCheckSystemEnvironments.systemId, systemId));
          throw error;
        }
      }
    } catch (error) {
      logger.warn(`Could not remember the environments of system ${systemId}`, error);
    }
    return environments;
  };
  // The client is a proxy that makes a caller per procedure name, so it cannot
  // be spread: only the one procedure is replaced.
  return new Proxy(client, {
    get: (target, property, receiver) =>
      property === "resolveSystemEnvironments"
        ? resolveSystemEnvironments
        : Reflect.get(target, property, receiver),
  });
}
