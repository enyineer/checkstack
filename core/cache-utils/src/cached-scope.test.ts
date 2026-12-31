import { describe, expect, it, mock } from "bun:test";
import type { CacheManager, CacheProvider } from "@checkstack/cache-api";
import { createCachedScope, type CachedScope } from "./cached-scope";

function createMemoryProvider(): CacheProvider {
  const store = new Map<string, unknown>();
  return {
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }) => {
      store.set(key, value);
    },
    delete: async ({ key }) => {
      store.delete(key);
    },
    deleteByPrefix: async ({ prefix }) => {
      let removed = 0;
      for (const key of [...store.keys()]) {
        if (key.startsWith(prefix)) {
          store.delete(key);
          removed++;
        }
      }
      return removed;
    },
    has: async ({ key }) => store.has(key),
  };
}

function createManager(provider: CacheProvider): CacheManager {
  return {
    getProvider: () => provider,
    getActivePlugin: () => "test",
    getPlugins: () => [],
    getPlugin: () => undefined,
    getActiveConfig: () => ({}),
    getConfigView: async () => ({ config: {}, storedSecretFields: [] }),
    setActiveBackend: async () => {},
    testBackend: async () => ({ ok: true, message: "ready" }),
    getActiveState: () => ({ status: "active", pluginId: "test" }),
    shutdown: async () => {},
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createCachedScope", () => {
  describe("wrap (single-flight)", () => {
    it("returns the loader's value on a cold miss and caches it", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
      });

      const loader = mock(async () => "hello");
      const value = await scope.wrap({ key: "k", loader });

      expect(value).toBe("hello");
      expect(loader).toHaveBeenCalledTimes(1);
      expect(await provider.get<string>({ key: "test:k" })).toBe("hello");
    });

    it("returns the cached value on subsequent calls without invoking the loader", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
      });

      const loader = mock(async () => "hello");
      await scope.wrap({ key: "k", loader });
      const second = await scope.wrap({ key: "k", loader });

      expect(second).toBe("hello");
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("deduplicates concurrent misses for the same key (single-flight)", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
      });

      const gate = deferred<string>();
      const loader = mock(() => gate.promise);

      const a = scope.wrap({ key: "k", loader });
      const b = scope.wrap({ key: "k", loader });
      const c = scope.wrap({ key: "k", loader });

      gate.resolve("once");
      const results = await Promise.all([a, b, c]);

      expect(results).toEqual(["once", "once", "once"]);
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("does not deduplicate across different keys", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
      });

      const loader = mock(async (key: string) => `v:${key}`);
      const [a, b] = await Promise.all([
        scope.wrap({ key: "a", loader: () => loader("a") }),
        scope.wrap({ key: "b", loader: () => loader("b") }),
      ]);

      expect(a).toBe("v:a");
      expect(b).toBe("v:b");
      expect(loader).toHaveBeenCalledTimes(2);
    });

    it("does not cache loader errors and clears the in-flight slot", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
      });

      const loader = mock(async (): Promise<string> => {
        throw new Error("boom");
      });

      await expect(scope.wrap({ key: "k", loader })).rejects.toThrow("boom");
      // Second call must re-run the loader (no negative caching, no stuck in-flight).
      await expect(scope.wrap({ key: "k", loader })).rejects.toThrow("boom");
      expect(loader).toHaveBeenCalledTimes(2);
      expect(await provider.has({ key: "test:k" })).toBe(false);
    });

    it("falls through to the loader if the cache get throws", async () => {
      const broken: CacheProvider = {
        ...createMemoryProvider(),
        get: async () => {
          throw new Error("cache down");
        },
      };
      const scope = createCachedScope({
        cacheManager: createManager(broken),
        pluginId: "test",
        onError: () => {},
      });

      const loader = mock(async () => "ok");
      const value = await scope.wrap({ key: "k", loader });
      expect(value).toBe("ok");
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("respects per-call ttlMs over the scope default", async () => {
      const provider = createMemoryProvider();
      const setSpy = mock(provider.set);
      provider.set = setSpy;

      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "test",
        defaultTtlMs: 1000,
      });

      await scope.wrap({ key: "k", loader: async () => "v", ttlMs: 9999 });
      expect(setSpy).toHaveBeenCalledWith({
        key: "test:k",
        value: "v",
        ttlMs: 9999,
      });
    });
  });

  describe("wrapMany", () => {
    it("returns results in input order, caching per id", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      const loader = mock(async (id: string) => `status:${id}`);
      const result = await scope.wrapMany({
        ids: ["s1", "s2", "s3"],
        keyFor: (id) => `status:${id}`,
        loader,
      });

      expect(result).toEqual(["status:s1", "status:s2", "status:s3"]);
      expect(loader).toHaveBeenCalledTimes(3);
      expect(await provider.get<string>({ key: "hc:status:s1" })).toBe(
        "status:s1",
      );
      expect(await provider.get<string>({ key: "hc:status:s2" })).toBe(
        "status:s2",
      );
    });

    it("only calls the loader for missing ids on subsequent calls", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      const loader = mock(async (id: string) => `v:${id}`);
      await scope.wrapMany({
        ids: ["a", "b"],
        keyFor: (id) => `e:${id}`,
        loader,
      });
      loader.mockClear();

      const result = await scope.wrapMany({
        ids: ["a", "b", "c"],
        keyFor: (id) => `e:${id}`,
        loader,
      });

      expect(result).toEqual(["v:a", "v:b", "v:c"]);
      expect(loader).toHaveBeenCalledTimes(1);
      expect(loader).toHaveBeenCalledWith("c");
    });

    it("returns [] for an empty id list without touching the cache", async () => {
      const provider = createMemoryProvider();
      const getSpy = mock(provider.get) as CacheProvider["get"];
      provider.get = getSpy;
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      const result = await scope.wrapMany<string, string>({
        ids: [],
        keyFor: (id) => id,
        loader: async () => "x",
      });
      expect(result).toEqual([]);
      expect(getSpy).not.toHaveBeenCalled();
    });

    it("deduplicates concurrent loads for the same id within a bulk call", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      const loader = mock(async (id: string) => `v:${id}`);

      const [first, second] = await Promise.all([
        scope.wrapMany({ ids: ["a", "b"], keyFor: (id) => `e:${id}`, loader }),
        scope.wrapMany({ ids: ["a", "c"], keyFor: (id) => `e:${id}`, loader }),
      ]);

      expect(first).toEqual(["v:a", "v:b"]);
      expect(second).toEqual(["v:a", "v:c"]);
      // 'a' should be loaded once across both concurrent bulks.
      expect(loader).toHaveBeenCalledTimes(3);
    });
  });

  describe("wrapManyBatched", () => {
    it("serves hits and loads misses in ONE batched call, in input order", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      // Warm 'a' only.
      await provider.set({ key: "hc:e:a", value: "cached:a" });

      const load = mock(async (miss: string[]) => miss.map((id) => `db:${id}`));
      const result = await scope.wrapManyBatched({
        ids: ["a", "b", "c"],
        keyFor: (id) => `e:${id}`,
        load,
      });

      expect(result).toEqual(["cached:a", "db:b", "db:c"]);
      // ONE batched load call, with exactly the miss ids (order preserved).
      expect(load).toHaveBeenCalledTimes(1);
      expect(load.mock.calls[0]![0]).toEqual(["b", "c"]);
      // Misses were written back.
      expect(await provider.get<string>({ key: "hc:e:b" })).toBe("db:b");
      expect(await provider.get<string>({ key: "hc:e:c" })).toBe("db:c");
    });

    it("returns [] for an empty id list without loading", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });
      const load = mock(async () => []);
      const result = await scope.wrapManyBatched<string, string>({
        ids: [],
        keyFor: (id) => id,
        load,
      });
      expect(result).toEqual([]);
      expect(load).not.toHaveBeenCalled();
    });

    it("fails open: a provider.get error treats the id as a miss", async () => {
      const provider = createMemoryProvider();
      provider.get = (async () => {
        throw new Error("cache down");
      }) as CacheProvider["get"];
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "hc",
      });

      const load = mock(async (miss: string[]) => miss.map((id) => `db:${id}`));
      const result = await scope.wrapManyBatched({
        ids: ["a", "b"],
        keyFor: (id) => `e:${id}`,
        load,
      });
      expect(result).toEqual(["db:a", "db:b"]); // all loaded from DB
      expect(load.mock.calls[0]![0]).toEqual(["a", "b"]);
    });

    it("epoch check: an invalidate during the batched load blocks the stale write-back", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "p",
      });

      const gate = deferred<string[]>();
      const load = mock(() => gate.promise);

      const reading = scope.wrapManyBatched({
        ids: ["k1", "k2"],
        keyFor: (id) => id,
        load,
      });
      // Wait until the batched load has actually started (its epochs are now
      // captured), THEN invalidate ONE of the two keys mid-load.
      while (load.mock.calls.length === 0) await Promise.resolve();
      await scope.invalidate({ key: "k1" });
      gate.resolve(["stale:k1", "fresh:k2"]);
      const result = await reading;

      // Caller still receives the loaded values (its read began pre-mutation)...
      expect(result).toEqual(["stale:k1", "fresh:k2"]);
      // ...but the invalidated key must NOT be repopulated with the stale value,
      // while the untouched key IS written back.
      expect(await provider.has({ key: "p:k1" })).toBe(false);
      expect(await provider.get<string>({ key: "p:k2" })).toBe("fresh:k2");
    });
  });

  describe("invalidate / invalidatePrefix", () => {
    it("invalidate removes a single key so the next read re-loads", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "p",
      });

      const loader = mock(async () => "v1");
      await scope.wrap({ key: "k", loader });
      await scope.invalidate({ key: "k" });

      const second = await scope.wrap({ key: "k", loader: async () => "v2" });
      expect(second).toBe("v2");
    });

    it("invalidatePrefix removes every key under the prefix and reports the count", async () => {
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "p",
      });

      await scope.wrap({ key: "list:active", loader: async () => "a" });
      await scope.wrap({ key: "list:resolved", loader: async () => "b" });
      await scope.wrap({ key: "get:1", loader: async () => "c" });

      const removed = await scope.invalidatePrefix({ prefix: "list:" });
      expect(removed).toBe(2);
      expect(await provider.has({ key: "p:list:active" })).toBe(false);
      expect(await provider.has({ key: "p:list:resolved" })).toBe(false);
      expect(await provider.has({ key: "p:get:1" })).toBe(true);
    });

    it("invalidatePrefix cannot reach keys in other plugin scopes", async () => {
      const provider = createMemoryProvider();
      const scopeA = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "a",
      });
      const scopeB = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "b",
      });

      await scopeA.wrap({ key: "x", loader: async () => "1" });
      await scopeB.wrap({ key: "x", loader: async () => "2" });

      await scopeA.invalidatePrefix({ prefix: "" });
      expect(await scopeB.provider.get<string>({ key: "x" })).toBe("2");
    });

    // One instance, and the invalidation on another one that shares the cache.
    for (const distributed of [false, true]) {
      const where = distributed ? "on another instance" : "here";
      const setup = () => {
        const provider: CacheProvider = {
          ...createMemoryProvider(),
          isShared: () => distributed,
        };
        const cacheManager = createManager(provider);
        const reader = createCachedScope({ cacheManager, pluginId: "p" });
        const writer = distributed
          ? // Its own manager: another instance has its own process.
            createCachedScope({
              cacheManager: createManager(provider),
              pluginId: "p",
            })
          : // A second scope of the plugin in this process.
            createCachedScope({ cacheManager, pluginId: "p" });
        return { provider, reader, writer };
      };

      for (const invalidate of ["key", "prefix"] as const) {
        const run = (scope: CachedScope) =>
          invalidate === "key"
            ? scope.invalidate({ key: "team:1" })
            : scope.invalidatePrefix({ prefix: "team:" });

        it(`an invalidation by ${invalidate} ${where} keeps a running load from caching`, async () => {
          const { provider, reader, writer } = setup();
          let database = "old";
          const gate = deferred<void>();
          const started = deferred<void>();
          const loader = async () => {
            const value = database;
            started.resolve();
            await gate.promise;
            return value;
          };
          const reading = reader.wrap({ key: "team:1", loader });
          await started.promise;
          database = "new";
          await run(writer);
          gate.resolve();
          expect(await reading).toBe("old");
          expect(await provider.has({ key: "p:team:1" })).toBe(false);
          expect(
            await reader.wrap({ key: "team:1", loader: async () => database }),
          ).toBe("new");
        });

        it(`the same for a batched load (${invalidate}, ${where})`, async () => {
          const { provider, reader, writer } = setup();
          const gate = deferred<string[]>();
          const started = deferred<void>();
          const reading = reader.wrapManyBatched({
            ids: ["1", "2"],
            keyFor: (id) => `team:${id}`,
            load: () => {
              started.resolve();
              return gate.promise;
            },
          });
          await started.promise;
          await run(writer);
          gate.resolve(["old", "old"]);
          expect(await reading).toEqual(["old", "old"]);
          expect(await provider.has({ key: "p:team:1" })).toBe(false);
          expect(await provider.has({ key: "p:team:2" })).toBe(invalidate === "key");
        });
      }
    }

    it("a load that lost its place does not end the single flight of the next one", async () => {
      const scope = createCachedScope({
        cacheManager: createManager(createMemoryProvider()),
        pluginId: "p",
      });
      const [first, second] = [deferred<string>(), deferred<string>()];
      const a = scope.wrap({ key: "k", loader: () => first.promise });
      await Bun.sleep(1);
      await scope.invalidate({ key: "k" });
      const loader = mock(() => second.promise);
      const b = scope.wrap({ key: "k", loader });
      await Bun.sleep(1);
      first.resolve("old");
      await a;
      const c = scope.wrap({ key: "k", loader });
      await Bun.sleep(1);
      second.resolve("new");
      expect(await Promise.all([b, c])).toEqual(["new", "new"]);
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("epoch check prevents an in-flight loader from writing stale data after invalidation", async () => {
      // Race: loader's DB query was issued before the mutation's DB write
      // committed, so the loader will return pre-mutation data. The mutation
      // then runs invalidate. By the time the loader resolves, the cache
      // must NOT be repopulated with the stale value.
      const provider = createMemoryProvider();
      const scope = createCachedScope({
        cacheManager: createManager(provider),
        pluginId: "p",
      });

      const gate = deferred<string>();
      // Capture epoch synchronously when "DB query is issued" — the loader
      // body runs lazily inside wrap, which captures epoch before issuing it.
      const loader = mock(() => gate.promise);

      const reading = scope.wrap({ key: "k", loader });
      // Let wrap progress past its initial cache-miss check and start the
      // loader. Once the loader is running, simulate the mutation:
      await Promise.resolve();
      await Promise.resolve();
      await scope.invalidate({ key: "k" });
      gate.resolve("pre-mutation-value");
      await reading;

      // Cache must not contain the stale value the in-flight loader returned.
      expect(await provider.has({ key: "p:k" })).toBe(false);
    });
  });
});
