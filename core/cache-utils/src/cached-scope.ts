import { sharedState } from "@checkstack/common";
import {
  createScopedCache,
  type CacheManager,
  type CacheProvider,
} from "@checkstack/cache-api";

/** The provider operation a cache failure came from. */
export type CacheOperation = "get" | "set" | "delete" | "deleteByPrefix";

/**
 * High-level cache helper used by routers/services that want to wrap
 * read-through caching around DB queries with safe invalidation.
 *
 * Built on top of {@link CacheProvider} but adds:
 *  - single-flight per key (no thundering herd on cache miss)
 *  - {@link wrapMany} for per-entity caching of bulk reads
 *  - prefix-based bulk invalidation (delegated to the provider)
 *  - graceful fallback to the underlying loader if the cache layer throws,
 *    so a cache outage cannot take down the read path
 */
export interface CachedScope {
  /**
   * Read-through cache for a single key. If the key is cached, returns it.
   * Otherwise calls {@link loader}, stores the result, and returns it.
   *
   * Concurrent callers for the same key share a single in-flight loader
   * promise (single-flight) so a cache miss does not stampede the DB.
   */
  wrap<T>(args: {
    key: string;
    loader: () => Promise<T>;
    /** Overrides the scope's default TTL for this entry. */
    ttlMs?: number;
  }): Promise<T>;

  /**
   * Per-entity caching for bulk reads. For each id, returns the cached value
   * if present; otherwise loads it via {@link loader} and caches it. Misses
   * are loaded in parallel and concurrent loads for the same id are
   * deduplicated (single-flight).
   *
   * The {@link keyFor} function maps an id to a cache key inside this scope —
   * keep it stable so invalidation and reads agree. Use plain readable keys
   * like `status:${id}` so {@link invalidatePrefix} can target families.
   */
  wrapMany<Id, T>(args: {
    ids: readonly Id[];
    keyFor: (id: Id) => string;
    loader: (id: Id) => Promise<T>;
    ttlMs?: number;
  }): Promise<T[]>;

  /**
   * Per-entity caching for bulk reads whose MISSES are loaded in ONE batched
   * call (not one loader per id like {@link wrapMany}). For each id, returns the
   * cached value if present; the misses are collected and passed to
   * {@link load} as a single array, and {@link load} returns their values in the
   * SAME ORDER as the miss array.
   *
   * Unlike a hand-rolled `provider.get` + batched query + `provider.set`, this
   * carries the SAME guard as {@link wrap}: a value is only written back if its
   * key was not invalidated while {@link load} ran. So a mutation that invalidates a
   * key mid-load truly wins the race and cannot be clobbered by an in-flight
   * loader's stale write - matching {@link wrap}'s guarantee for a batched read.
   */
  wrapManyBatched<Id, T>(args: {
    ids: readonly Id[];
    keyFor: (id: Id) => string;
    /** Load the miss ids in one call, returning values in the same order. */
    load: (missIds: Id[]) => Promise<T[]>;
    ttlMs?: number;
  }): Promise<T[]>;

  /**
   * Invalidate exactly one key. Safe to call from mutation paths.
   * Prefer this over prefix invalidation when you know the affected entity.
   */
  invalidate(args: { key: string }): Promise<void>;

  /**
   * Invalidate every key in this scope that starts with {@link prefix}.
   * Use sparingly — prefer per-entity {@link invalidate} when possible.
   * Returns the number of keys actually removed.
   */
  invalidatePrefix(args: { prefix: string }): Promise<number>;

  /** The underlying scoped {@link CacheProvider}, exposed for advanced cases. */
  readonly provider: CacheProvider;
}

interface RunningLoad {
  key: string;
  /** Its key was invalidated since it started. */
  stale: boolean;
}

/** The loads running in this process for one plugin's scope of a cache. */
interface ScopeLoads {
  inflight: Map<string, Promise<unknown>>;
  loads: Set<RunningLoad>;
}

/**
 * Shared by every {@link CachedScope} over the same cache and plugin id: the
 * platform and a plugin may each hold one, and an invalidation through one has
 * to stop a load running through the other.
 */
const scopeLoads = sharedState({
  key: "cache-utils.scopeLoads",
  create: () => new WeakMap<CacheManager, Map<string, ScopeLoads>>(),
});

