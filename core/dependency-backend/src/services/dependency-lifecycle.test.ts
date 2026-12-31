import { describe, expect, it, mock } from "bun:test";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import {
  dependencyHooks,
  dependencyResourceTypes,
  type Dependency,
} from "@checkstack/dependency-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  createDependencyLifecycle,
  removeSystemEdges,
  type DependencyLifecycleStore,
} from "./dependency-lifecycle";

const edge = {
  id: "d1",
  sourceSystemId: "s1",
  targetSystemId: "s2",
  impactType: "critical",
  transitive: true,
  label: null,
  healthCheckRules: [],
} as unknown as Dependency;

/** A fake `inTransaction` that records the tx each write and emission used. */
function createTransactionFake() {
  let activeTx: { name: string } | undefined;
  const transactions: { tx: { name: string }; outcome: "committed" | "rolled-back" }[] = [];
  /** The tx (undefined outside one) each wrapped write ran in. */
  const writeTx: { op: string; tx: unknown }[] = [];
  const wrap = <A extends unknown[], R>(op: string, fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      writeTx.push({ op, tx: activeTx });
      return fn(...args);
    };
  const inTransaction = async ({
    run,
    store,
  }: {
    run: (args: { tx: unknown; store: unknown }) => Promise<unknown>;
    store: unknown;
  }) => {
    const tx = { name: `tx${transactions.length + 1}` };
    activeTx = tx;
    try {
      const result = await run({ tx, store });
      transactions.push({ tx, outcome: "committed" });
      return result;
    } catch (error) {
      transactions.push({ tx, outcome: "rolled-back" });
      throw error;
    } finally {
      activeTx = undefined;
    }
  };
  return { inTransaction, wrap, transactions, writeTx };
}

function setup({ store: overrides = {} }: { store?: Partial<DependencyLifecycleStore> } = {}) {
  const emitted: Array<{ id: string; payload: unknown }> = [];
  const emittedTx: unknown[] = [];
  const fake = createTransactionFake();
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    emitted.push({ id: hook.id, payload });
    emittedTx.push(tx);
  }) as unknown as EmitHookFn;
  const base = {
    createDependency: mock(async () => edge),
    updateDependency: mock(async () => edge),
    deleteDependency: mock(async () => true),
    getDependencyById: mock(async () => edge),
    ...overrides,
  } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const store: Record<string, unknown> = {};
  for (const [op, fn] of Object.entries(base)) store[op] = fake.wrap(op, fn);
  store.inTransaction = (args: { run: (a: { tx: unknown; store: unknown }) => Promise<unknown> }) =>
    fake.inTransaction({ ...args, store });
  const lifecycle = createDependencyLifecycle({
    service: store as unknown as DependencyLifecycleStore,
    signalService: { broadcast: async () => {} },
    auth: undefined,
    logger: createMockLogger(),
    getDependencyEntity: () => undefined,
    getEmitHook: () => emitHook,
  });
  return { lifecycle, emitted, emittedTx, emitHook, fake };
}

describe("dependency lifecycle: core.resource hooks", () => {
  it("emits created with the new edge id (the id the entity write used)", async () => {
    const { lifecycle, emitted } = setup();
    await lifecycle.createDependency({
      input: { sourceSystemId: "s1", targetSystemId: "s2" } as never,
      caller: "internal",
    });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceCreated.id,
        payload: { resourceType: dependencyResourceTypes.dependency, ids: ["d1"] },
      },
    ]);
  });

  it("emits updated with the fields the caller set", async () => {
    const { lifecycle, emitted } = setup();
    await lifecycle.updateDependency({
      input: { id: "d1", systemId: "s1", impactType: "degraded", label: null },
      caller: "internal",
    });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceUpdated.id,
        payload: {
          resourceType: dependencyResourceTypes.dependency,
          ids: ["d1"],
          changedFields: ["impactType", "label"],
        },
      },
    ]);
  });

  it("emits deleted only when an edge was actually removed", async () => {
    const { lifecycle, emitted } = setup();
    await lifecycle.deleteDependency({ id: "d1", caller: "internal" });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceDeleted.id,
        payload: { resourceType: dependencyResourceTypes.dependency, ids: ["d1"] },
      },
    ]);

    const missing = setup({
      store: { deleteDependency: mock(async () => false) },
    });
    await missing.lifecycle.deleteDependency({ id: "nope", caller: "internal" });
    expect(missing.emitted).toEqual([]);
  });

  it("prefers the caller's emitter (RPC context) over the plugin's", async () => {
    const { lifecycle, emitted } = setup();
    const own = mock(() => Promise.resolve());
    await lifecycle.deleteDependency({
      id: "d1",
      caller: "rpc",
      emitHook: own as unknown as EmitHookFn,
    });
    expect(own).toHaveBeenCalledTimes(1);
    expect(emitted).toEqual([]);
  });

  it("emits nothing when the write fails or the edge is gone", async () => {
    const failing = setup({
      store: {
        createDependency: mock(async () => {
          throw new Error("circular chain");
        }),
        updateDependency: mock(async () => undefined),
      },
    });
    await expect(
      failing.lifecycle.createDependency({ input: {} as never, caller: "internal" }),
    ).rejects.toThrow("circular chain");
    const gone = await failing.lifecycle.updateDependency({
      input: { id: "x", systemId: "s1", label: "a" },
      caller: "internal",
    });
    expect(gone).toBeUndefined();
    expect(failing.emitted).toEqual([]);
  });

  it("emits no update when no field was set", async () => {
    const { lifecycle, emitted } = setup();
    await lifecycle.updateDependency({
      input: { id: "d1", systemId: "s1" },
      caller: "internal",
    });
    expect(emitted).toEqual([]);
  });
});

