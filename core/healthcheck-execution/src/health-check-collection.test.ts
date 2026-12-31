import { describe, expect, test, mock, spyOn } from "bun:test";
import { z } from "zod";

import { configString } from "@checkstack/common";
import { allowedHostsConfig } from "@checkstack/healthcheck-backend-api";
import {
  buildTemplateContext,
  runHealthCheckCollection,
  type CollectorOutcome,
  type HealthCheckCollectionHooks,
} from "./health-check-collection";
import type {
  CollectorRunContext,
  RegisteredCollector,
  HealthCheckStrategy,
} from "@checkstack/healthcheck-backend-api";

const silentLogger = {
  debug: mock(),
  info: mock(),
  warn: mock(),
  error: mock(),
} as never;

const runContext: CollectorRunContext = {
  check: { id: "cfg-1", name: "API health", intervalSeconds: 60 },
  system: { id: "sys-1", name: "API", metadata: { region: "eu-west-1" } },
  environment: {
    id: "env-prod",
    name: "Production",
    fields: { baseUrl: "https://prod.example.com" },
  },
};

/** A strategy whose config has a templatable `url` field. Records what it was
 * asked to connect with, so a test can assert the rendered value. */
function makeStrategy(
  schema: z.ZodType = z.object({ url: configString({ "x-templatable": true }) }),
): {
  strategy: HealthCheckStrategy;
  connectedWith: { value?: unknown };
  closed: { count: number };
} {
  const connectedWith: { value?: unknown } = {};
  const closed = { count: 0 };
  const strategy = {
    id: "http",
    config: { schema },
    createClient: mock(async ({ config }: { config: unknown }) => {
      connectedWith.value = config;
      return {
        client: { kind: "fake-client" },
        close: async () => {
          closed.count += 1;
        },
      };
    }),
  } as unknown as HealthCheckStrategy;
  return { strategy, connectedWith, closed };
}

/** A collector whose config has a templatable `path` field. Records the config
 * it received so a test can assert templating happened before execute. */
function makeCollector(props?: {
  schema?: z.ZodType;
  execute?: (params: {
    config: unknown;
    secretEnv?: Record<string, string>;
  }) => Promise<{ result: Record<string, unknown>; error?: string }>;
}): { registered: RegisteredCollector; executedWith: { config?: unknown; secretEnv?: Record<string, string> } } {
  const executedWith: { config?: unknown; secretEnv?: Record<string, string> } = {};
  const registered = {
    qualifiedId: "http.probe",
    ownerPlugin: { pluginId: "http" },
    collector: {
      id: "probe",
      config: {
        schema:
          props?.schema ??
          z.object({ path: configString({ "x-templatable": true }) }),
      },
      result: { schema: z.object({}) },
      execute: mock(
        async (params: {
          config: unknown;
          secretEnv?: Record<string, string>;
        }) => {
          executedWith.config = params.config;
          executedWith.secretEnv = params.secretEnv;
          if (props?.execute) return props.execute(params);
          return { result: { ok: true } };
        },
      ),
    },
  } as unknown as RegisteredCollector;
  return { registered, executedWith };
}

interface Entry {
  collectorId: string;
  storageKey: string;
  config: Record<string, unknown>;
}

/** Passthrough hooks: raw config, raw result - the satellite's shape. */
function passthroughHooks(
  registered: RegisteredCollector,
  overrides?: Partial<HealthCheckCollectionHooks<Entry>>,
): HealthCheckCollectionHooks<Entry> {
  return {
    getCollector: () => registered,
    prepareCollectorConfig: async (e) => e.config,
    mapResult: ({ entry, collectorResult }): CollectorOutcome => ({
      storageKey: entry.storageKey,
      success: !collectorResult.error,
      error: collectorResult.error,
      storedResult: {
        ...(collectorResult.result as Record<string, unknown>),
      },
    }),
    mapError: ({ entry, error }): CollectorOutcome => ({
      storageKey: entry.storageKey,
      success: false,
      error: String(error),
      storedResult: { error: String(error) },
    }),
    ...overrides,
  };
}