function loadsOf({
  cacheManager,
  pluginId,
}: {
  cacheManager: CacheManager;
  pluginId: string;
}): ScopeLoads {
  const byPlugin =
    scopeLoads.get(cacheManager) ?? new Map<string, ScopeLoads>();
  scopeLoads.set(cacheManager, byPlugin);
  const state = byPlugin.get(pluginId) ?? {
    inflight: new Map<string, Promise<unknown>>(),
    loads: new Set<RunningLoad>(),
  };
  byPlugin.set(pluginId, state);
  return state;
}

/** Longer than any load; a marker that expires during one counts as changed. */
const MARKER_TTL_MS = 5 * 60_000;
/** Control characters, so no key or prefix of a plugin meets them. */
const PREFIX_MARKER = "\u0001invalidated";
const keyMarker = (key: string): string => `${PREFIX_MARKER}:${key}`;

/**
 * Create a {@link CachedScope} for a plugin. All keys are automatically
 * prefixed with the plugin id (via {@link createScopedCache}) so plugins
 * sharing a backend don't collide and {@link invalidatePrefix} cannot reach
 * keys belonging to other plugins.
 */
export function createCachedScope({
  cacheManager,
  pluginId,
  defaultTtlMs,
  onError,
}: {
  cacheManager: CacheManager;
  pluginId: string;
  defaultTtlMs?: number;
  /**
   * Called when a cache operation throws. Defaults to swallowing the error
   * after the loader's value has been returned — a cache failure must never
   * fail a request. Use this hook to surface metrics/logs.
   */
  onError?: (args: {
    op: CacheOperation;
    error: unknown;
  }) => void;
}): CachedScope {
  const provider = createScopedCache({
    pluginId,
    provider: cacheManager.getProvider(),
  });

  /**
   * `loads` are the loads running in this process. An invalidation marks the
   * ones it covers, and a marked load does not write its value: it may have
   * read the data from before the mutation. The mutation path therefore truly
   * wins the race even if a reader had already begun a DB query.
   */
  const { inflight, loads } = loadsOf({ cacheManager, pluginId });

  /**
   * On a cache several instances share, a load of ANOTHER instance has to
   * notice the invalidation too. It leaves a marker in the cache, which a load
   * compares before it reads the data and before it writes the value.
   */
  const isShared = (): boolean => provider.isShared?.() ?? false;

  async function readMarker(name: string): Promise<string | undefined> {
    try {
      return await provider.get<string>({ key: name });
    } catch (error) {
      reportError("get", error);
      return undefined;
    }
  }

  async function writeMarker(name: string): Promise<void> {
    if (!isShared()) return;
    try {
      await provider.set({
        key: name,
        value: crypto.randomUUID(),
        ttlMs: MARKER_TTL_MS,
      });
    } catch (error) {
      reportError("set", error);
    }
  }

  /** Start loads of `keys`; `write` stores a value unless its key changed. */
  async function beginLoads({ keys }: { keys: readonly string[] }) {
    const started = keys.map((key): RunningLoad => ({ key, stale: false }));
    for (const load of started) loads.add(load);
    const shared = isShared();
    const readMarkers = () =>
      Promise.all([
        readMarker(PREFIX_MARKER),
        ...keys.map((key) => readMarker(keyMarker(key))),
      ]);
    const before = shared ? await readMarkers() : undefined;
    return {
      write: async ({
        values,
        ttlMs,
      }: {
        values: readonly unknown[];
        ttlMs: number | undefined;
      }): Promise<void> => {
        const after = before ? await readMarkers() : undefined;
        if (before?.[0] !== after?.[0]) return;
        await Promise.all(
          started.map(async (load, index) => {
            if (load.stale || before?.[index + 1] !== after?.[index + 1]) return;
            try {
              await provider.set({ key: load.key, value: values[index], ttlMs });
            } catch (error) {
              reportError("set", error);
            }
          }),
        );
      },
      end: () => {
        for (const load of started) loads.delete(load);
      },
    };
  }

  const reportError = (op: CacheOperation, error: unknown) => {
    if (onError) {
      onError({ op, error });
    }
  };

  async function wrap<T>({
    key,
    loader,
    ttlMs: ttlOverride,
  }: {
    key: string;
    loader: () => Promise<T>;
    ttlMs?: number;
  }): Promise<T> {
    try {
      const cached = await provider.get<T>({ key });
      if (cached !== undefined) {
        return cached;
      }
    } catch (error) {
      reportError("get", error);
      // fall through to loader
    }

    const existing = inflight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }

    const ttlMs = ttlOverride ?? defaultTtlMs;
    const loading = (async () => {
      const load = await beginLoads({ keys: [key] });
      try {
        const value = await loader();
        // After an invalidation during the load this writes nothing. The caller
        // still receives the value (their read began before the mutation), but
        // the next reader goes to the DB and sees the post-mutation state.
        await load.write({ values: [value], ttlMs });
        return value;
      } finally {
        load.end();
      }
    })();
    inflight.set(key, loading);
    try {
      return await loading;
    } finally {
      // An invalidation may have let a newer load take the place.
      if (inflight.get(key) === loading) inflight.delete(key);
    }
  }

  async function wrapMany<Id, T>({
    ids,
    keyFor,
    loader,
    ttlMs,
  }: {
    ids: readonly Id[];
    keyFor: (id: Id) => string;
    loader: (id: Id) => Promise<T>;
    ttlMs?: number;
  }): Promise<T[]> {
    if (ids.length === 0) {
      return [];
    }
    return Promise.all(
      ids.map((id) =>
        wrap({ key: keyFor(id), loader: () => loader(id), ttlMs }),
      ),
    );
  }

  async function wrapManyBatched<Id, T>({
    ids,
    keyFor,
    load,
    ttlMs: ttlOverride,
  }: {
    ids: readonly Id[];
    keyFor: (id: Id) => string;
    load: (missIds: Id[]) => Promise<T[]>;
    ttlMs?: number;
  }): Promise<T[]> {
    if (ids.length === 0) {
      return [];
    }
    const ttlMs = ttlOverride ?? defaultTtlMs;
    const keys = ids.map((id) => keyFor(id));

    // Read every key in parallel; a get failure is treated as a MISS (fail open).
    const cached = await Promise.all(
      keys.map(async (key) => {
        try {
          return await provider.get<T>({ key });
        } catch (error) {
          reportError("get", error);
          return; // treat as a miss (fail open)
        }
      }),
    );

    const result = Array.from<T>({ length: ids.length });
    const missIndices: number[] = [];
    for (const [i, value] of cached.entries()) {
      if (value === undefined) missIndices.push(i);
      else result[i] = value;
    }

    if (missIndices.length > 0) {
      // The same guard as in wrap.
      const running = await beginLoads({
        keys: missIndices.map((i) => keys[i]!),
      });
      try {
        const loaded = await load(missIndices.map((i) => ids[i]!));
        for (const [j, i] of missIndices.entries()) result[i] = loaded[j]!;
        await running.write({ values: loaded, ttlMs });
      } finally {
        running.end();
      }
    }
    return result;
  }

  async function invalidate({ key }: { key: string }): Promise<void> {
    for (const load of loads) if (load.key === key) load.stale = true;
    inflight.delete(key);
    // Before the delete: a load that misses the marker is deleted with the rest.
    await writeMarker(keyMarker(key));
    try {
      await provider.delete({ key });
    } catch (error) {
      reportError("delete", error);
    }
  }

  async function invalidatePrefix({
    prefix,
  }: {
    prefix: string;
  }): Promise<number> {
    for (const key of inflight.keys()) {
      if (key.startsWith(prefix)) {
        inflight.delete(key);
      }
    }
    for (const load of loads) if (load.key.startsWith(prefix)) load.stale = true;
    // One marker for every prefix: a load of another prefix is then not cached
    // once, which costs one more read.
    await writeMarker(PREFIX_MARKER);
    try {
      return await provider.deleteByPrefix({ prefix });
    } catch (error) {
      reportError("deleteByPrefix", error);
      return 0;
    } finally {
      // Deleting everything also deleted the marker.
      if (prefix === "") await writeMarker(PREFIX_MARKER);
    }
  }

  return {
    wrap,
    wrapMany,
    wrapManyBatched,
    invalidate,
    invalidatePrefix,
    provider,
  };
}
