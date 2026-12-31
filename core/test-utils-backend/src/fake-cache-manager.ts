import type {
  CacheActiveState,
  CacheManager,
  CacheProvider,
} from "@checkstack/cache-api";

export type FakeCacheManager = CacheManager & {
  /** What is cached now, by full key (`<pluginId>:<key>`). */
  entries: Map<string, { value: unknown; expiresAt?: number }>;
};

async function noBackends(): Promise<never> {
  throw new Error("The fake cache manager has no backends to switch to.");
}

/**
 * In-memory stand-in for `coreServices.cacheManager`: values expire after their
 * TTL and an invalidation removes them, so a test can prove that a write
 * invalidates what a read cached. It has no backends to switch between.
 */
export function createFakeCacheManager({
  now = () => Date.now(),
}: { now?: () => number } = {}): FakeCacheManager {
  const entries: FakeCacheManager["entries"] = new Map();
  const live = (key: string) => {
    const entry = entries.get(key);
    if (entry?.expiresAt !== undefined && entry.expiresAt <= now()) {
      entries.delete(key);
      return;
    }
    return entry;
  };
  const provider: CacheProvider = {
    get: async <T>({ key }: { key: string }) =>
      live(key)?.value as T | undefined,
    set: async ({ key, value, ttlMs }) => {
      entries.set(key, {
        value,
        ...(ttlMs === undefined ? {} : { expiresAt: now() + ttlMs }),
      });
    },
    delete: async ({ key }) => {
      entries.delete(key);
    },
    deleteByPrefix: async ({ prefix }) => {
      const keys = [...entries.keys()].filter((key) => key.startsWith(prefix));
      for (const key of keys) entries.delete(key);
      return keys.length;
    },
    has: async ({ key }) => live(key) !== undefined,
  };
  return {
    entries,
    getProvider: () => provider,
    getActivePlugin: () => "memory",
    getPlugins: () => [],
    getPlugin: () => {},
    getActiveConfig: () => ({}),
    getConfigView: async () => ({ config: {}, storedSecretFields: [] }),
    setActiveBackend: noBackends,
    testBackend: noBackends,
    getActiveState: (): CacheActiveState => ({ status: "active", pluginId: "memory" }),
    shutdown: async () => {},
  };
}