describe("the order items start in", () => {
  test("is the order of the check, however long preparing one takes; a failed preparation is that item's own", async () => {
    const started: unknown[] = [];
    const { registered } = makeCollector({
      schema: z.object({ path: z.string() }),
      execute: async ({ config }) => {
        started.push(config);
        return { result: {} };
      },
    });
    const outcome = await runHealthCheckCollection({
      strategy: makeStrategy(z.object({})).strategy,
      strategyConfig: {},
      collectors: ["slow", "broken", "fast"].map((path) => ({ collectorId: "probe", storageKey: path, config: { path } })),
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered, {
        prepareCollectorConfig: async ({ config }) => {
          if (config.path === "slow") await Bun.sleep(20);
          if (config.path === "broken") throw new Error("no secret");
          return config;
        },
      }),
    });
    expect(started).toEqual([{ path: "slow" }, { path: "fast" }]);
    expect(Object.keys(outcome.collectorResults)).toEqual(["slow", "broken", "fast"]);
    expect(outcome.errorMessage).toContain("no secret");
  });
});

describe("a problem the strategy finds with its connection", () => {
  const run = async (collectors: Entry[]) => {
    const { strategy } = makeStrategy(z.object({}));
    const createClient = strategy.createClient.bind(strategy);
    strategy.createClient = async (params) => ({
      ...(await createClient(params)),
      connectionProblem: "The certificate has expired",
    });
    return runHealthCheckCollection({
      strategy,
      strategyConfig: {},
      collectors,
      runContext,
      pluginId: "tls",
      logger: silentLogger,
      hooks: passthroughHooks(makeCollector().registered),
    });
  };

  test("fails a check without items, as a completed run", async () => {
    expect(await run([])).toMatchObject({
      connected: true,
      aborted: false,
      hasCollectorError: true,
      verdict: "unhealthy",
      errorMessage: "The certificate has expired",
    });
  });

  test("is left to the items when there are any", async () => {
    expect((await run([{ collectorId: "probe", storageKey: "a", config: { path: "/" } }])).verdict).toBe("healthy");
  });
});

describe("buildTemplateContext", () => {
  test("exposes environment fields, check, and system (with metadata)", () => {
    expect(buildTemplateContext(runContext)).toEqual({
      environment: { baseUrl: "https://prod.example.com" },
      check: runContext.check,
      system: runContext.system,
    });
  });

  test("an env-less run gets an empty environment map, not undefined", () => {
    const ctx = buildTemplateContext({
      check: runContext.check,
      system: { id: "s", name: "s" },
    });
    expect(ctx.environment).toEqual({});
  });
});

describe("registerSecretValue (values a collector learns during the run)", () => {
  test("hands the caller's masker to the collector, so an extracted value joins the run's secrets", async () => {
    const { strategy } = makeStrategy();
    const learned = new Set<string>();
    const registered = {
      qualifiedId: "http.probe",
      ownerPlugin: { pluginId: "http" },
      collector: {
        id: "probe",
        config: { schema: z.object({ path: configString({}) }) },
        result: { schema: z.object({}) },
        execute: async ({ registerSecretValue }: { registerSecretValue?: (value: string) => void }) => {
          registerSecretValue?.("token-from-a-response");
          return { result: { ok: true } };
        },
      },
    } as unknown as RegisteredCollector;

    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered, {
        registerSecretValue: (value) => learned.add(value),
      }),
    });
    expect([...learned]).toEqual(["token-from-a-response"]);
  });

  test("a caller without a masker passes nothing (the collector must mask at the source)", async () => {
    const { strategy } = makeStrategy();
    let received: unknown = "unset";
    const registered = {
      qualifiedId: "http.probe",
      ownerPlugin: { pluginId: "http" },
      collector: {
        id: "probe",
        config: { schema: z.object({}) },
        result: { schema: z.object({}) },
        execute: async (params: { registerSecretValue?: unknown }) => {
          received = params.registerSecretValue;
          return { result: {} };
        },
      },
    } as unknown as RegisteredCollector;
    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: {} }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });
    expect(received).toBeUndefined();
  });
});

