import { describe, it, expect } from "bun:test";
import type { CachedScope } from "@checkstack/cache-utils";
import { createSourceTokenKit } from "../token/source-token-kit";
import {
  MAX_CONCURRENT_LOOKUPS,
  MAX_WAITING_LOOKUPS,
  TOKEN_CACHE_TTL_MS,
  TooManyLookupsError,
  createIngestAuthenticator,
  ingestTokenCacheKey,
  ingestTokenMissKey,
  INGEST_TOKEN_CACHE_PREFIX,
  INGEST_TOKEN_MISS_PREFIX,
  NegativeTokenCache,
  NEGATIVE_CACHE_TTL_MS,
  type IngestTokenLookup,
  type IngestTokenRow,
} from "./ingest-authenticator";

const kit = createSourceTokenKit({ prefix: "ckxx_" });
const hashToken = kit.hashToken;

/**
 * In-memory CachedScope exposing only the `provider` auth uses. TTL-aware
 * against an injectable clock so negative-TTL expiry can be exercised
 * deterministically (the real cache honors ttlMs; a no-op mock would hide the
 * re-check-after-expiry path).
 */
function memoryCache(nowMs: () => number = () => Date.now()): CachedScope {
  const store = new Map<string, { value: unknown; expiresAt: number }>();
  const provider = {
    get: async <T>({ key }: { key: string }): Promise<T | undefined> => {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= nowMs()) {
        store.delete(key);
        return undefined;
      }
      return entry.value as T;
    },
    set: async ({ key, value, ttlMs }: { key: string; value: unknown; ttlMs?: number }) => {
      store.set(key, {
        value,
        expiresAt: ttlMs !== undefined ? nowMs() + ttlMs : Number.POSITIVE_INFINITY,
      });
    },
    delete: async ({ key }: { key: string }) => {
      store.delete(key);
    },
    deleteByPrefix: async () => 0,
    has: async ({ key }: { key: string }) => store.has(key),
  };
  return { provider } as unknown as CachedScope;
}

function countingLookup(
  rows: IngestTokenRow[],
): { lookup: IngestTokenLookup; calls: () => number } {
  let calls = 0;
  const lookup: IngestTokenLookup = async (tokenHash) => {
    calls += 1;
    return rows.find((r) => r.tokenHash === tokenHash) ?? null;
  };
  return { lookup, calls: () => calls };
}

describe("ingest-token cache keys", () => {
  it("build the coordinated positive/negative key strings", () => {
    expect(ingestTokenCacheKey("deadbeef")).toBe(`${INGEST_TOKEN_CACHE_PREFIX}deadbeef`);
    expect(ingestTokenMissKey("deadbeef")).toBe(`${INGEST_TOKEN_MISS_PREFIX}deadbeef`);
    expect(INGEST_TOKEN_CACHE_PREFIX).toBe("ingest-token:");
    expect(INGEST_TOKEN_MISS_PREFIX).toBe("ingest-token-miss:");
  });
});

