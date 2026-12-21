import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { secret, Versioned, type Logger } from "@checkstack/backend-api";
import {
  type CollectorRegistry,
  type HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import { createFakeRateLimiter } from "@checkstack/test-utils-backend";
import { defineCollectorResult } from "@checkstack/common";
import {
  healthResultNumber,
  healthResultString,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";
import type { ResultMessage } from "@checkstack/satellite-common";
import {
  createTestNowRateLimiter,
  rateLimitKeyOf,
  runTestNow,
  TestNowRequestError,
  TEST_NOW_LIMIT_PER_WINDOW,
  TEST_NOW_WINDOW_MS,
  type TestNowDeps,
  applyUpToStep,
} from "./test-now";

describe("createTestNowRateLimiter", () => {
  it(`allows ${TEST_NOW_LIMIT_PER_WINDOW} tests per window, then refuses with a retry hint`, async () => {
    let clock = 1000;
    const limiter = createTestNowRateLimiter({
      rateLimiter: createFakeRateLimiter({ now: () => clock }),
    });
    for (let i = 0; i < TEST_NOW_LIMIT_PER_WINDOW; i++) {
      clock = 1000 + i;
      expect((await limiter.take({ key: "user:a" })).allowed).toBe(true);
    }
    clock = 11_000;
    const refused = await limiter.take({ key: "user:a" });
    expect(refused).toEqual({ allowed: false, retryAfterMs: 1000 + TEST_NOW_WINDOW_MS - 11_000 });
    // Another caller has its own window.
    expect((await limiter.take({ key: "user:b" })).allowed).toBe(true);
    // A new window resets the count.
    clock = 1000 + TEST_NOW_WINDOW_MS;
    expect((await limiter.take({ key: "user:a" })).allowed).toBe(true);
  });

  it("a concurrent burst is capped exactly at the limit", async () => {
    const limiter = createTestNowRateLimiter({
      rateLimiter: createFakeRateLimiter(),
    });
    const verdicts = await Promise.all(
      Array.from({ length: TEST_NOW_LIMIT_PER_WINDOW * 3 }, () =>
        limiter.take({ key: "user:a" }),
      ),
    );
    expect(verdicts.filter((v) => v.allowed)).toHaveLength(TEST_NOW_LIMIT_PER_WINDOW);
  });

  it("takes through the platform limiter with its own key, limit and window", async () => {
    const take = mock(async () => ({ allowed: true as const }));
    const limiter = createTestNowRateLimiter({ rateLimiter: { take } });
    await limiter.take({ key: "user:a" });
    expect(take).toHaveBeenCalledWith({
      key: "test-now:user:a",
      max: TEST_NOW_LIMIT_PER_WINDOW,
      windowMs: TEST_NOW_WINDOW_MS,
    });
  });

  it("fails closed when the limiter's storage fails", async () => {
    const limiter = createTestNowRateLimiter({
      rateLimiter: {
        take: async () => {
          throw new Error("database down");
        },
      },
    });
    await expect(limiter.take({ key: "user:a" })).rejects.toThrow("database down");
  });

  it("keys a service and a user apart", () => {
    expect(rateLimitKeyOf({ type: "user", id: "u1" })).toBe("user:u1");
    expect(rateLimitKeyOf({ type: "service", pluginId: "ai" })).toBe("service:ai");
    expect(rateLimitKeyOf(undefined)).toBe("anonymous");
  });
});

// ─── runTestNow ──────────────────────────────────────────────────────────────

const resultSchema = z.object({
  statusCode: healthResultNumber({ "x-chart-type": "counter", "x-anomaly-enabled": false }),
  body: healthResultString({ "x-ephemeral": true }),
});

const logger = {
  debug: mock(() => {}),
  info: mock(() => {}),
  warn: mock(() => {}),
  error: mock(() => {}),
} as unknown as Logger;

function buildDeps({
  execute = async () => ({ result: { statusCode: 200, body: "hello" } }),
  createClient = async () => ({ client: { exec: async () => ({}) }, close: async () => {} }),
  extra = {},
}: {
  execute?: (args: { config: Record<string, unknown> }) => Promise<unknown>;
  createClient?: () => Promise<unknown>;
  extra?: Partial<TestNowDeps>;
} = {}): TestNowDeps {
  const strategy = {
    id: "http",
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z.number().default(5000),
        token: secret({ id: "token" }).optional(),
      }),
    }),
    createClient: mock(createClient),
  };
  const collector = {
    id: "request",
    label: "HTTP request",
    instanceNoun: { singular: "request", plural: "requests" },
    config: new Versioned({ version: 1, schema: z.object({ path: z.string().optional() }) }),
    result: new Versioned({ version: 1, schema: resultSchema }),
    resultContract: defineCollectorResult({
      schema: resultSchema,
      assertable: {
        statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
        body: { label: "Response body", symptom: "had an unexpected value", kind: "string" },
      },
    }),
    execute: mock(execute),
    mergeResult: mock(() => ({})),
  };
  return {
    registry: { getStrategy: mock(() => strategy) } as unknown as HealthCheckRegistry,
    collectorRegistry: {
      getCollector: mock(() => ({ collector, qualifiedId: "http.request" })),
      getCollectors: mock(() => []),
    } as unknown as CollectorRegistry,
    logger,
    ...extra,
  };
}

