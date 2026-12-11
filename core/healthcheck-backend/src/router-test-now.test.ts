import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { secret, Versioned } from "@checkstack/backend-api";
import type { CacheProvider } from "@checkstack/cache-api";
import { defineCollectorResult } from "@checkstack/common";
import { healthResultNumber } from "@checkstack/healthcheck-common";
import { internalSecretName } from "@checkstack/secrets-common";
import type {
  InternalSecretsService,
  SecretResolverService,
} from "@checkstack/secrets-backend";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";
import {
  healthcheckSecretMarker,
  healthcheckSecretParts,
} from "./config-secrets";
import { createTestNowRateLimiter, TEST_NOW_LIMIT_PER_WINDOW } from "./test-now";

/**
 * The `testNow` handler: draft validation (every issue at once), the per-user
 * rate limit, stored-secret merging for an edit, and the envelope it returns.
 */

const admin = {
  type: "user" as const,
  id: "admin-1",
  accessRules: ["*"],
  roles: ["admin"],
};

const strategySchema = z.object({
  url: z.string(),
  password: secret({ id: "password" }).optional(),
});
const resultSchema = z.object({
  statusCode: healthResultNumber({ "x-chart-type": "counter", "x-anomaly-enabled": false }),
});

function memoryCache(): CacheProvider {
  const store = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => store.get(key) as T | undefined,
    set: async (key: string, value: unknown) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
    deleteByPrefix: async () => 0,
    has: async (key: string) => store.has(key),
  } as CacheProvider;
}

function build({ storedRow }: { storedRow?: Record<string, unknown> } = {}) {
  const secretsStore = new Map<string, string>();
  const internalSecrets: InternalSecretsService = {
    async set({ parts, value }) {
      secretsStore.set(internalSecretName(...parts), value);
    },
    async get({ parts }) {
      return secretsStore.get(internalSecretName(...parts));
    },
    async delete({ parts }) {
      secretsStore.delete(internalSecretName(...parts));
    },
  };
  const secretResolver = {
    resolveForRun: mock(async () => ({ env: {} })),
  } as unknown as SecretResolverService;

  const seenConfigs: Record<string, unknown>[] = [];
  const strategy = {
    id: "http",
    config: new Versioned({ version: 1, schema: strategySchema }),
    createClient: mock(async (config: Record<string, unknown>) => {
      seenConfigs.push(config);
      return { client: { exec: async () => ({}) }, close: () => {} };
    }),
  };
  const collector = {
    id: "request",
    label: "HTTP request",
    config: new Versioned({ version: 1, schema: z.object({}) }),
    result: new Versioned({ version: 1, schema: resultSchema }),
    resultContract: defineCollectorResult({
      schema: resultSchema,
      assertable: { statusCode: { label: "Status code", kind: "number" } },
    }),
    execute: mock(async () => ({ result: { statusCode: 200 } })),
    mergeResult: mock(() => ({})),
  };
  const registry = {
    getStrategy: mock(() => strategy),
    getStrategiesWithMeta: mock(() => [{ qualifiedId: "http", strategy }]),
    getStrategies: mock(() => [strategy]),
  };
  const collectorRegistry = {
    getCollector: mock(() => ({ collector, qualifiedId: "http.request" })),
    getCollectors: mock(() => [{ collector, qualifiedId: "http.request" }]),
  };

  const rows = storedRow ? [storedRow] : [];
  const rateCache = memoryCache();
  const database = {
    select: () => ({
      from: () => ({ where: () => Promise.resolve(rows) }),
    }),
  };

  const router = createHealthCheckRouter({
    database: database as never,
    registry: registry as never,
    collectorRegistry: collectorRegistry as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache(),
    settings: { get: mock(async () => undefined), set: mock(async () => {}) } as never,
    catalogClient: {
      getSystem: mock(async ({ systemId }: { systemId: string }) =>
        systemId === "sys-1"
          ? { id: "sys-1", name: "Checkout", metadata: { tier: "gold" } }
          : null,
      ),
      resolveSystemEnvironments: mock(async () => []),
    } as never,
    maintenanceClient: {
      hasActiveMaintenance: mock(async () => ({ active: false })),
    } as never,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
    configSecrets: { internalSecrets, secretResolver },
    testNow: {
      rateLimiter: createTestNowRateLimiter({ getCache: () => rateCache }),
      deps: { secrets: { internalSecrets, secretResolver } },
    },
  });
  const context = createMockRpcContext({
    user: admin,
    healthCheckRegistry: registry as never,
    collectorRegistry: collectorRegistry as never,
  });
  return { router, context, internalSecrets, seenConfigs };
}

