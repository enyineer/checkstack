import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import type { CacheProvider } from "@checkstack/cache-api";
import type {
  ResultMessage,
  TestRunMessage,
} from "@checkstack/satellite-common";
import {
  createSatelliteTestRunRouter,
  platformSealer,
  SatelliteTestRunError,
  SatelliteTestRunTimeoutError,
} from "./test-run-router";

/**
 * Cross-pod routing for "Test now" on a satellite: the requesting pod and the
 * pod that holds the satellite's socket only share the cache and a broadcast
 * hook. Two router instances over ONE cache model two pods.
 */

function sharedCache(): CacheProvider & { keys: () => string[] } {
  const store = new Map<string, unknown>();
  return {
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }: { key: string; value: unknown; ttlMs?: number }) => {
      store.set(key, value);
    },
    delete: async ({ key }: { key: string }) => {
      store.delete(key);
    },
    deleteByPrefix: async () => 0,
    has: async ({ key }: { key: string }) => store.has(key),
    keys: () => [...store.keys()],
  } as CacheProvider & { keys: () => string[] };
}

const assignment = {
  configId: "draft",
  systemId: "",
  strategyId: "http",
  config: { token: "resolved-secret" },
  intervalSeconds: 60,
};

const raw: ResultMessage = {
  type: "result",
  configId: "draft",
  systemId: "",
  status: "healthy",
  latencyMs: 3,
  executedAt: "2026-12-11T00:00:00.000Z",
};

/** Two pods over one shared cache; pod B holds `sat-1`'s socket. */
function twoPods({ answer }: { answer?: (message: TestRunMessage) => unknown }) {
  const cache = sharedCache();
  const sent: TestRunMessage[] = [];
  const hookPayloads: unknown[] = [];
  let podB: ReturnType<typeof createSatelliteTestRunRouter>;

  const deliverEverywhere = async (input: {
    correlationId: string;
    satelliteId: string;
  }) => {
    hookPayloads.push(input);
    // Broadcast: every pod gets the hook. Pod A holds no socket.
    await podA.deliver({
      ...input,
      isConnectedHere: () => false,
      send: () => {
        throw new Error("pod A must not send");
      },
    });
    await podB.deliver({
      ...input,
      isConnectedHere: (id) => id === "sat-1",
      send: (satelliteId, message) => {
        sent.push(message);
        if (answer) {
          void podB.complete({
            satelliteId,
            message: answer(message) as never,
          });
        }
      },
    });
  };

  const podA = createSatelliteTestRunRouter({
    cache,
    emitRequest: deliverEverywhere,
    sleep: async () => {},
    pollIntervalMs: 1,
  });
  podB = createSatelliteTestRunRouter({
    cache,
    emitRequest: deliverEverywhere,
    sleep: async () => {},
    pollIntervalMs: 1,
  });
  return { podA, podB, cache, sent, hookPayloads };
}