const COLLECTORS: CollectorConfigEntry[] = [
  {
    id: "entry-1",
    collectorId: "http.request",
    config: {},
    assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
  },
];

describe("runTestNow (core)", () => {
  it("returns a passed envelope with the rule, the collector section and the raw body", async () => {
    const envelope = await runTestNow({
      draft: { strategyId: "http", config: {}, collectors: COLLECTORS },
      deps: buildDeps(),
    });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.location).toEqual({ label: "Local" });
    expect(envelope.rules).toHaveLength(1);
    expect(envelope.rules?.[0]).toMatchObject({
      field: "statusCode",
      state: "pass",
      label: "Status code",
      itemLabel: "HTTP request",
    });
    const body = envelope.sections.find((section) => section.kind === "body");
    expect(body).toMatchObject({ kind: "body", text: "hello" });
    expect(envelope.assertable?.map((field) => field.field)).toContain("statusCode");
  });

  it("a failing rule fails the envelope and names the deciding rule", async () => {
    const envelope = await runTestNow({
      draft: { strategyId: "http", config: {}, collectors: COLLECTORS },
      deps: buildDeps({
        execute: async () => ({ result: { statusCode: 503, body: "down" } }),
      }),
    });
    expect(envelope.verdict).toBe("failed");
    expect(envelope.rules?.[0]?.state).toBe("fail");
    expect(envelope.decidedBy?.length).toBeGreaterThan(0);
  });

  // Regression (final UX critique H1): a script returning `success: false`
  // (the collector's `error`) must reach Test now as a failed item, graded
  // exactly like the scheduled run.
  it("an item that could not complete fails the envelope with its own why", async () => {
    const envelope = await runTestNow({
      draft: { strategyId: "http", config: {}, collectors: COLLECTORS },
      deps: buildDeps({
        execute: async () => ({ result: { statusCode: 200, body: "x" }, error: "queue depth 42" }),
      }),
    });
    expect(envelope.verdict).toBe("failed");
    expect(envelope.itemErrors).toEqual([
      { itemId: "entry-1", itemLabel: "HTTP request", message: "queue depth 42" },
    ]);
    // Rules of an item that did not complete are not graded.
    expect(envelope.rules ?? []).toEqual([]);
  });

  it("a transport failure is a transportFailure envelope with its stage, rules not run", async () => {
    const envelope = await runTestNow({
      draft: { strategyId: "http", config: {}, collectors: COLLECTORS },
      deps: buildDeps({
        createClient: async () => {
          throw Object.assign(new Error("getaddrinfo ENOTFOUND example.invalid"), {
            code: "ENOTFOUND",
          });
        },
      }),
    });
    expect(envelope.verdict).toBe("transportFailure");
    expect(envelope.stage?.steps.find((step) => step.status === "failed")?.id).toBe("dns");
    expect(envelope.stage?.rawError).toContain("ENOTFOUND");
    expect(envelope.rules ?? []).toEqual([]);
  });

  it("masks resolved secrets out of the output", async () => {
    const envelope = await runTestNow({
      draft: { strategyId: "http", config: { token: "s3cr3t-token" }, collectors: COLLECTORS },
      deps: buildDeps({
        execute: async () => ({ result: { statusCode: 200, body: "echo s3cr3t-token" } }),
        extra: {
          secrets: {
            internalSecrets: {
              get: async () => undefined,
              set: async () => {},
              delete: async () => {},
            },
            secretResolver: { resolveForRun: async () => ({ env: {} }) },
          } as unknown as TestNowDeps["secrets"],
        },
      }),
    });
    expect(JSON.stringify(envelope)).not.toContain("s3cr3t-token");
  });
});

