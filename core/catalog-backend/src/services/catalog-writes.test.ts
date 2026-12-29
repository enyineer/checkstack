import { describe, expect, it, mock } from "bun:test";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { CatalogSystemState } from "../catalog-entity";
import {
  createCatalogWriteService,
  type CatalogWriteStore,
} from "./catalog-writes";

type Emitted = { id: string; payload: unknown };

function setup({ store: overrides = {} }: { store?: Partial<CatalogWriteStore> } = {}) {
  const emitted: Emitted[] = [];
  /** Commits, cleared caches and notification calls, in the order they ran. */
  const order: string[] = [];
  /** The `tx` each emission was recorded through (parallel to `emitted`). */
  const emittedTx: unknown[] = [];
  /** The transaction currently open (undefined outside one). */
  let activeTx: { name: string } | undefined;
  /** Every transaction `inTransaction` opened, and how it ended. */
  const transactions: { tx: { name: string }; outcome: "committed" | "rolled-back" }[] = [];
  /** Which transaction (if any) each write ran in. */
  const writeTx: { op: string; tx: unknown }[] = [];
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
  const mocks = {
    getSystem: mock(async () => ({ id: "s1", name: "Sys" })),
    getSystemByName: mock(async () => undefined),
    createSystem: mock(async (_data: unknown, id?: string) => ({
      id: id ?? "s1",
      name: "Sys",
      description: null,
      metadata: {},
    })),
    updateSystem: mock(async () => ({
      id: "s1",
      name: "Sys",
      description: null,
      metadata: {},
    })),
    deleteSystem: mock(async () => true),
    getGroups: mock(async () => [{ id: "g1", name: "G", systemIds: [] }]),
    createGroup: mock(async (_data: unknown, id?: string) => ({
      id: id ?? "g1",
      name: "G",
      metadata: {},
    })),
    updateGroup: mock(async () => ({ id: "g1", name: "G" })),
    deleteGroup: mock(async () => true),
    addSystemToGroup: mock(async () => true),
    removeSystemFromGroup: mock(async () => true),
    getEnvironment: mock(async () => ({ id: "e1", name: "Env", systemIds: ["s1", "s2"] })),
    getEnvironmentsForSystem: mock(async () => [
      { environmentId: "e1", systemId: "s1" },
      { environmentId: "e2", systemId: "s1" },
    ]),
    createEnvironment: mock(async () => ({ id: "e1", name: "Env" })),
    updateEnvironment: mock(async () => ({ id: "e1", name: "Env" })),
    deleteEnvironment: mock(async () => true),
    setSystemEnvironments: mock(async () => true),
    reorderGroups: mock(async () => {}),
    setDefaultEnvironment: mock(async () => ({
      found: true,
      defaultEnvironmentId: "e1",
      changedIds: ["e0", "e1"],
    })),
  };
  const storeBase = { ...mocks, ...overrides };
  // Wrap every store method so writes record the transaction they ran in.
  const recorded = Object.fromEntries(
    Object.entries(storeBase).map(([op, fn]) => [
      op,
      async (...args: unknown[]) => {
        writeTx.push({ op, tx: activeTx });
        return (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      },
    ]),
  );
  const store = {
    ...recorded,
    inTransaction: async ({
      run,
    }: {
      run: (args: { tx: unknown; store: unknown }) => Promise<unknown>;
    }) => {
      const tx = { name: `tx${transactions.length + 1}` };
      activeTx = tx;
      try {
        const result = await run({ tx, store });
        transactions.push({ tx, outcome: "committed" });
        order.push("commit");
        return result;
      } catch (error) {
        transactions.push({ tx, outcome: "rolled-back" });
        throw error;
      } finally {
        activeTx = undefined;
      }
    },
  };
  // Announces a change only after the write finished, like the real handle.
  const entity = {
    mutate: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
      order.push("change event");
    },
    remove: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
      order.push("change event");
    },
  } as unknown as EntityHandle<CatalogSystemState>;
  const keepChildrenPrivate = mock(async () => {});
  const beforeLeave = mock(async (_leaving: unknown) => {});
  const regrouped = mock(async () => {});
  const writes = createCatalogWriteService({
    store: store as unknown as CatalogWriteStore,
    systemRegistration: { beforeLeave, regrouped },
    authClient: { keepChildrenPrivate },
    notificationClient: {
      upsertNotificationResource: mock(async () => {
        order.push("notifications");
      }),
      removeNotificationResource: mock(async () => {
        order.push("notifications");
      }),
      setNotificationResourceParents: mock(async () => {}),
    } as never,
    cache: {
      invalidateTopology: async () => {
        order.push("cache");
        return 0;
      },
      invalidateContacts: async () => {},
    },
    logger: createMockLogger(),
    getEmitHook: () => emitHook,
    getSystemEntity: () => entity,
  });
  return { order, writes, keepChildrenPrivate, beforeLeave, regrouped, store: mocks, emitted, emittedTx, transactions, writeTx };
}

