import { eq, sql } from "drizzle-orm";
import { extractErrorMessage } from "@checkstack/common";
import type {
  AdvisoryLockService,
  SafeDatabase,
} from "@checkstack/backend-api";
import type { StorageCore } from "./storage-service";
import {
  DEFAULT_STORAGE_GC_GRACE_MS,
  type GcSummary,
  type NamespaceGcState,
} from "@checkstack/storage-common";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";
import { storageGcState } from "./schema";

const PAGE = 500;

/** How long one namespace may take to list what its feature still references. */
const REFERENCE_TIMEOUT_MS = 10 * 60 * 1000;

/** What each namespace's last clean-up did, shared by every pod. */
export interface GcStateStore {
  get(args: { namespace: string }): Promise<NamespaceGcState>;
  all(): Promise<Map<string, NamespaceGcState>>;
  record(args: {
    namespace: string;
    deleted: number;
    bytesReclaimed: number;
  }): Promise<void>;
}

type Schema = { storageGcState: typeof storageGcState };

const EMPTY: NamespaceGcState = {
  lastRunAt: null,
  lastDeleted: 0,
  lastBytesReclaimed: 0,
  totalBytesReclaimed: 0,
};

function toState(row: typeof storageGcState.$inferSelect): NamespaceGcState {
  return {
    lastRunAt: row.lastRunAt,
    lastDeleted: row.lastDeleted,
    lastBytesReclaimed: row.lastBytesReclaimed,
    totalBytesReclaimed: row.totalBytesReclaimed,
  };
}

export function createGcStateStore({
  db,
}: {
  db: SafeDatabase<Schema>;
}): GcStateStore {
  return {
    async get({ namespace }) {
      const [row] = await db
        .select()
        .from(storageGcState)
        .where(eq(storageGcState.namespace, namespace))
        .limit(1);
      return row ? toState(row) : EMPTY;
    },
    async all() {
      const rows = await db.select().from(storageGcState);
      return new Map(rows.map((row) => [row.namespace, toState(row)]));
    },
    async record({ namespace, deleted, bytesReclaimed }) {
      const now = new Date();
      await db
        .insert(storageGcState)
        .values({
          namespace,
          lastRunAt: now,
          lastDeleted: deleted,
          lastBytesReclaimed: bytesReclaimed,
          totalBytesReclaimed: bytesReclaimed,
        })
        .onConflictDoUpdate({
          target: storageGcState.namespace,
          set: {
            lastRunAt: now,
            lastDeleted: deleted,
            lastBytesReclaimed: bytesReclaimed,
            totalBytesReclaimed: sql`${storageGcState.totalBytesReclaimed} + ${bytesReclaimed}`,
          },
        });
    },
  };
}

export interface GcDeps {
  namespaces: NamespaceRegistry;
  index: ObjectIndex;
  /** Deletes the bytes from the adapter and the index row. */
  storage: Pick<StorageCore, "deleteUnused">;
  state: GcStateStore;
  advisoryLock: AdvisoryLockService;
  now?: () => number;
  /** Abort the feature's `listReferenced` after this long (default 10 minutes). */
  referenceTimeoutMs?: number;
  logger: {
    debug(m: string): void;
    warn(m: string): void;
    error(m: string): void;
  };
}

async function collect({
  referenced,
}: {
  referenced: Iterable<string> | AsyncIterable<string>;
}): Promise<Set<string>> {
  const set = new Set<string>();
  for await (const sha of referenced) set.add(sha);
  return set;
}

function empty({
  reason,
  namespace,
}: {
  reason: string;
  namespace: string;
}): GcSummary {
  return {
    ran: false,
    reason,
    namespace,
    candidates: 0,
    deleted: 0,
    keptWithinGrace: 0,
    bytesReclaimed: 0,
  };
}

/**
 * Delete the objects of ONE namespace that its feature no longer references and
 * that were not used within the grace period. Safe by construction:
 *
 * - the feature lists what it still references (from its own durable tables);
 *   if that call throws, NOTHING is deleted;
 * - a namespace with no `listReferenced` is never cleaned;
 * - an unreferenced object stored or reused within the grace period stays (a
 *   feature may store an object a moment before it records the reference);
 * - one advisory lock per namespace keeps two pods from cleaning it at once.
 */
