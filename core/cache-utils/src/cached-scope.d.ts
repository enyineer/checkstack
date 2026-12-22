import { type CacheManager, type CacheProvider } from "@checkstack/cache-api";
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
     * carries the SAME epoch guard as {@link wrap}: the epoch of each miss key is
     * captured before {@link load} runs, and a value is only written back if the
     * key was not invalidated during the load. So a mutation that invalidates a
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
    invalidate(args: {
        key: string;
    }): Promise<void>;
    /**
     * Invalidate every key in this scope that starts with {@link prefix}.
     * Use sparingly — prefer per-entity {@link invalidate} when possible.
     * Returns the number of keys actually removed.
     */
    invalidatePrefix(args: {
        prefix: string;
    }): Promise<number>;
    /** The underlying scoped {@link CacheProvider}, exposed for advanced cases. */
    readonly provider: CacheProvider;
}
/**
 * Create a {@link CachedScope} for a plugin. All keys are automatically
 * prefixed with the plugin id (via {@link createScopedCache}) so plugins
 * sharing a backend don't collide and {@link invalidatePrefix} cannot reach
 * keys belonging to other plugins.
 */
export declare function createCachedScope({ cacheManager, pluginId, defaultTtlMs, onError, }: {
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
}): CachedScope;
