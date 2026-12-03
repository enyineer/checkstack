import { describe, expect, it, mock } from "bun:test";
import {
  assertionReplayKey,
  fetchIdpMetadata,
  type MetadataCache,
} from "./helpers";

const now = new Date("2026-06-02T12:00:00.000Z");

const extract = {
  issuer: "https://idp.example.com",
  nameID: "alice@example.com",
  audience: "checkstack",
  conditions: {
    notBefore: "2026-06-02T11:59:00.000Z",
    notOnOrAfter: "2026-06-02T12:30:00.000Z",
  },
  sessionIndex: {
    authnInstant: "2026-06-02T11:59:00.000Z",
    sessionIndex: "_session-1",
  },
  // Response-level fields an attacker can change by re-wrapping:
  response: { id: "_resp-1", inResponseTo: undefined },
  attributes: { email: "alice@example.com" },
};

describe("assertionReplayKey", () => {
  it("is stable for the same assertion re-wrapped in a new Response", () => {
    const a = assertionReplayKey({ extract, now });
    const b = assertionReplayKey({
      extract: { ...extract, response: { id: "_resp-2" } },
      now,
    });
    expect(a?.id).toBeDefined();
    expect(a?.id).toBe(b?.id);
  });

  it("differs for a newly issued assertion", () => {
    const a = assertionReplayKey({ extract, now });
    const b = assertionReplayKey({
      extract: {
        ...extract,
        conditions: {
          notBefore: "2026-06-02T12:04:00.000Z",
          notOnOrAfter: "2026-06-02T12:35:00.000Z",
        },
      },
      now,
    });
    expect(a?.id).not.toBe(b?.id);
  });

  it("expires at the assertion's NotOnOrAfter", () => {
    expect(assertionReplayKey({ extract, now })?.expiresAt.toISOString()).toBe(
      "2026-06-02T12:30:00.000Z",
    );
  });

  it("keeps an already-expired (clock drift) assertion blocked for a few minutes", () => {
    const key = assertionReplayKey({
      extract: {
        ...extract,
        conditions: { notOnOrAfter: "2026-06-02T11:59:59.000Z" },
      },
      now,
    });
    expect(key!.expiresAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it("skips replay detection when nothing distinguishes two issuances", () => {
    expect(
      assertionReplayKey({
        extract: { issuer: "x", nameID: "alice" },
        now,
      }),
    ).toBeUndefined();
  });
});

describe("fetchIdpMetadata", () => {
  const memoryCache = (): MetadataCache & { store: Map<string, unknown> } => {
    const store = new Map<string, unknown>();
    return {
      store,
      get: async <T>(key: string) => store.get(key) as T | undefined,
      set: async <T>(key: string, value: T) => {
        store.set(key, value);
      },
    };
  };

  it("fetches once and serves later calls from the cache", async () => {
    const cache = memoryCache();
    const fetchImpl = mock(async () => new Response("<xml/>"));
    const first = await fetchIdpMetadata({
      url: "https://idp.example.com/md",
      cache,
      fetchImpl,
    });
    const second = await fetchIdpMetadata({
      url: "https://idp.example.com/md",
      cache,
      fetchImpl,
    });
    expect(first).toBe("<xml/>");
    expect(second).toBe("<xml/>");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("passes an abort signal (timeout) to fetch", async () => {
    const fetchImpl = mock(
      async (_url: string, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        return new Response("<xml/>");
      },
    );
    await fetchIdpMetadata({
      url: "https://idp.example.com/md",
      cache: undefined,
      fetchImpl,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("fails (and does not cache) on a non-OK response", async () => {
    const cache = memoryCache();
    await expect(
      fetchIdpMetadata({
        url: "https://idp.example.com/md",
        cache,
        fetchImpl: async () => new Response("nope", { status: 500 }),
      }),
    ).rejects.toThrow("500");
    expect(cache.store.size).toBe(0);
  });

  it("aborts a hanging metadata endpoint", async () => {
    await expect(
      fetchIdpMetadata({
        url: "https://idp.example.com/md",
        cache: undefined,
        timeoutMs: 10,
        fetchImpl: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new Error("aborted")),
            );
          }),
      }),
    ).rejects.toThrow();
  });
});