export async function runNamespaceGc({
  deps,
  namespace,
  graceMs,
}: {
  deps: GcDeps;
  namespace: string;
  /**
   * Overrides the namespace's grace period. Only an administrator's explicit
   * "turn this storage off" uses it (0 = nothing is protected by age).
   */
  graceMs?: number;
}): Promise<GcSummary> {
  const definition = deps.namespaces.get(namespace);
  if (!definition) {
    return empty({
      namespace,
      reason: "The feature that stored these files is not installed, so nothing was deleted.",
    });
  }
  if (!definition.listReferenced) {
    return empty({
      namespace,
      reason:
        "This feature does not say which files it still uses, so nothing was deleted.",
    });
  }
  const lock = await deps.advisoryLock.tryAcquire(`storage.gc:${namespace}`);
  if (!lock) {
    return empty({
      namespace,
      reason: "A clean-up is already running.",
    });
  }
  try {
    let referenced: Set<string>;
    try {
      referenced = await collect({
        referenced: await definition.listReferenced({
          signal: AbortSignal.timeout(
            deps.referenceTimeoutMs ?? REFERENCE_TIMEOUT_MS,
          ),
          namespace,
        }),
      });
    } catch (error) {
      const reason = `Could not find out which files are still in use, so nothing was deleted: ${extractErrorMessage(error)}`;
      deps.logger.error(`Storage clean-up of ${namespace}: ${reason}`);
      return empty({ namespace, reason });
    }

    const before =
      (deps.now?.() ?? Date.now()) -
      (graceMs ?? definition.gcGraceMs ?? DEFAULT_STORAGE_GC_GRACE_MS);
    let candidates = 0;
    let deleted = 0;
    let keptWithinGrace = 0;
    let bytesReclaimed = 0;
    let after: string | undefined;
    for (;;) {
      const page = await deps.index.page({
        namespace,
        limit: PAGE,
        ...(after ? { afterSha256: after } : {}),
      });
      if (page.length === 0) break;
      for (const object of page) {
        if (referenced.has(object.sha256)) continue;
        if (object.lastUsedAt.getTime() > before) {
          keptWithinGrace += 1;
          continue;
        }
        candidates += 1;
        try {
          // Checked again as it is deleted: it may be in use again by now.
          const removed = await deps.storage.deleteUnused({
            namespace,
            sha256: object.sha256,
            usedBefore: new Date(before),
          });
          if (!removed) {
            keptWithinGrace += 1;
            continue;
          }
          deleted += 1;
          bytesReclaimed += object.size;
        } catch (error) {
          deps.logger.warn(
            `Storage clean-up of ${namespace}: could not delete ${object.sha256}: ${extractErrorMessage(error)}. It stays until the next run.`,
          );
        }
      }
      after = page.at(-1)?.sha256;
      if (page.length < PAGE) break;
    }
    await deps.state
      .record({ namespace, deleted, bytesReclaimed })
      .catch(() => {});
    deps.logger.debug(
      `Storage clean-up of ${namespace}: ${deleted} of ${candidates} candidate(s) deleted (${bytesReclaimed} bytes), ${keptWithinGrace} kept within grace.`,
    );
    return {
      ran: true,
      namespace,
      candidates,
      deleted,
      keptWithinGrace,
      bytesReclaimed,
    };
  } finally {
    await lock.release();
  }
}

/** Clean every namespace (or one). */
export async function runGc({
  deps,
  namespace,
  graceMs,
}: {
  deps: GcDeps;
  namespace?: string;
  graceMs?: number;
}): Promise<GcSummary[]> {
  const ids = namespace
    ? [namespace]
    : deps.namespaces.list().map((ns) => ns.id);
  const results: GcSummary[] = [];
  for (const id of ids) {
    results.push(
      await runNamespaceGc({
        deps,
        namespace: id,
        ...(graceMs === undefined ? {} : { graceMs }),
      }),
    );
  }
  return results;
}