describe("runHealthCheckCollection", () => {
  test("renders {{ environment.* }} in the STRATEGY config before connecting", async () => {
    const { strategy, connectedWith } = makeStrategy();
    const { registered } = makeCollector();

    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "{{ environment.baseUrl }}/health" },
      collectors: [],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(connectedWith.value).toEqual({
      url: "https://prod.example.com/health",
    });
  });

  test("renders {{ system.metadata.* }} in the COLLECTOR config before execute (the reported bug)", async () => {
    const { strategy } = makeStrategy();
    const { registered, executedWith } = makeCollector();

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [
        { collectorId: "http.probe", storageKey: "c1", config: { path: "/{{ system.metadata.region }}" } },
      ],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    // The custom-field template resolved instead of reaching the collector raw.
    expect(executedWith.config).toEqual({ path: "/eu-west-1" });
    expect(outcome.hasCollectorError).toBe(false);
    expect(outcome.collectorResults.c1).toEqual({ ok: true });
  });

  test("resolves secrets BEFORE templating and passes secretEnv to the collector", async () => {
    const order: string[] = [];
    const { strategy } = makeStrategy();
    const { registered, executedWith } = makeCollector({
      execute: async () => {
        order.push("execute");
        return { result: { ok: true } };
      },
    });

    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered, {
        resolveSecretEnv: async () => {
          order.push("secret");
          return { TOKEN: "s3cr3t" };
        },
        prepareCollectorConfig: async (e) => {
          order.push("prepare");
          return e.config;
        },
      }),
    });

    expect(order).toEqual(["secret", "prepare", "execute"]);
    expect(executedWith.secretEnv).toEqual({ TOKEN: "s3cr3t" });
  });

  test("a failing collector marks the run failed and surfaces its error", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector({
      execute: async () => ({ result: {}, error: "boom" }),
    });

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.errorMessage).toBe("boom");
  });

  test("a thrown collector is routed through mapError, not fatal to the run", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector({
      execute: async () => {
        throw new Error("kaboom");
      },
    });

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.connected).toBe(true);
    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.errorMessage).toContain("kaboom");
    expect(outcome.collectorResults.c1).toEqual({ error: "Error: kaboom" });
  });

  test("a collector that is not installed fails the run and says so", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector();

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "gone", config: {} }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered, { getCollector: () => undefined }),
    });

    const message = "Collector http.probe is not installed, so this check cannot run.";
    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.errorMessage).toContain(message);
    expect(outcome.collectorResults.gone).toEqual({ error: expect.stringContaining(message) });
  });

  test("a failed client build reports connected:false and closes nothing", async () => {
    const { strategy, closed } = makeStrategy();
    (strategy.createClient as unknown as ReturnType<typeof mock>).mockImplementationOnce(
      async () => {
        throw new Error("connection refused");
      },
    );
    const { registered } = makeCollector();

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.connected).toBe(false);
    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.errorMessage).toContain("connection refused");
    expect(closed.count).toBe(0);
  });

  test("always closes the client after a successful run", async () => {
    const { strategy, closed } = makeStrategy();
    const { registered } = makeCollector();

    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(closed.count).toBe(1);
  });

  test("times out a hung collector and reports the failure", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector({
      execute: () => new Promise(() => {}), // never resolves
    });

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      timeoutMs: 30,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.errorMessage).toContain("timeout");
    // The client was built before the hang, so it is reported connected.
    expect(outcome.connected).toBe(true);
  });

  test("clears the timeout timer once the work settles (no dangling timer)", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector();
    const clearSpy = spyOn(globalThis, "clearTimeout");
    try {
      const outcome = await runHealthCheckCollection<Entry>({
        strategy,
        strategyConfig: { url: "https://x" },
        collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
        runContext,
        pluginId: "http",
        logger: silentLogger,
        timeoutMs: 60_000,
        hooks: passthroughHooks(registered),
      });
      expect(outcome.hasCollectorError).toBe(false);
      expect(clearSpy).toHaveBeenCalled();
    } finally {
      clearSpy.mockRestore();
    }
  });

  test("passes an AbortSignal to createClient and the collector, and aborts it on timeout", async () => {
    let clientSignal: AbortSignal | undefined;
    let collectorSignal: AbortSignal | undefined;
    const strategy = {
      id: "http",
      config: { schema: z.object({ url: configString({}) }) },
      createClient: mock(async ({ signal }: { signal?: AbortSignal }) => {
        clientSignal = signal;
        return { client: {}, close: async () => {} };
      }),
    } as unknown as HealthCheckStrategy;
    const { registered } = makeCollector();
    (
      registered.collector as unknown as {
        execute: (p: { signal?: AbortSignal }) => Promise<unknown>;
      }
    ).execute = (params) => {
      collectorSignal = params.signal;
      return new Promise(() => {}); // hangs until the timeout fires
    };

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      timeoutMs: 20,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.aborted).toBe(true);
    expect(clientSignal).toBeDefined();
    expect(collectorSignal).toBe(clientSignal);
    expect(clientSignal?.aborted).toBe(true);
  });

  test("does not abort the signal on a successful run", async () => {
    let clientSignal: AbortSignal | undefined;
    const strategy = {
      id: "http",
      config: { schema: z.object({ url: configString({}) }) },
      createClient: async ({ signal }: { signal?: AbortSignal }) => {
        clientSignal = signal;
        return { client: {}, close: async () => {} };
      },
    } as unknown as HealthCheckStrategy;
    const { registered } = makeCollector();

    await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      timeoutMs: 60_000,
      hooks: passthroughHooks(registered),
    });

    expect(clientSignal?.aborted).toBe(false);
  });

  test("flattens a structured collector failure to its message for the hooks", async () => {
    const { strategy } = makeStrategy();
    const { registered } = makeCollector();
    (
      registered.collector as unknown as {
        execute: () => Promise<unknown>;
      }
    ).execute = async () => ({
      result: {},
      error: { message: "TLS handshake failed", kind: "tls", stage: "tls" },
    });

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.hasCollectorError).toBe(true);
    expect(outcome.errorMessage).toBe("TLS handshake failed");
  });

  test("awaits an async close, and never lets a hanging close stall the run", async () => {
    let closeStarted = false;
    const strategy = {
      id: "http",
      config: { schema: z.object({ url: configString({}) }) },
      createClient: async () => ({
        client: {},
        // Never settles: the bounded teardown window must give up on it.
        close: () => {
          closeStarted = true;
          return new Promise<void>(() => {});
        },
      }),
    } as unknown as HealthCheckStrategy;
    const { registered } = makeCollector();

    const startedAt = Date.now();
    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [{ collectorId: "http.probe", storageKey: "c1", config: { path: "/x" } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      closeTimeoutMs: 30,
      hooks: passthroughHooks(registered),
    });

    expect(closeStarted).toBe(true);
    expect(outcome.aborted).toBe(false);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    // The wait on the hung close is not part of the run's latency.
    expect(outcome.latencyMs).toBeLessThan(30);
  });

  test("closes a client whose build completes AFTER the timeout fired", async () => {
    let closed = 0;
    let finishBuild: (() => void) | undefined;
    const strategy = {
      id: "http",
      config: { schema: z.object({ url: configString({}) }) },
      createClient: () =>
        new Promise((resolve) => {
          finishBuild = () =>
            resolve({
              client: {},
              close: async () => {
                closed += 1;
              },
            });
        }),
    } as unknown as HealthCheckStrategy;
    const { registered } = makeCollector();

    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { url: "https://x" },
      collectors: [],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      timeoutMs: 20,
      hooks: passthroughHooks(registered),
    });

    expect(outcome.aborted).toBe(true);
    expect(outcome.connected).toBe(false);
    expect(closed).toBe(0);
    finishBuild?.();
    await new Promise((r) => setTimeout(r, 5));
    expect(closed).toBe(1);
  });
});