const created = coreHooks.resourceCreated.id;
const updated = coreHooks.resourceUpdated.id;
const deleted = coreHooks.resourceDeleted.id;

describe("catalog write service: the cached catalog", () => {
  it("is cleared right after the commit, before anything reacts to the write", async () => {
    const updating = setup();
    await updating.writes.updateSystem({ id: "s1", data: { name: "New" } });
    expect(updating.order).toEqual(["commit", "cache", "change event", "notifications"]);

    const deleting = setup();
    await deleting.writes.deleteSystem({ id: "s1" });
    expect(deleting.order).toEqual(["commit", "cache", "change event", "notifications"]);
  });
});

describe("catalog write service: what is attached to a deleted system", () => {
  it("is kept private before anything is deleted", async () => {
    const { writes, store, keepChildrenPrivate } = setup();
    keepChildrenPrivate.mockImplementation(async () => {
      expect(store.deleteSystem).not.toHaveBeenCalled();
    });
    await writes.deleteSystem({ id: "s1" });
    expect(keepChildrenPrivate).toHaveBeenCalledWith({
      objectType: catalogResourceTypes.system,
      objectId: "s1",
    });
    expect(store.deleteSystem).toHaveBeenCalled();
  });

  it("stops the delete when that fails", async () => {
    const { writes, store, emitted, keepChildrenPrivate } = setup();
    keepChildrenPrivate.mockImplementation(async () => {
      throw new Error("auth is down");
    });
    await expect(writes.deleteSystem({ id: "s1" })).rejects.toThrow("auth is down");
    expect(store.deleteSystem).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
  });
});

describe("catalog write service: what follows a group or an environment", () => {
  const groups = { store: { getGroups: mock(async () => [{ id: "g1", name: "G", systemIds: ["s1", "s2"], sortOrder: 0, metadata: null, createdAt: new Date(), updatedAt: new Date() }]) } };
  const group = (id: string) => ({ type: catalogResourceTypes.group, id });
  const environment = (id: string) => ({ type: catalogResourceTypes.environment, id });
  type Writes = ReturnType<typeof setup>["writes"];
  const leaves: Array<{
    name: string;
    run: (writes: Writes) => Promise<unknown>;
    write: "removeSystemFromGroup" | "deleteGroup" | "setSystemEnvironments" | "deleteEnvironment";
    leaving: unknown;
  }> = [
    {
      name: "a system leaves a group",
      run: (writes) => writes.removeSystemFromGroup({ groupId: "g1", systemId: "s1" }),
      write: "removeSystemFromGroup",
      leaving: { container: group("g1"), ids: ["s1"] },
    },
    {
      name: "a group is deleted",
      run: (writes) => writes.deleteGroup({ id: "g1" }),
      write: "deleteGroup",
      leaving: { container: group("g1"), ids: ["s1", "s2"] },
    },
    {
      name: "a system leaves an environment",
      run: (writes) => writes.setSystemEnvironments({ systemId: "s1", environmentIds: ["e1"] }),
      write: "setSystemEnvironments",
      leaving: { container: environment("e2"), ids: ["s1"] },
    },
    {
      name: "an environment is deleted",
      run: (writes) => writes.deleteEnvironment({ id: "e1" }),
      write: "deleteEnvironment",
      leaving: { container: environment("e1"), ids: ["s1", "s2"] },
    },
  ];
  for (const { name, run, write, leaving } of leaves) {
    it(`is told before ${name}, and again after`, async () => {
      const { writes, store, beforeLeave, regrouped } = setup(groups);
      beforeLeave.mockImplementation(async () => {
        expect(store[write]).not.toHaveBeenCalled();
      });
      regrouped.mockImplementation(async () => {
        expect(store[write]).toHaveBeenCalled();
      });
      await run(writes);
      expect(beforeLeave.mock.calls).toEqual([[leaving]]);
      expect(regrouped).toHaveBeenCalledTimes(1);
    });

    it(`stops the edit when that fails: ${name}`, async () => {
      const { writes, store, emitted, beforeLeave } = setup(groups);
      beforeLeave.mockImplementation(async () => {
        throw new Error("auth is down");
      });
      await expect(run(writes)).rejects.toThrow("auth is down");
      expect(store[write]).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    });
  }
});