describe("createIngestAuthenticator", () => {
  it("accepts a valid token and resolves its resource", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const rows: IngestTokenRow[] = [
      { tokenId: "t1", resourceId: "res-1", tokenHash: gen.tokenHash, revokedAt: null },
    ];
    const { lookup } = countingLookup(rows);
    const auth = createIngestAuthenticator({ lookup, cache: memoryCache(), hashToken });

    const result = await auth.verify(gen.secret);
    expect(result).toEqual({ ok: true, resourceId: "res-1", tokenId: "t1" });
  });

  it("rejects an unknown token", async () => {
    const { lookup } = countingLookup([]);
    const auth = createIngestAuthenticator({ lookup, cache: memoryCache(), hashToken });
    const result = await auth.verify("ckxx_unknown_secret");
    expect(result).toEqual({ ok: false, reason: "unknown" });
  });

  it("rejects a revoked token", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const rows: IngestTokenRow[] = [
      { tokenId: "t1", resourceId: "res-1", tokenHash: gen.tokenHash, revokedAt: new Date() },
    ];
    const { lookup } = countingLookup(rows);
    const auth = createIngestAuthenticator({ lookup, cache: memoryCache(), hashToken });
    const result = await auth.verify(gen.secret);
    expect(result).toEqual({ ok: false, reason: "revoked" });
  });

  it("caches the verdict so a warm token skips the DB lookup", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const rows: IngestTokenRow[] = [
      { tokenId: "t1", resourceId: "res-1", tokenHash: gen.tokenHash, revokedAt: null },
    ];
    const { lookup, calls } = countingLookup(rows);
    const auth = createIngestAuthenticator({ lookup, cache: memoryCache(), hashToken });

    await auth.verify(gen.secret);
    await auth.verify(gen.secret);
    expect(calls()).toBe(1); // second verify served from cache
  });

  it("serves a cached revoked verdict with zero DB lookups", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const cache = memoryCache();
    await cache.provider.set(
      { key: ingestTokenCacheKey(gen.tokenHash), value: { resourceId: "res-1", tokenId: "t1", revoked: true }, ttlMs: 60_000 },
    );
    const { lookup, calls } = countingLookup([]);
    const auth = createIngestAuthenticator({ lookup, cache, hashToken });

    const result = await auth.verify(gen.secret);
    expect(result).toEqual({ ok: false, reason: "revoked" });
    expect(calls()).toBe(0); // pre-seeded verdict short-circuits the DB
  });

  it("negatively caches an unknown token so a flood hits the DB once per hash", async () => {
    const { lookup, calls } = countingLookup([]);
    const auth = createIngestAuthenticator({ lookup, cache: memoryCache(), hashToken });
    await auth.verify("ckxx_a_x");
    await auth.verify("ckxx_a_x");
    await auth.verify("ckxx_a_x");
    expect(calls()).toBe(1); // subsequent hits served from the negative cache
  });

  it("re-checks an unknown token once its negative entry has expired", async () => {
    let t = 1_000_000;
    const cache = memoryCache(() => t);
    const { lookup, calls } = countingLookup([]);
    const auth = createIngestAuthenticator({ lookup, cache, hashToken, now: () => t });

    await auth.verify("ckxx_a_x");
    expect(calls()).toBe(1);
    t += NEGATIVE_CACHE_TTL_MS + 1; // both the LRU and the shared marker lapse
    await auth.verify("ckxx_a_x");
    expect(calls()).toBe(2);
  });

  it("damps a cross-pod flood via the shared negative marker", async () => {
    const cache = memoryCache();
    const podA = countingLookup([]);
    const podB = countingLookup([]);
    const authA = createIngestAuthenticator({ lookup: podA.lookup, cache, hashToken });
    const authB = createIngestAuthenticator({ lookup: podB.lookup, cache, hashToken });

    await authA.verify("ckxx_a_x");
    expect(podA.calls()).toBe(1);
    // Pod B's per-pod LRU is empty, but the shared marker A wrote stops the DB hit.
    await authB.verify("ckxx_a_x");
    expect(podB.calls()).toBe(0);
  });

  it("does not negatively cache a valid token (positive path unaffected)", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const cache = memoryCache();
    const rows: IngestTokenRow[] = [
      { tokenId: "t1", resourceId: "res-1", tokenHash: gen.tokenHash, revokedAt: null },
    ];
    const { lookup } = countingLookup(rows);
    const auth = createIngestAuthenticator({ lookup, cache, hashToken });

    await auth.verify(gen.secret);
    expect(await cache.provider.get({ key: ingestTokenMissKey(gen.tokenHash) })).toBeUndefined();
    expect(await auth.verify(gen.secret)).toEqual({
      ok: true,
      resourceId: "res-1",
      tokenId: "t1",
    });
  });

  it("clearNegative evicts a hash so a freshly-minted token authenticates", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const cache = memoryCache();
    const { lookup } = countingLookup([]); // token unknown at first
    const auth = createIngestAuthenticator({ lookup, cache, hashToken });

    expect(await auth.verify(gen.secret)).toEqual({ ok: false, reason: "unknown" });
    await auth.clearNegative?.(gen.tokenHash);
    expect(await cache.provider.get({ key: ingestTokenMissKey(gen.tokenHash) })).toBeUndefined();
  });

  it("clearNegative forgets a cached revoked verdict, so a re-enabled token works", async () => {
    const gen = kit.generateToken({ resourceId: "res-1" });
    const row = {
      tokenId: "tok-1",
      resourceId: "res-1",
      tokenHash: gen.tokenHash,
      revokedAt: new Date() as Date | null,
    };
    const auth = createIngestAuthenticator({
      lookup: async () => ({ ...row }),
      cache: memoryCache(),
      hashToken,
    });

    expect(await auth.verify(gen.secret)).toEqual({ ok: false, reason: "revoked" });
    row.revokedAt = null;
    await auth.clearNegative?.(gen.tokenHash);
    expect(await auth.verify(gen.secret)).toMatchObject({ ok: true });
  });
});

