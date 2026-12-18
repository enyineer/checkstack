import { healthCheckConfigChanges } from "./schema";
import { describe, it, expect, mock } from "bun:test";
import { createHealthCheckRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Router-level tests for the atomic create+assign path and the
 * `notificationPolicy` forwarding regression. They use a capturing DB so the
 * exact insert values reaching the database can be asserted (the bug being
 * guarded was the `associateSystem` handler silently dropping
 * `input.body.notificationPolicy`).
 */

const passthroughCache = createStubHealthCheckCache();

const mockUser = {
  type: "user" as const,
  id: "test-user",
  accessRules: ["*"],
  roles: ["admin"],
};

interface CapturedInsert {
  values: Record<string, unknown>;
}

/**
 * A DB that records every `.values(...)` payload. Supports the chains the
 * service uses: `insert().values().returning()`,
 * `insert().values().onConflictDoUpdate()`, a bare awaited
 * `insert().values()`, and `transaction(fn)` (createAndAssign).
 */
interface CapturingDbOptions {
  /** The stored configuration row `select` resolves (update paths). */
  stored?: Record<string, unknown>;
  /** Records every `tx.execute` (the advisory locks). */
  executed?: unknown[];
  /**
   * Make `transaction` mutually exclusive, like the advisory lock makes two
   * transactions on the same key: the second starts only after the first ends.
   */
  serialize?: boolean;
}

function createCapturingDb(
  captured: CapturedInsert[],
  options: CapturingDbOptions = {},
) {
  const insert = (table: unknown) => ({
    values: (values: Record<string, unknown>) => {
      // The change log (system hub) is asserted in config-change-log.test.ts;
      // these tests count only the configuration / assignment writes.
      if (table !== healthCheckConfigChanges) captured.push({ values });
      return Object.assign(Promise.resolve(undefined), {
        onConflictDoUpdate: () => Promise.resolve(undefined),
        onConflictDoNothing: () => Promise.resolve(undefined),
        returning: () =>
          Promise.resolve([
            {
              id: "cfg-new",
              paused: false,
              createdAt: new Date(),
              updatedAt: new Date(),
              collectors: null,
              ...values,
            },
          ]),
      });
    },
  });
  const rows = options.stored ? [options.stored] : [];
  const emptyWhere = Object.assign(Promise.resolve(rows), {
    where: () =>
      // `.for("update")` row locks inside the assignment transactions.
      Object.assign(Promise.resolve(rows), { for: () => Promise.resolve(rows) }),
  });
  const update = () => ({
    set: (values: Record<string, unknown>) => {
      captured.push({ values });
      return {
        where: () => ({
          returning: () =>
            Promise.resolve([{ ...options.stored, ...values }]),
        }),
      };
    },
  });
  // `serialize` models the advisory lock: the FIRST `tx.execute` of a
  // transaction takes it, and it is held until that transaction ends. A
  // transaction that never takes the lock (the write transactions the service
  // opens on its own connection while the lock is held) is never blocked.
  let lockTail: Promise<unknown> = Promise.resolve();
  const select = () => ({ from: () => emptyWhere });
  return {
    insert,
    update,
    select,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      let releaseLock: (() => void) | undefined;
      const execute = async (query: unknown) => {
        options.executed?.push(query);
        if (options.serialize && !releaseLock) {
          const previous = lockTail;
          const gate = new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          lockTail = previous.then(() => gate);
          await previous;
        }
      };
      try {
        return await fn({ insert, execute, select, update });
      } finally {
        releaseLock?.();
      }
    },
  };
}

interface SignalBroadcast {
  signalId: string;
  payload: Record<string, unknown>;
}

/** A registered strategy that accepts any config (these tests are not about strategy schemas). */
const permissiveStrategy = {
  config: new Versioned({
    version: 1,
    schema: z.record(z.string(), z.unknown()),
  }),
};

function buildRouter(
  captured: CapturedInsert[],
  broadcasts?: SignalBroadcast[],
  collectorRegistry: unknown = { getCollector: mock(() => undefined) },
  dbOptions: CapturingDbOptions = {},
) {
  const signalService = broadcasts
    ? ({
        broadcast: ({
          signal,
          payload,
        }: {
          signal: { id: string };
          payload: Record<string, unknown>;
        }) => {
          broadcasts.push({ signalId: signal.id, payload });
          return Promise.resolve();
        },
      } as never)
    : undefined;
  return createHealthCheckRouter({
    database: createCapturingDb(captured, dbOptions) as never,
    registry: { getStrategy: mock(() => permissiveStrategy) } as never,
    collectorRegistry: collectorRegistry as never,
    signalService,
    getEmitHook: () => undefined,
    cache: passthroughCache,
    settings: {
      get: mock(async () => undefined),
      set: mock(async () => {}),
    } as never,
    catalogClient: { getSystem: mock(async () => null) } as never,
    maintenanceClient: {
      hasActiveMaintenance: mock(async () => ({ active: false })),
    } as never,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
  });
}