describe("catalog write service: core.resource lifecycle", () => {
  it("emits created / updated / deleted for systems", async () => {
    const { writes, emitted } = setup();
    const system = await writes.createSystem({ data: { name: "Sys" } as never });
    await writes.updateSystem({
      id: "s1",
      data: { name: "New", description: undefined },
    });
    await writes.deleteSystem({ id: "s1" });
    expect(emitted).toEqual([
      {
        id: created,
        payload: { resourceType: catalogResourceTypes.system, ids: [system.id] },
      },
      {
        id: updated,
        payload: {
          resourceType: catalogResourceTypes.system,
          ids: ["s1"],
          changedFields: ["name"],
        },
      },
      {
        id: deleted,
        payload: { resourceType: catalogResourceTypes.system, ids: ["s1"] },
      },
    ]);
  });

  it("emits created / updated / deleted for groups", async () => {
    const { writes, emitted } = setup();
    const group = await writes.createGroup({ data: { name: "G" } as never });
    await writes.updateGroup({ id: "g1", data: { name: "G2" } });
    await writes.deleteGroup({ id: "g1" });
    expect(emitted.map((e) => e.id)).toEqual([created, updated, deleted]);
    expect(emitted.map((e) => (e.payload as { resourceType: string }).resourceType)).toEqual([
      catalogResourceTypes.group,
      catalogResourceTypes.group,
      catalogResourceTypes.group,
    ]);
    expect((emitted[0]?.payload as { ids: string[] }).ids).toEqual([group.id]);
    expect(emitted[1]?.payload).toMatchObject({ changedFields: ["name"] });
  });

  it("emits created / updated / deleted for environments", async () => {
    const { writes, emitted } = setup();
    await writes.createEnvironment({ data: { name: "Env" } as never });
    await writes.updateEnvironment({ id: "e1", data: { description: null } });
    await writes.deleteEnvironment({ id: "e1" });
    expect(emitted).toEqual([
      {
        id: created,
        payload: { resourceType: catalogResourceTypes.environment, ids: ["e1"] },
      },
      {
        id: updated,
        payload: {
          resourceType: catalogResourceTypes.environment,
          ids: ["e1"],
          changedFields: ["description"],
        },
      },
      {
        id: deleted,
        payload: { resourceType: catalogResourceTypes.environment, ids: ["e1"] },
      },
    ]);
  });

  it("uses the caller's emitter over the plugin's when given", async () => {
    const { writes, emitted } = setup();
    const own: Emitted[] = [];
    const emitHook = (async ({ hook, payload }: { hook: { id: string }; payload: unknown }) => {
      own.push({ id: hook.id, payload });
    }) as unknown as EmitHookFn;
    await writes.deleteEnvironment({ id: "e1", emitHook });
    expect(own).toHaveLength(1);
    expect(emitted).toHaveLength(0);
  });

  it("emits a system update (groups) for group membership changes, only when something changed", async () => {
    const { writes, emitted, store } = setup();
    await writes.addSystemToGroup({ groupId: "g1", systemId: "s1" });
    await writes.removeSystemFromGroup({ groupId: "g1", systemId: "s1" });
    expect(emitted).toEqual([
      {
        id: updated,
        payload: { resourceType: catalogResourceTypes.system, ids: ["s1"], changedFields: ["groups"] },
      },
      {
        id: updated,
        payload: { resourceType: catalogResourceTypes.system, ids: ["s1"], changedFields: ["groups"] },
      },
    ]);
    emitted.length = 0;
    store.addSystemToGroup.mockResolvedValueOnce(false);
    store.removeSystemFromGroup.mockResolvedValueOnce(false);
    await writes.addSystemToGroup({ groupId: "g1", systemId: "s1" });
    await writes.removeSystemFromGroup({ groupId: "g1", systemId: "s1" });
    expect(emitted).toEqual([]);
  });

  it("emits a system update (environments) only when the links changed", async () => {
    const { writes, emitted, store } = setup();
    await writes.setSystemEnvironments({ systemId: "s1", environmentIds: ["e1"] });
    expect(emitted).toEqual([
      {
        id: updated,
        payload: { resourceType: catalogResourceTypes.system, ids: ["s1"], changedFields: ["environments"] },
      },
    ]);
    emitted.length = 0;
    store.setSystemEnvironments.mockResolvedValueOnce(false);
    await writes.setSystemEnvironments({ systemId: "s1", environmentIds: ["e1"] });
    expect(emitted).toEqual([]);
  });

  it("emits updated for reordered groups and the default environment flip", async () => {
    const { writes, emitted } = setup();
    await writes.reorderGroups({ orderedIds: ["g2", "g1"] });
    await writes.setDefaultEnvironment({ environmentId: "e1" });
    expect(emitted).toEqual([
      {
        id: updated,
        payload: { resourceType: catalogResourceTypes.group, ids: ["g2", "g1"], changedFields: ["sortOrder"] },
      },
      {
        id: updated,
        payload: { resourceType: catalogResourceTypes.environment, ids: ["e0", "e1"], changedFields: ["isDefault"] },
      },
    ]);
  });

  it("emits nothing for a delete of an unknown id or a no-op update", async () => {
    const { writes, emitted } = setup({
      store: {
        deleteSystem: mock(async () => false),
        deleteGroup: mock(async () => false),
        deleteEnvironment: mock(async () => false),
        setDefaultEnvironment: mock(async () => ({
          found: false,
          defaultEnvironmentId: null,
          changedIds: [],
        })),
      } as never,
    });
    await writes.deleteSystem({ id: "x" });
    await writes.deleteGroup({ id: "x" });
    await writes.deleteEnvironment({ id: "x" });
    await writes.updateSystem({ id: "s1", data: {} });
    await writes.updateGroup({ id: "g1", data: {} });
    await writes.updateEnvironment({ id: "e1", data: {} });
    await writes.setDefaultEnvironment({ environmentId: "missing" });
    expect(emitted).toEqual([]);
  });

  it("emits nothing when the write fails", async () => {
    const { writes, emitted } = setup({
      store: {
        createSystem: mock(async () => {
          throw new Error("db down");
        }),
        createGroup: mock(async () => {
          throw new Error("db down");
        }),
        createEnvironment: mock(async () => {
          throw new Error("db down");
        }),
        updateSystem: mock(async () => undefined),
        deleteEnvironment: mock(async () => {
          throw new Error("db down");
        }),
      } as never,
    });
    await expect(writes.createSystem({ data: { name: "S" } as never })).rejects.toThrow();
    await expect(writes.createGroup({ data: { name: "G" } as never })).rejects.toThrow();
    await expect(writes.createEnvironment({ data: { name: "E" } as never })).rejects.toThrow();
    await expect(writes.updateSystem({ id: "s1", data: { name: "n" } })).rejects.toThrow();
    await expect(writes.deleteEnvironment({ id: "e1" })).rejects.toThrow();
    expect(emitted).toEqual([]);
  });

  it("records every event through the SAME transaction the write ran in", async () => {
    const { writes, emitted, emittedTx, transactions, writeTx } = setup();
    await writes.createSystem({ data: { name: "Sys" } as never });
    await writes.updateSystem({ id: "s1", data: { name: "New" } });
    await writes.deleteSystem({ id: "s1" });
    await writes.createGroup({ data: { name: "G" } as never });
    await writes.updateGroup({ id: "g1", data: { name: "G2" } });
    await writes.deleteGroup({ id: "g1" });
    await writes.reorderGroups({ orderedIds: ["g2", "g1"] });
    await writes.addSystemToGroup({ groupId: "g1", systemId: "s1" });
    await writes.removeSystemFromGroup({ groupId: "g1", systemId: "s1" });
    await writes.createEnvironment({ data: { name: "Env" } as never });
    await writes.updateEnvironment({ id: "e1", data: { name: "E2" } });
    await writes.deleteEnvironment({ id: "e1" });
    await writes.setDefaultEnvironment({ environmentId: "e1" });
    await writes.setSystemEnvironments({ systemId: "s1", environmentIds: ["e1"] });

    expect(emitted).toHaveLength(14);
    // Every emission carries a tx, and it is the tx of a committed transaction.
    const committed = new Set(
      transactions.filter((t) => t.outcome === "committed").map((t) => t.tx),
    );
    expect(transactions).toHaveLength(14);
    for (const tx of emittedTx) {
      expect(tx).toBeDefined();
      expect(committed.has(tx as { name: string })).toBe(true);
    }
    // Each write ran inside a transaction (never on the bare store) ...
    const writeOps = new Set([
      "createSystem",
      "updateSystem",
      "deleteSystem",
      "createGroup",
      "updateGroup",
      "deleteGroup",
      "reorderGroups",
      "addSystemToGroup",
      "removeSystemFromGroup",
      "createEnvironment",
      "updateEnvironment",
      "deleteEnvironment",
      "setDefaultEnvironment",
      "setSystemEnvironments",
    ]);
    const writes_ = writeTx.filter((w) => writeOps.has(w.op));
    expect(writes_).toHaveLength(14);
    for (const w of writes_) expect(w.tx).toBeDefined();
    // ... and each transaction holds exactly one write and one emission.
    expect(new Set(writes_.map((w) => w.tx)).size).toBe(14);
    expect(new Set(emittedTx).size).toBe(14);
    for (const [index, w] of writes_.entries()) {
      expect(emittedTx[index]).toBe(w.tx);
    }
  });

  it("rolls the transaction back, emitting nothing, when the emission itself fails", async () => {
    const { writes, transactions } = setup();
    const failing = (async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn;
    await expect(
      writes.createSystem({ data: { name: "Sys" } as never, emitHook: failing }),
    ).rejects.toThrow("outbox insert failed");
    await expect(
      writes.deleteEnvironment({ id: "e1", emitHook: failing }),
    ).rejects.toThrow("outbox insert failed");
    expect(transactions.map((t) => t.outcome)).toEqual(["rolled-back", "rolled-back"]);
  });

  it("a write that throws inside the transaction rolls it back and emits nothing", async () => {
    const { writes, emitted, transactions } = setup({
      store: {
        createGroup: mock(async () => {
          throw new Error("db down");
        }),
      } as never,
    });
    await expect(writes.createGroup({ data: { name: "G" } as never })).rejects.toThrow("db down");
    expect(emitted).toEqual([]);
    expect(transactions.map((t) => t.outcome)).toEqual(["rolled-back"]);
  });
});