describe("runTestNow (satellite)", () => {
  const rawReply: ResultMessage = {
    type: "result",
    configId: "draft",
    systemId: "",
    status: "healthy",
    latencyMs: 12,
    executedAt: new Date().toISOString(),
    result: {
      status: "healthy",
      latencyMs: 12,
      message: "ok",
      metadata: {
        connected: true,
        collectors: {
          "entry-1": { _collectorId: "http.request", statusCode: 500, body: "boom" },
        },
      },
    },
  };

  it("grades the satellite's raw result against the DRAFT rules", async () => {
    const runOnSatellite = mock(async () => rawReply);
    const envelope = await runTestNow({
      draft: {
        strategyId: "http",
        config: {},
        collectors: COLLECTORS,
        satelliteId: "sat-1",
      },
      deps: buildDeps({
        extra: { runOnSatellite, getOnlineSatelliteIds: async () => ["sat-1"] },
      }),
    });
    expect(runOnSatellite).toHaveBeenCalledTimes(1);
    expect(envelope.verdict).toBe("failed");
    expect(envelope.location).toEqual({ id: "sat-1", label: "Satellite sat-1" });
    // The raw body the satellite sent is shown, not stored.
    expect(envelope.sections.some((section) => section.kind === "body")).toBe(true);
  });

  it("says clearly when the satellite is offline", async () => {
    const runOnSatellite = mock(async () => rawReply);
    await expect(
      runTestNow({
        draft: { strategyId: "http", config: {}, collectors: COLLECTORS, satelliteId: "sat-9" },
        deps: buildDeps({
          extra: { runOnSatellite, getOnlineSatelliteIds: async () => ["sat-1"] },
        }),
      }),
    ).rejects.toThrow(TestNowRequestError);
    expect(runOnSatellite).not.toHaveBeenCalled();
  });

  it("turns a satellite timeout into a clear request error", async () => {
    await expect(
      runTestNow({
        draft: { strategyId: "http", config: {}, collectors: COLLECTORS, satelliteId: "sat-1" },
        deps: buildDeps({
          extra: {
            runOnSatellite: async () => {
              throw new Error("Satellite sat-1 did not answer the test run within 75s.");
            },
            getOnlineSatelliteIds: async () => ["sat-1"],
          },
        }),
      }),
    ).rejects.toThrow("did not answer");
  });
});

describe("applyUpToStep", () => {
  const entries = [
    { id: "flow-1", collectorId: "healthcheck-http.flow", config: { steps: ["a", "b", "c"] } },
    { id: "other", collectorId: "healthcheck-http.request", config: { url: "x" } },
  ];
  const registry = {
    getCollector: (id: string) =>
      id === "healthcheck-http.flow"
        ? {
            collector: {
              limitToStep: ({ config, stepId }: { config: { steps: string[] }; stepId: string }) => ({
                steps: config.steps.slice(0, config.steps.indexOf(stepId) + 1),
              }),
            },
          }
        : { collector: {} },
  } as unknown as Parameters<typeof applyUpToStep>[0]["collectorRegistry"];

  it("cuts only the named multi-step entry", () => {
    const cut = applyUpToStep({
      collectors: entries,
      upToStep: { collectorEntryId: "flow-1", stepId: "b" },
      collectorRegistry: registry,
    });
    expect(cut[0]?.config).toEqual({ steps: ["a", "b"] });
    expect(cut[1]).toBe(entries[1]);
    // The draft itself is never mutated.
    expect(entries[0]?.config).toEqual({ steps: ["a", "b", "c"] });
  });

  it("is a no-op without upToStep or for a collector that cannot be cut", () => {
    expect(
      applyUpToStep({ collectors: entries, upToStep: undefined, collectorRegistry: registry }),
    ).toBe(entries);
    const untouched = applyUpToStep({
      collectors: entries,
      upToStep: { collectorEntryId: "other", stepId: "x" },
      collectorRegistry: registry,
    });
    expect(untouched[1]).toBe(entries[1]);
  });
});