const policy = { suppressDeEscalations: true };
const CONFIG_ID = "12345678-1234-4234-8234-123456789012";

describe("associateSystem notificationPolicy forwarding (regression)", () => {
  it("passes the per-assignment notificationPolicy through to the DB write", async () => {
    const captured: CapturedInsert[] = [];
    const router = buildRouter(captured);
    const context = createMockRpcContext({ user: mockUser });

    await call(
      router.associateSystem,
      {
        systemId: "sys-1",
        body: {
          configurationId: CONFIG_ID,
          enabled: false, // skip scheduling; we only assert the persisted row
          includeLocal: true,
          notificationPolicy: policy,
        },
      },
      { context },
    );

    expect(captured).toHaveLength(1);
    expect(captured[0].values.notificationPolicy).toEqual(policy);
    expect(captured[0].values.systemId).toBe("sys-1");
  });
});

describe("createAndAssign router handler", () => {
  it("atomically writes the config AND the assignment, forwarding policy + env fan-out", async () => {
    const captured: CapturedInsert[] = [];
    const router = buildRouter(captured);
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.createAndAssign,
      {
        systemId: "sys-1",
        configuration: {
          name: "Payments API root",
          strategyId: "healthcheck-http.http",
          config: { url: "https://api.example.com/healthz" },
          intervalSeconds: 60,
        },
        enabled: false,
        includeLocal: true,
        environmentIds: null,
        notificationPolicy: policy,
      },
      { context },
    );

    // Two writes: the config row, then the assignment row.
    expect(captured).toHaveLength(2);
    const configInsert = captured.find(
      (c) => c.values.name === "Payments API root",
    );
    const assignmentInsert = captured.find(
      (c) => c.values.configurationId !== undefined,
    );
    expect(configInsert).toBeDefined();
    expect(assignmentInsert).toBeDefined();
    expect(assignmentInsert?.values.systemId).toBe("sys-1");
    expect(assignmentInsert?.values.notificationPolicy).toEqual(policy);
    // null environmentIds = fan out to all of the system's environments.
    expect(assignmentInsert?.values.environmentIds).toBeNull();
    // Returns the created configuration.
    expect(result.name).toBe("Payments API root");
    // The id is generated up front (SEC-1: needed to key extracted secrets
    // before insert), persisted on the config row, and used to link the
    // assignment - so all three must agree.
    expect(configInsert?.values.id).toBe(result.id);
    expect(assignmentInsert?.values.configurationId).toBe(result.id);
  });

  it("broadcasts healthcheck.config.changed so open clients refresh", async () => {
    const captured: CapturedInsert[] = [];
    const broadcasts: SignalBroadcast[] = [];
    const router = buildRouter(captured, broadcasts);
    const context = createMockRpcContext({ user: mockUser });

    await call(
      router.createAndAssign,
      {
        systemId: "sys-1",
        configuration: {
          name: "Payments API root",
          strategyId: "healthcheck-http.http",
          config: { url: "https://api.example.com/healthz" },
          intervalSeconds: 60,
        },
        enabled: false,
        includeLocal: true,
        environmentIds: null,
      },
      { context },
    );

    const change = broadcasts.find(
      (b) => b.signalId === "healthcheck.config.changed",
    );
    expect(change).toBeDefined();
    expect(change?.payload.entity).toBe("assignment");
    expect(change?.payload.systemId).toBe("sys-1");
  });
});

