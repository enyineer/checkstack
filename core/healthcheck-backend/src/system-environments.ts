import { and, eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient, Logger } from "@checkstack/common";
import { healthCheckSystemEnvironments, systemHealthChecks } from "./schema";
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

/** What is remembered for every system with a check; `undefined`: never read. */
async function readAssignedSystemEnvironments({
  db,
}: {
  db: Db;
}): Promise<Map<string, string[] | undefined>> {
  const rows = await db
    .selectDistinct({
      systemId: systemHealthChecks.systemId,
      environmentIds: healthCheckSystemEnvironments.environmentIds,
    })
    .from(systemHealthChecks)
    .leftJoin(
      healthCheckSystemEnvironments,
      eq(healthCheckSystemEnvironments.systemId, systemHealthChecks.systemId),
    );
  return new Map(rows.map((row) => [row.systemId, row.environmentIds ?? undefined]));
}

/**
 * Remember a system's environments. Resolves to whether they changed.
 *
 * `known` is what was remembered BEFORE the catalog was read. When something
 * else is remembered by now, a later read may have written it: this older
 * answer must not replace it, and the next read compares again.
 */
export async function recordSystemEnvironments({
  db,
  systemId,
  known,
  environmentIds,
}: {
  db: Db;
  systemId: string;
  known: string[] | undefined;
  environmentIds: string[];
}): Promise<boolean> {
  const next = environmentIds.toSorted();
  if (known && known.length === next.length && known.every((id, i) => id === next[i])) {
    return false;
  }
  const written = known
    ? await db
        .update(healthCheckSystemEnvironments)
        .set({ environmentIds: next, updatedAt: new Date() })
        .where(
          and(
            eq(healthCheckSystemEnvironments.systemId, systemId),
            eq(healthCheckSystemEnvironments.environmentIds, known),
          ),
        )
        .returning({ systemId: healthCheckSystemEnvironments.systemId })
    : await db
        .insert(healthCheckSystemEnvironments)
        .values({ systemId, environmentIds: next })
        .onConflictDoNothing()
        .returning({ systemId: healthCheckSystemEnvironments.systemId });
  return written.length > 0;
}

/**
 * The catalog client with every successful read of the systems' environments
 * remembered: `resolveSystemEnvironments` for its system (the run executor and
 * the push recorder), a complete `listEnvironments` for every system with a
 * check (the schedule reconciler, every minute and after a catalog change). So
 * the status follows a system's environments without a catalog read of its own.
 * A failed read, and a filtered or limited list, change nothing.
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
   * One list read can report many systems. When it fails, the next read reports
   * the change again.
   */
  onChanged: (systemId: string) => Promise<void>;
}): CatalogClient {
  const remember = async ({
    systemId,
    known,
    environmentIds,
  }: {
    systemId: string;
    known: string[] | undefined;
    environmentIds: string[];
  }): Promise<void> => {
    try {
      if (!(await recordSystemEnvironments({ db, systemId, known, environmentIds }))) return;
      try {
        await onChanged(systemId);
      } catch (error) {
        // Forgotten again, so that the next read sees the change and tries again.
        await db
          .delete(healthCheckSystemEnvironments)
          .where(eq(healthCheckSystemEnvironments.systemId, systemId));
        throw error;
      }
    } catch (error) {
      logger.warn(`Could not remember the environments of system ${systemId}`, error);
    }
  };

  /** Reads the catalog, then remembers its answer for the systems of `loadKnown`. */
  const readAndRemember = async <T>({
    loadKnown,
    read,
    environmentIdsOf,
  }: {
    loadKnown: () => Promise<Map<string, string[] | undefined>>;
    read: () => Promise<T>;
    environmentIdsOf: (answer: T) => (systemId: string) => string[];
  }): Promise<T> => {
    let known = new Map<string, string[] | undefined>();
    try {
      known = await loadKnown();
    } catch (error) {
      logger.warn("Could not read the remembered environments of systems", error);
    }
    const answer = await read();
    const idsOf = environmentIdsOf(answer);
    for (const [systemId, before] of known) {
      await remember({ systemId, known: before, environmentIds: idsOf(systemId) });
    }
    return answer;
  };

  const resolveSystemEnvironments: CatalogClient["resolveSystemEnvironments"] = (...args) => {
    const { systemId } = args[0];
    return readAndRemember({
      loadKnown: async () => {
        const stored = await readSystemEnvironments({ db, systemIds: [systemId] });
        return new Map([[systemId, stored.get(systemId)]]);
      },
      read: () => client.resolveSystemEnvironments(...args),
      environmentIdsOf: (environments) => () => environments.map(({ id }) => id),
    });
  };

  const listEnvironments: CatalogClient["listEnvironments"] = (...args) => {
    const read = () => client.listEnvironments(...args);
    // Part of the list says nothing about the environments that are not in it.
    if (args[0]?.query !== undefined || args[0]?.limit !== undefined) return read();
    return readAndRemember({
      loadKnown: () => readAssignedSystemEnvironments({ db }),
      read,
      environmentIdsOf: (environments) => {
        const bySystem = new Map<string, string[]>();
        for (const { id, systemIds } of environments) {
          for (const systemId of systemIds) {
            const ids = bySystem.get(systemId);
            if (ids) ids.push(id);
            else bySystem.set(systemId, [id]);
          }
        }
        return (systemId) => bySystem.get(systemId) ?? [];
      },
    });
  };

  // The client is a proxy that makes a caller per procedure name, so it cannot
  // be spread: only these two procedures are replaced.
  return new Proxy(client, {
    get: (target, property, receiver) => {
      if (property === "resolveSystemEnvironments") return resolveSystemEnvironments;
      if (property === "listEnvironments") return listEnvironments;
      return Reflect.get(target, property, receiver);
    },
  });
}