describe("runTestNow (push check)", () => {
  const RECEIVED_AT = new Date("2025-01-01T10:00:00.000Z");

  /** The shared deps with a strategy that is push and exposes `lastObservation`. */
  function pushDeps({
    last,
  }: {
    last: { observation: unknown; receivedAt: Date } | undefined;
  }) {
    const base = buildDeps();
    const createClient = mock(async () => ({ client: { exec: async () => ({}) }, close: async () => {} }));
    const strategy = {
      id: "push",
      capabilities: { execution: "push" },
      config: new Versioned({ version: 1, schema: z.object({ timeout: z.number().default(5000) }) }),
      createClient,
      createObservationClient: (observation: unknown) => ({
        client: { exec: async () => observation },
        close: async () => {},
      }),
      loadLastObservation: mock(async () => last),
    };
    const collector = base.collectorRegistry.getCollector("http.request")?.collector;
    return {
      strategy,
      deps: {
        ...base,
        registry: { getStrategy: () => strategy } as unknown as HealthCheckRegistry,
        // The stand-in collector echoes whatever its client returns.
        collectorRegistry: {
          getCollector: () => ({
            qualifiedId: "http.request",
            collector: {
              ...collector,
              execute: async ({ client }: { client: { exec: () => Promise<unknown> } }) => ({
                result: await client.exec(),
              }),
            },
          }),
          getCollectors: () => [],
        } as unknown as CollectorRegistry,
      } satisfies TestNowDeps,
    };
  }

  const draft = {
    strategyId: "push",
    config: {},
    collectors: COLLECTORS,
    existingConfigurationId: "cfg-1",
    system: { id: "sys-1", name: "Billing", metadata: {} },
  };

  it("grades the LAST ping instead of probing, stamped at when it arrived", async () => {
    const { strategy, deps } = pushDeps({
      last: { observation: { statusCode: 200, body: "last ping" }, receivedAt: RECEIVED_AT },
    });
    const envelope = await runTestNow({ draft, deps });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.at).toBe(RECEIVED_AT.toISOString());
    expect(strategy.createClient).not.toHaveBeenCalled();
    expect(strategy.loadLastObservation).toHaveBeenCalledWith({
      configurationId: "cfg-1",
      systemId: "sys-1",
      environmentId: null,
    });
  });

  it("a failing last ping fails the envelope through the same rules", async () => {
    const { deps } = pushDeps({
      last: { observation: { statusCode: 500, body: "x" }, receivedAt: RECEIVED_AT },
    });
    expect((await runTestNow({ draft, deps })).verdict).toBe("failed");
  });

  it("says so when no ping has arrived yet", async () => {
    const { deps } = pushDeps({ last: undefined });
    await expect(runTestNow({ draft, deps })).rejects.toThrow("No ping has arrived for this system yet");
  });

  it("needs a saved check and a system, and refuses a satellite location", async () => {
    const { deps } = pushDeps({ last: undefined });
    await expect(
      runTestNow({ draft: { ...draft, existingConfigurationId: undefined }, deps }),
    ).rejects.toThrow("Save the check and pick the system");
    await expect(
      runTestNow({ draft: { ...draft, satelliteId: "sat-1" }, deps }),
    ).rejects.toThrow("cannot run on satellites");
    await expect(runTestNow({ draft: { ...draft, satelliteId: "sat-1" }, deps })).rejects.toBeInstanceOf(
      TestNowRequestError,
    );
  });
});