const DRAFT = {
  strategyId: "http",
  config: { url: "https://example.com" },
  collectors: [
    {
      id: "entry-1",
      collectorId: "http.request",
      config: {},
      assertions: [{ field: "statusCode", operator: "equals" as const, value: 200 }],
    },
  ],
};

describe("testNow", () => {
  it("returns the run as a ResultEnvelope and persists nothing", async () => {
    const { router, context } = build();
    const envelope = await call(router.testNow, DRAFT, { context });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.rules?.[0]).toMatchObject({ field: "statusCode", state: "pass" });
    expect(envelope.sections[0]).toMatchObject({ kind: "value", label: "HTTP request" });
  });

  it("rejects an invalid draft with every issue at once", async () => {
    const { router, context } = build();
    const failure = await call(
      router.testNow,
      {
        strategyId: "http",
        // url missing AND an unknown key: two strategy issues.
        config: { urll: "https://example.com" },
        collectors: [{ id: "entry-1", collectorId: "nope.collector", config: {} }],
      },
      { context },
    ).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "BAD_REQUEST" });
    const issues = (failure as { data: { issues: Array<{ path: unknown[] }> } }).data
      .issues;
    const paths = issues.map((issue) => issue.path.join("."));
    expect(paths).toContain("config.url");
    expect(paths).toContain("collectors.0.collectorId");
  });

  it(`refuses the ${TEST_NOW_LIMIT_PER_WINDOW + 1}th test in a minute with a retry hint`, async () => {
    const { router, context } = build();
    for (let i = 0; i < TEST_NOW_LIMIT_PER_WINDOW; i++) {
      await call(router.testNow, DRAFT, { context });
    }
    const failure = await call(router.testNow, DRAFT, { context }).catch(
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(
      (failure as { data: { retryAfterMs: number } }).data.retryAfterMs,
    ).toBeGreaterThan(0);
  });

  it("merges an edit's stored secret into the run and masks it in the output", async () => {
    const configId = "11111111-1111-4111-8111-111111111111";
    const { router, context, internalSecrets, seenConfigs } = build({
      storedRow: {
        id: configId,
        name: "Checkout",
        strategyId: "http",
        config: {
          url: "https://example.com",
          password: healthcheckSecretMarker("password"),
        },
        collectors: DRAFT.collectors,
        intervalSeconds: 60,
        paused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await internalSecrets.set({
      parts: healthcheckSecretParts({
        configurationId: configId,
        scope: { kind: "strategy" },
        secretId: "password",
      }),
      value: "hunter2-stored",
    });

    // The editor sends the redacted read: the secret field is blank.
    const envelope = await call(
      router.testNow,
      { ...DRAFT, existingConfigurationId: configId },
      { context },
    );
    expect(seenConfigs.at(-1)).toMatchObject({ password: "hunter2-stored" });
    expect(JSON.stringify(envelope)).not.toContain("hunter2-stored");
  });

  it("an unknown system is a not-found, and an environment needs a system", async () => {
    const { router, context } = build();
    await expect(
      call(router.testNow, { ...DRAFT, systemId: "22222222-2222-4222-8222-222222222222" }, { context }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      call(router.testNow, { ...DRAFT, environmentId: "prod" }, { context }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