const TEST_KEY = "ab".repeat(32);
let originalKey: string | undefined;
beforeAll(() => {
  originalKey = process.env.ENCRYPTION_MASTER_KEY;
  process.env.ENCRYPTION_MASTER_KEY = TEST_KEY;
});
afterAll(() => {
  if (originalKey === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
  else process.env.ENCRYPTION_MASTER_KEY = originalKey;
});

describe("satellite test-run routing", () => {
  it("never puts a resolved secret in clear in the shared cache (request or echoed result)", async () => {
    const written: unknown[] = [];
    const { podA, cache } = twoPods({
      answer: (message) => ({
        type: "test_result",
        correlationId: message.correlationId,
        // The target echoed the secret back; the core masks it only later.
        result: { ...raw, message: "echo resolved-secret" },
      }),
    });
    const originalSet = cache.set.bind(cache);
    cache.set = async (args) => {
      written.push(args.value);
      return originalSet(args);
    };
    await podA.request({
      satelliteId: "sat-1",
      message: {
        assignment,
        environment: null,
        runSecrets: { e1: { API_TOKEN: "resolved-secret" } },
      },
      timeoutMs: 5000,
    });
    expect(written.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(written)).not.toContain("resolved-secret");
  });

  it("refuses a cached request that is not sealed with the platform key", async () => {
    const cache = sharedCache();
    const router = createSatelliteTestRunRouter({ cache, emitRequest: async () => {} });
    await cache.set({ key: "test-run:req:c-1", value: {
      satelliteId: "sat-1",
      sealed: "not-ciphertext",
    } });
    const send = mock(() => {});
    expect(
      await router.deliver({
        correlationId: "c-1",
        satelliteId: "sat-1",
        isConnectedHere: () => true,
        send,
      }),
    ).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("routes the test to the pod holding the socket and returns the satellite's answer", async () => {
    const { podA, sent, hookPayloads, cache } = twoPods({
      answer: (message) => ({
        type: "test_result",
        correlationId: message.correlationId,
        result: raw,
      }),
    });
    const result = await podA.request({
      satelliteId: "sat-1",
      message: { assignment, environment: null },
      timeoutMs: 5000,
    });
    expect(result).toEqual(raw);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.assignment).toEqual(assignment);
    // The hook (event bus) carries ids only, never the message or a secret.
    expect(JSON.stringify(hookPayloads)).not.toContain("resolved-secret");
    // Nothing is left in the shared cache.
    expect(cache.keys()).toEqual([]);
  });

  it("an error answer becomes a SatelliteTestRunError", async () => {
    const { podA } = twoPods({
      answer: (message) => ({
        type: "test_result",
        correlationId: message.correlationId,
        error: "This satellite does not know the check type \"http\".",
      }),
    });
    await expect(
      podA.request({
        satelliteId: "sat-1",
        message: { assignment, environment: null },
        timeoutMs: 5000,
      }),
    ).rejects.toBeInstanceOf(SatelliteTestRunError);
  });

  it("times out clearly when no pod holds the satellite", async () => {
    let clock = 0;
    const cache = sharedCache();
    const router = createSatelliteTestRunRouter({
      cache,
      emitRequest: async () => {},
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      pollIntervalMs: 100,
    });
    await expect(
      router.request({
        satelliteId: "sat-9",
        message: { assignment, environment: null },
        timeoutMs: 1000,
      }),
    ).rejects.toBeInstanceOf(SatelliteTestRunTimeoutError);
    expect(cache.keys()).toEqual([]);
  });

  it("accepts a test_result only from the satellite the test was sent to, once", async () => {
    const cache = sharedCache();
    const router = createSatelliteTestRunRouter({ cache, emitRequest: async () => {} });
    await cache.set({ key: "test-run:req:c-1", value: {
      satelliteId: "sat-1",
      sealed: platformSealer.seal({ type: "test_run", correlationId: "c-1", assignment, environment: null }),
    } });
    const send = mock(() => {});
    expect(
      await router.deliver({
        correlationId: "c-1",
        satelliteId: "sat-1",
        isConnectedHere: () => true,
        send,
      }),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    // The request is taken out of the cache: a second hook cannot resend it.
    expect(cache.keys()).toEqual([]);

    const answer = { type: "test_result" as const, correlationId: "c-1", result: raw };
    expect(await router.complete({ satelliteId: "sat-evil", message: answer })).toBe(false);
    expect(await router.complete({ satelliteId: "sat-1", message: answer })).toBe(true);
    expect(cache.keys()).toEqual(["test-run:res:c-1"]);
    // An answer is accepted once.
    expect(await router.complete({ satelliteId: "sat-1", message: answer })).toBe(false);
  });

  it("a pod without the socket ignores the hook and leaves the request for the right pod", async () => {
    const cache = sharedCache();
    const router = createSatelliteTestRunRouter({ cache, emitRequest: mock(async () => {}) });
    await cache.set({ key: "test-run:req:c-1", value: {
      satelliteId: "sat-1",
      sealed: platformSealer.seal({ type: "test_run", correlationId: "c-1", assignment, environment: null }),
    } });
    const send = mock(() => {});
    expect(
      await router.deliver({
        correlationId: "c-1",
        satelliteId: "sat-1",
        isConnectedHere: () => false,
        send,
      }),
    ).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(cache.keys()).toEqual(["test-run:req:c-1"]);
    // A hook naming another satellite than the cached request is ignored too.
    expect(
      await router.deliver({
        correlationId: "c-1",
        satelliteId: "sat-2",
        isConnectedHere: () => true,
        send,
      }),
    ).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