describe("NegativeTokenCache", () => {
  it("caps its size and evicts the oldest entry (LRU)", () => {
    const cache = new NegativeTokenCache(3, 10_000);
    cache.add("a", 0);
    cache.add("b", 0);
    cache.add("c", 0);
    cache.add("d", 0); // evicts "a" (oldest)
    expect(cache.size).toBe(3);
    expect(cache.has("a", 0)).toBe(false);
    expect(cache.has("d", 0)).toBe(true);
  });

  it("keeps a recently-read entry over a colder one", () => {
    const cache = new NegativeTokenCache(2, 10_000);
    cache.add("a", 0);
    cache.add("b", 0);
    cache.has("a", 0); // refresh recency of "a"
    cache.add("c", 0); // should evict "b", not "a"
    expect(cache.has("a", 0)).toBe(true);
    expect(cache.has("b", 0)).toBe(false);
  });

  it("expires an entry after its TTL", () => {
    const cache = new NegativeTokenCache(10, 30_000);
    cache.add("a", 1_000);
    expect(cache.has("a", 20_000)).toBe(true);
    expect(cache.has("a", 31_001)).toBe(false);
    expect(cache.size).toBe(0); // expired entry pruned on read
  });
});

describe("createIngestAuthenticator lookups", () => {
  it("runs a few at a time and answers every request", async () => {
    let running = 0;
    let most = 0;
    let calls = 0;
    const auth = createIngestAuthenticator({
      lookup: async () => {
        calls += 1;
        const failing = calls % 7 === 0;
        running += 1;
        most = Math.max(most, running);
        await Bun.sleep(1);
        running -= 1;
        if (failing) throw new Error("database is away");
        return null;
      },
      cache: memoryCache(),
      hashToken: (token) => token,
    });

    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, i) => auth.verify(`random-${i}`)),
    );

    expect(most).toBe(MAX_CONCURRENT_LOOKUPS);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(86);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(14);
  });

  it("answers a token accepted before without waiting behind unknown ones", async () => {
    let t = 0;
    let lookups = 0;
    const auth = createIngestAuthenticator({
      lookup: async (tokenHash) => {
        lookups += 1;
        await Bun.sleep(1);
        return tokenHash === "good"
          ? { tokenId: "t1", resourceId: "res-1", tokenHash, revokedAt: null }
          : null;
      },
      cache: memoryCache(() => t),
      hashToken: (token) => token,
      now: () => t,
    });
    await auth.verify("good");
    t += TOKEN_CACHE_TTL_MS + 1; // its cached verdict is gone

    const flood = Array.from({ length: 500 }, (_, i) => auth.verify(`random-${i}`));
    await Bun.sleep(0);
    lookups = 0;
    expect((await auth.verify("good")).ok).toBe(true);
    // Those that ran already, and at most one that took a slot before it.
    expect(lookups).toBeLessThanOrEqual(3 * MAX_CONCURRENT_LOOKUPS);
    await Promise.all(flood);
  });

  it("lets a bounded number of unknown tokens wait, and works again after", async () => {
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const auth = createIngestAuthenticator({
      lookup: async () => {
        await gate;
        return null;
      },
      cache: memoryCache(),
      hashToken: (token) => token,
    });
    const fitting = MAX_CONCURRENT_LOOKUPS + MAX_WAITING_LOOKUPS;
    const results = Promise.allSettled(
      Array.from({ length: fitting + 25 }, (_, i) => auth.verify(`random-${i}`)),
    );
    await Bun.sleep(5);
    open();
    const refused = (await results).filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(25);
    expect(refused.every((r) => r.reason instanceof TooManyLookupsError)).toBe(true);
    // Not remembered as unknown: the token was never checked.
    expect(await auth.verify(`random-${fitting + 1}`)).toEqual({ ok: false, reason: "unknown" });
  });
});