describe("duplicate guard on create", () => {
  const duplicateRegistry = {
    getCollector: mock(() => ({
      collector: {
        config: new Versioned({
          version: 1,
          schema: z.object({ patternId: z.string() }),
        }),
        checkDuplicate: async () => ({
          path: ["patternId"],
          message: "An alert for this pattern already exists.",
        }),
      },
    })),
  };
  const configuration = {
    name: "Log alert",
    strategyId: "logstream.logstream",
    config: { streamId: "s1" },
    intervalSeconds: 60,
    collectors: [
      {
        id: "c1",
        collectorId: "logstream.pattern-occurrence",
        config: { patternId: "p1" },
      },
    ],
  };

  it("createAndAssign rejects with CONFLICT and writes nothing", async () => {
    const captured: CapturedInsert[] = [];
    const router = buildRouter(captured, undefined, duplicateRegistry);
    const context = createMockRpcContext({ user: mockUser });

    await expect(
      call(
        router.createAndAssign,
        {
          systemId: "sys-1",
          configuration,
          enabled: false,
          includeLocal: true,
          environmentIds: null,
        },
        { context },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(captured).toHaveLength(0);
  });

  it("createConfiguration rejects with CONFLICT and writes nothing", async () => {
    const captured: CapturedInsert[] = [];
    const router = buildRouter(captured, undefined, duplicateRegistry);
    const context = createMockRpcContext({ user: mockUser });

    await expect(
      call(router.createConfiguration, configuration, { context }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(captured).toHaveLength(0);
  });
});

describe("duplicate guard is atomic and covers updates", () => {
  const collectorEntry = {
    id: "c1",
    collectorId: "logstream.pattern-occurrence",
    config: { patternId: "p1" },
  };
  const configuration = {
    name: "Log alert",
    strategyId: "logstream.logstream",
    config: { streamId: "s1" },
    intervalSeconds: 60,
    collectors: [collectorEntry],
  };

  /** A registry whose guard sees only what was already written (`captured`). */
  function statefulRegistry({
    captured,
    seen,
  }: {
    captured: CapturedInsert[];
    seen?: Array<string | undefined>;
  }) {
    return {
      getCollector: mock(() => ({
        collector: {
          config: new Versioned({
            version: 1,
            schema: z.object({ patternId: z.string() }),
          }),
          duplicateKey: ({
            config,
            strategyConfig,
          }: {
            config: { patternId: string };
            strategyConfig: Record<string, unknown>;
          }) => `${String(strategyConfig.streamId)}:${config.patternId}`,
          checkDuplicate: async ({
            existingConfigurationId,
          }: {
            existingConfigurationId?: string;
          }) => {
            seen?.push(existingConfigurationId);
            // Read the state, then yield (a real lookup is a round-trip), so
            // an unserialised second request reads the same stale state.
            const exists = captured.some(
              (entry) => entry.values.name === "Log alert",
            );
            await new Promise((resolve) => setTimeout(resolve, 5));
            return exists
              ? { path: ["patternId"], message: "already exists" }
              : undefined;
          },
        },
      })),
    };
  }

  it("two concurrent creates for the same pattern: one succeeds, one CONFLICT", async () => {
    const captured: CapturedInsert[] = [];
    const executed: unknown[] = [];
    const router = buildRouter(
      captured,
      undefined,
      statefulRegistry({ captured }),
      { serialize: true, executed },
    );
    const context = createMockRpcContext({ user: mockUser });

    const results = await Promise.allSettled([
      call(router.createConfiguration, configuration, { context }),
      call(router.createConfiguration, configuration, { context }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "CONFLICT",
    });
    // Exactly one configuration row was written, and each request took a lock.
    expect(
      captured.filter((entry) => entry.values.name === "Log alert"),
    ).toHaveLength(1);
    expect(executed).toHaveLength(2);
  });

  it("without the lock the same race lets both through (the test would catch a missing lock)", async () => {
    const captured: CapturedInsert[] = [];
    const router = buildRouter(
      captured,
      undefined,
      statefulRegistry({ captured }),
      { serialize: false },
    );
    const context = createMockRpcContext({ user: mockUser });

    const results = await Promise.allSettled([
      call(router.createConfiguration, configuration, { context }),
      call(router.createConfiguration, configuration, { context }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("updateConfiguration rejects a change that duplicates another check and tells the guard which check it is", async () => {
    const captured: CapturedInsert[] = [];
    const seen: Array<string | undefined> = [];
    // Another check already holds the pattern.
    captured.push({ values: { name: "Log alert" } });
    const stored = {
      id: CONFIG_ID,
      name: "Other",
      strategyId: "logstream.logstream",
      config: { streamId: "s1" },
      collectors: [{ ...collectorEntry, config: { patternId: "p0" } }],
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = buildRouter(
      captured,
      undefined,
      statefulRegistry({ captured, seen }),
      { stored },
    );
    const context = createMockRpcContext({ user: mockUser });
    const writesBefore = captured.length;

    await expect(
      call(
        router.updateConfiguration,
        { id: CONFIG_ID, body: { collectors: [collectorEntry] } },
        { context },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(seen).toEqual([CONFIG_ID]);
    expect(captured).toHaveLength(writesBefore);
  });

  it("updateConfiguration that touches neither config nor collectors skips the guard", async () => {
    const captured: CapturedInsert[] = [];
    const seen: Array<string | undefined> = [];
    const stored = {
      id: CONFIG_ID,
      name: "Other",
      strategyId: "logstream.logstream",
      config: { streamId: "s1" },
      collectors: [collectorEntry],
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = buildRouter(
      captured,
      undefined,
      statefulRegistry({ captured, seen }),
      { stored },
    );
    const context = createMockRpcContext({ user: mockUser });

    await call(
      router.updateConfiguration,
      { id: CONFIG_ID, body: { name: "Renamed" } },
      { context },
    );
    expect(seen).toEqual([]);
  });
});