describe("dependency lifecycle: atomic with the write", () => {
  it("records created / updated / deleted through the SAME tx the write ran in", async () => {
    const { lifecycle, emitted, emittedTx, fake } = setup();
    await lifecycle.createDependency({ input: {} as never, caller: "internal" });
    await lifecycle.updateDependency({
      input: { id: "d1", systemId: "s1", label: "x" },
      caller: "internal",
    });
    await lifecycle.deleteDependency({ id: "d1", caller: "internal" });
    expect(emitted.map((e) => e.id)).toEqual([
      coreHooks.resourceCreated.id,
      coreHooks.resourceUpdated.id,
      coreHooks.resourceDeleted.id,
    ]);
    const writes = fake.writeTx.filter((w) =>
      ["createDependency", "updateDependency", "deleteDependency"].includes(w.op),
    );
    expect(writes).toHaveLength(3);
    for (const [index, write] of writes.entries()) {
      expect(write.tx).toBeDefined();
      expect(emittedTx[index]).toBe(write.tx);
    }
    expect(new Set(emittedTx).size).toBe(3);
    expect(fake.transactions.every((t) => t.outcome === "committed")).toBe(true);
  });

  it("a failing emission rolls the transaction back (the write does not commit)", async () => {
    const { lifecycle, fake } = setup();
    const failing = (async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn;
    await expect(
      lifecycle.createDependency({ input: {} as never, caller: "internal", emitHook: failing }),
    ).rejects.toThrow("outbox insert failed");
    expect(fake.transactions.map((t) => t.outcome)).toEqual(["rolled-back"]);
  });

  it("a write that throws inside the transaction rolls back and emits nothing", async () => {
    const { lifecycle, emitted, fake } = setup({
      store: {
        deleteDependency: mock(async () => {
          throw new Error("db down");
        }),
      },
    });
    await expect(
      lifecycle.deleteDependency({ id: "d1", caller: "internal" }),
    ).rejects.toThrow("db down");
    expect(emitted).toEqual([]);
    expect(fake.transactions.map((t) => t.outcome)).toEqual(["rolled-back"]);
  });
});

describe("system deletion cascade", () => {
  it("announces the removed edges, and nothing when none existed", async () => {
    const { emitted, emitHook } = setup();
    const cascadeService = (ids: string[]) => {
      const store = { removeSystemDependencies: async () => ids };
      return {
        ...store,
        inTransaction: async ({ run }: { run: (a: { tx: never; store: never }) => Promise<unknown> }) =>
          run({ tx: {} as never, store: store as never }),
      };
    };
    await removeSystemEdges({
      service: cascadeService(["d1", "d2"]) as never,
      emitHook,
      systemId: "s1",
    });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceDeleted.id,
        payload: { resourceType: dependencyResourceTypes.dependency, ids: ["d1", "d2"] },
      },
    ]);
    emitted.length = 0;
    await removeSystemEdges({
      service: cascadeService([]) as never,
      emitHook,
      systemId: "s1",
    });
    expect(emitted).toEqual([]);
  });

  it("records the removed edges through the SAME transaction as the delete, and rolls back with it", async () => {
    const { emitted, emittedTx, emitHook, fake } = setup();
    const base = { removeSystemDependencies: async () => ["d1"] };
    const service = {
      removeSystemDependencies: fake.wrap("removeSystemDependencies", base.removeSystemDependencies),
      inTransaction: ({ run }: { run: (a: { tx: unknown; store: unknown }) => Promise<unknown> }) =>
        fake.inTransaction({ run, store: service }),
    };
    await removeSystemEdges({ service: service as never, emitHook, systemId: "s1" });
    expect(emitted).toHaveLength(1);
    expect(fake.writeTx).toHaveLength(1);
    expect(fake.writeTx[0]?.tx).toBeDefined();
    expect(emittedTx[0]).toBe(fake.writeTx[0]?.tx);
    expect(fake.transactions.map((t) => t.outcome)).toEqual(["committed"]);

    const failingEmit = (async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn;
    await expect(
      removeSystemEdges({ service: service as never, emitHook: failingEmit, systemId: "s1" }),
    ).rejects.toThrow("outbox insert failed");
    expect(fake.transactions.map((t) => t.outcome)).toEqual(["committed", "rolled-back"]);
  });
});

describe("dependency.impact.propagated hook", () => {
  it("has the three-segment id, keeps the old id as a legacy id and parses its payload", () => {
    const hook = dependencyHooks.impactPropagated;
    expect(hook.id).toBe("dependency.impact.propagated");
    expect(hook.legacyIds).toEqual(["dependency.impact_propagated"]);
    expect(hook.version).toBe(1);
    expect(
      hook.payload.safeParse({
        sourceSystemId: "s1",
        affectedSystems: [{ systemId: "s2", previousState: null, newState: "degraded" }],
        timestamp: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});