describe("allowed hosts", () => {
  const destination = () =>
    configString({ "x-templatable": true, "x-destination": true });
  const run = async (props: {
    host: string;
    url: string;
    allowedHosts?: string[];
  }) => {
    const { strategy, connectedWith } = makeStrategy(
      z.object({ host: destination(), ...allowedHostsConfig }),
    );
    const { registered, executedWith } = makeCollector({
      schema: z.object({ url: destination() }),
    });
    const outcome = await runHealthCheckCollection<Entry>({
      strategy,
      strategyConfig: { host: props.host, allowedHosts: props.allowedHosts },
      collectors: [{ collectorId: "http.probe", storageKey: "k", config: { url: props.url } }],
      runContext,
      pluginId: "http",
      logger: silentLogger,
      hooks: passthroughHooks(registered),
    });
    return { outcome, connectedWith, executedWith };
  };
  const templated = "{{ environment.baseUrl }}";

  test("lets the rendered address through when its host is listed", async () => {
    for (const allowedHosts of [undefined, ["*.example.com"]]) {
      const { outcome, executedWith } = await run({
        host: templated,
        url: `${templated}/health`,
        allowedHosts,
      });
      expect(outcome.verdict).toBe("healthy");
      expect(executedWith.config).toEqual({ url: "https://prod.example.com/health" });
    }
  });

  test("never connects when a field sends the check to another host", async () => {
    const { outcome, connectedWith } = await run({
      host: templated,
      url: "https://api.example.org",
      allowedHosts: ["api.example.org"],
    });
    expect(outcome).toMatchObject({ aborted: true, verdict: "unhealthy" });
    expect(outcome.errorMessage).toContain('"prod.example.com" is not one of the allowed hosts');
    expect(connectedWith.value).toBeUndefined();
  });

  test("never executes a collector whose own address is not listed", async () => {
    const { outcome, executedWith } = await run({
      host: "api.example.org",
      url: templated,
      allowedHosts: ["api.example.org"],
    });
    expect(outcome.verdict).toBe("unhealthy");
    expect(executedWith.config).toBeUndefined();
  });
});
