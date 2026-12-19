import { describe, it, expect } from "bun:test";
import type { CachedScope } from "@checkstack/cache-utils";
import {
  createIngestAuthenticator,
  createSourceTokenKit,
} from "@checkstack/ingest-utils";
import {
  createPushTokenLookup,
  type PushTokenLookupResult,
  type PushTokenVerifier,
} from "@checkstack/telemetry-backend-api";

const kit = createSourceTokenKit({ prefix: "ckpush_" });

/** A verifier stub returning a fixed lookup result, ignoring the queried hash. */
function fakeVerifier(result: PushTokenLookupResult | null): PushTokenVerifier {
  return {
    lookupPushToken: async () => result,
    recordPushSeen: async () => {},
  };
}

// =============================================================================
// createPushTokenLookup adapter (pure - fake verifier)
// =============================================================================

describe("createPushTokenLookup", () => {
  const sourceTypeId = "metricstream.otlp";

  it("resolves the bound stream id for the signal on the happy path", async () => {
    const lookup = createPushTokenLookup({
      verifier: fakeVerifier({
        sourceId: "src-1",
        bindings: [{ signal: "logs", streamId: "stream-9" }],
        enabled: true,
        revoked: false,
      }),
      sourceTypeId,
      signal: "logs",
    });
    const row = await lookup("hash-abc");
    expect(row).toEqual({
      tokenId: "src-1",
      resourceId: "stream-9",
      tokenHash: "hash-abc",
      revokedAt: null,
    });
  });

  it("returns a revoked row (non-null revokedAt) for a disabled instance", async () => {
    const lookup = createPushTokenLookup({
      verifier: fakeVerifier({
        sourceId: "src-1",
        bindings: [{ signal: "logs", streamId: "stream-9" }],
        enabled: false,
        revoked: true,
      }),
      sourceTypeId,
      signal: "logs",
    });
    const row = await lookup("hash-abc");
    expect(row?.revokedAt).not.toBeNull();
  });

  it("returns a revoked row when the instance has no binding for the signal", async () => {
    const lookup = createPushTokenLookup({
      verifier: fakeVerifier({
        sourceId: "src-1",
        bindings: [{ signal: "metrics", streamId: "m-1" }],
        enabled: true,
        revoked: false,
      }),
      sourceTypeId,
      signal: "logs",
    });
    const row = await lookup("hash-abc");
    // Real token, wrong endpoint signal -> revoked, NOT null (so it is not
    // poisoned into the negative cache).
    expect(row).not.toBeNull();
    expect(row?.revokedAt).not.toBeNull();
  });

  it("returns null for an unknown token (verifier miss)", async () => {
    const lookup = createPushTokenLookup({
      verifier: fakeVerifier(null),
      sourceTypeId,
      signal: "logs",
    });
    expect(await lookup("hash-abc")).toBeNull();
  });
});

// =============================================================================
// The adapter against a REAL IngestAuthenticator
// =============================================================================

/** In-memory CachedScope exposing only the provider the authenticator uses. */
function memoryCache(): CachedScope {
  const store = new Map<string, { value: unknown; expiresAt: number }>();
  const provider = {
    get: async <T>({ key }: { key: string }): Promise<T | undefined> => {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
      }
      return entry.value as T;
    },
    set: async ({
      key,
      value,
      ttlMs,
    }: {
      key: string;
      value: unknown;
      ttlMs?: number;
    }) => {
      store.set(key, {
        value,
        expiresAt:
          ttlMs !== undefined ? Date.now() + ttlMs : Number.POSITIVE_INFINITY,
      });
    },
    delete: async ({ key }: { key: string }) => void store.delete(key),
    deleteByPrefix: async () => 0,
    has: async ({ key }: { key: string }) => store.has(key),
  };
  return { provider } as unknown as CachedScope;
}

describe("push-token lookup through createIngestAuthenticator", () => {
  const sourceTypeId = "metricstream.otlp";

  function authFor(result: PushTokenLookupResult | null) {
    return createIngestAuthenticator({
      lookup: createPushTokenLookup({
        verifier: fakeVerifier(result),
        sourceTypeId,
        signal: "logs",
      }),
      cache: memoryCache(),
      hashToken: kit.hashToken,
    });
  }

  it("verifies a valid token and resolves its bound stream", async () => {
    const token = kit.generateToken({ resourceId: "src-1" }).secret;
    const auth = authFor({
      sourceId: "src-1",
      bindings: [{ signal: "logs", streamId: "stream-9" }],
      enabled: true,
      revoked: false,
    });
    expect(await auth.verify(token)).toEqual({
      ok: true,
      resourceId: "stream-9",
      tokenId: "src-1",
    });
  });

  it("rejects a disabled instance's token as revoked", async () => {
    const token = kit.generateToken({ resourceId: "src-1" }).secret;
    const auth = authFor({
      sourceId: "src-1",
      bindings: [{ signal: "logs", streamId: "stream-9" }],
      enabled: false,
      revoked: true,
    });
    expect(await auth.verify(token)).toEqual({ ok: false, reason: "revoked" });
  });

  it("rejects an unknown token", async () => {
    const token = kit.generateToken({ resourceId: "src-1" }).secret;
    const auth = authFor(null);
    expect(await auth.verify(token)).toEqual({ ok: false, reason: "unknown" });
  });
});
