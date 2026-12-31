import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { type EmitHookFn } from "@checkstack/backend-api";
import { Versioned, type Hook } from "@checkstack/common";
import { healthCheckContract, healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { createHealthCheckMutations } from "./config-mutations";
import { HealthCheckService } from "./service";

/**
 * Every `core.resource.*` event of a configuration write is recorded THROUGH
 * the transaction the write ran in: the event commits or rolls back with the
 * row. These tests drive the real service + mutation layer over a fake db
 * whose `transaction(cb)` hands each callback its own recorded tx.
 */

const NOW = new Date();
const ROW = {
  id: "cfg-1",
  name: "old",
  strategyId: "http",
  config: { url: "https://a.example" },
  collectors: null,
  intervalSeconds: 60,
  isTemplate: false,
  paused: false,
  assignmentDefaults: null,
  createdAt: NOW,
  updatedAt: NOW,
};

interface FakeTx {
  name: string;
  /** Statement kinds in the order they ran on this tx. */
  ops: string[];
}

function createFakeDb({
  failOn,
  selectRows = [],
}: {
  /** Statement kind that rejects (`insert`, `update`, `delete`). */
  failOn?: "insert" | "update" | "delete";
  /** Rows the plain selects resolve, one entry per select, in order. */
  selectRows?: unknown[][];
} = {}) {
  const transactions: FakeTx[] = [];
  const sets: Array<Record<string, unknown>> = [];
  const queue = [...selectRows];
  /**
   * One statement. It runs (is recorded on `tx`) the first time it is awaited
   * or `.returning()` / `.onConflictDoUpdate()` is chained, exactly once.
   */
  const statement = ({ tx, kind }: { tx: FakeTx; kind: string }) => {
    let run: Promise<unknown[]> | undefined;
    const execute = () => {
      if (!run) {
        tx.ops.push(kind);
        run =
          failOn === kind
            ? Promise.reject(new Error(`${kind} failed`))
            : Promise.resolve([kind === "update" ? { ...ROW, name: "new" } : ROW]);
      }
      return run;
    };
    return {
      then: (resolve: (rows: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
        execute().then(resolve, reject),
      returning: () => execute(),
      onConflictDoUpdate: () => execute(),
    };
  };
  const executorFor = (tx: FakeTx) => ({
    insert: () => ({ values: () => statement({ tx, kind: "insert" }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return { where: () => statement({ tx, kind: "update" }) };
      },
    }),
    delete: () => ({ where: () => statement({ tx, kind: "delete" }) }),
    select: () => ({
      from: () => {
        const rows = queue.shift() ?? [];
        return Object.assign(Promise.resolve(rows), {
          where: () =>
            Object.assign(Promise.resolve(rows), {
              for: () => Promise.resolve(rows),
            }),
        });
      },
    }),
    execute: async () => {},
  });
  const outer = {
    ...executorFor({ name: "outer", ops: [] }),
    transaction: async <R,>(fn: (tx: unknown) => Promise<R>) => {
      const tx: FakeTx = { name: `tx${transactions.length + 1}`, ops: [] };
      transactions.push(tx);
      return fn(Object.assign(executorFor(tx), { __tx: tx }));
    },
  };
  return { db: outer, transactions, sets };
}

function build({
  failOn,
  selectRows,
}: {
  failOn?: "insert" | "update" | "delete";
  selectRows?: unknown[][];
} = {}) {
  const { db, transactions, sets } = createFakeDb({ failOn, selectRows });
  const strategy = {
    config: new Versioned({
      version: 1,
      schema: z.object({ url: z.string() }),
    }),
  };
  const registry = { getStrategy: () => strategy };
  const collectorRegistry = {
    getCollector: () => undefined,
    getCollectors: () => [],
  };
  const emitted: Array<{
    id: string;
    payload: unknown;
    tx: unknown;
    /** Statements the tx had run when the event was recorded. */
    opsBefore: string[];
  }> = [];
  const emitHook: EmitHookFn = async ({ hook, payload, tx }) => {
    // Only the outbox lifecycle events are under test (other hooks, like the
    // assignment-changed resync, are emitted after the commit).
    if (!(hook as Hook<unknown>).id.startsWith("core.resource.")) return;
    const fakeTx = (tx as { __tx?: FakeTx } | undefined)?.__tx;
    emitted.push({
      id: (hook as Hook<unknown>).id,
      payload,
      tx,
      opsBefore: [...(fakeTx?.ops ?? [])],
    });
  };
  const service = new HealthCheckService(
    db as never,
    registry as never,
    collectorRegistry as never,
  );
  const mutations = createHealthCheckMutations({
    service,
    database: db as never,
    registry: registry as never,
    collectorRegistry: collectorRegistry as never,
    catalogClient: {} as never,
    cache: undefined,
    getEmitHook: () => emitHook,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
  });
  const actor = { source: "api" as const, name: "tester" };
  /** The tx object the event was recorded on is one the write ran on. */
  const txOf = (name: string) =>
    emitted.find((event) => (event.tx as { __tx: FakeTx }).__tx.name === name);
  return { mutations, emitted, transactions, actor, txOf, sets };
}

const lifecycle = (event: "created" | "updated" | "deleted") =>
  `core.resource.${event}`;

describe("configuration writes record their lifecycle event in the write's transaction", () => {
  it("create: the event goes through the insert's tx, after the insert", async () => {
    const { mutations, emitted, transactions, actor } = build();
    await mutations.createConfiguration({
      input: {
        name: "old",
        strategyId: "http",
        config: { url: "https://a.example" },
        intervalSeconds: 60,
      },
      actor,
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.id).toBe(lifecycle("created"));
    expect(emitted[0]?.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
    });
    // Same tx object the insert ran on, with the insert already executed.
    const txName = (emitted[0]?.tx as { __tx: FakeTx }).__tx.name;
    expect(transactions.find((tx) => tx.name === txName)?.ops).toEqual(["insert"]);
    expect(emitted[0]?.opsBefore).toEqual(["insert"]);
  });

  it("create: a failing insert emits nothing and rejects", async () => {
    const { mutations, emitted, actor } = build({ failOn: "insert" });
    await expect(
      mutations.createConfiguration({
        input: {
          name: "old",
          strategyId: "http",
          config: { url: "https://a.example" },
          intervalSeconds: 60,
        },
        actor,
      }),
    ).rejects.toThrow("insert failed");
    expect(emitted).toEqual([]);
  });

  it("createAndAssign: one event, recorded after both inserts on the same tx", async () => {
    const { mutations, emitted, actor } = build();
    await mutations.createAndAssign({
      input: {
        configuration: {
          name: "old",
          strategyId: "http",
          config: { url: "https://a.example" },
          intervalSeconds: 60,
        },
        systemId: "sys-1",
        enabled: false,
      },
      actor,
      queueManager: {} as never,
    });
    expect(emitted.map((event) => event.id)).toEqual([lifecycle("created")]);
    expect(emitted[0]?.opsBefore).toEqual(["insert", "insert"]);
  });

  it("update: the changed fields are announced through the update's tx", async () => {
    const { mutations, emitted, actor } = build();
    const result = await mutations.updateConfiguration({
      id: "cfg-1",
      body: { name: "new" },
      actor,
      queueManager: {} as never,
      stored: { ...ROW, collectors: undefined } as never,
    });
    expect(result?.configuration.id).toBe("cfg-1");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.id).toBe(lifecycle("updated"));
    expect(emitted[0]?.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
      changedFields: ["name"],
    });
    expect(emitted[0]?.opsBefore).toEqual(["update"]);
  });

  it("update through the contract input writes only the fields it names", async () => {
    const { mutations, actor, sets } = build();
    const input = healthCheckContract.updateConfiguration["~orpc"].inputSchema!.parse({
      id: "cfg-1",
      body: { intervalSeconds: 30 },
    }) as { id: string; body: Record<string, unknown> };
    await mutations.updateConfiguration({
      id: input.id,
      body: input.body as never,
      actor,
      queueManager: {} as never,
      stored: { ...ROW, collectors: undefined } as never,
    });
    const written = { ...sets[0]! };
    delete written.updatedAt;
    expect(written).toEqual({ intervalSeconds: 30 });
  });

  it("update: a failing update emits nothing and rejects", async () => {
    const { mutations, emitted, actor } = build({ failOn: "update" });
    await expect(
      mutations.updateConfiguration({
        id: "cfg-1",
        body: { name: "new" },
        actor,
        queueManager: {} as never,
        stored: { ...ROW, collectors: undefined } as never,
      }),
    ).rejects.toThrow("update failed");
    expect(emitted).toEqual([]);
  });

  it("delete: the event goes through the delete's tx, only for an existing row", async () => {
    // selects: the stored row, then the assigned systems.
    const existing = build({ selectRows: [[ROW], []] });
    await existing.mutations.deleteConfiguration({
      id: "cfg-1",
      actor: existing.actor,
      queueManager: {} as never,
    });
    expect(existing.emitted).toHaveLength(1);
    expect(existing.emitted[0]?.id).toBe(lifecycle("deleted"));
    expect(existing.emitted[0]?.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
    });
    expect(existing.emitted[0]?.opsBefore).toEqual(["delete"]);

    const missing = build({ selectRows: [[]] });
    await missing.mutations.deleteConfiguration({
      id: "cfg-1",
      actor: missing.actor,
      queueManager: {} as never,
    });
    expect(missing.emitted).toEqual([]);
  });

  it("delete: a failing delete emits nothing and rejects", async () => {
    const { mutations, emitted, actor } = build({
      failOn: "delete",
      selectRows: [[ROW], []],
    });
    await expect(
      mutations.deleteConfiguration({ id: "cfg-1", actor, queueManager: {} as never }),
    ).rejects.toThrow("delete failed");
    expect(emitted).toEqual([]);
  });

  it("pause and resume: announce the paused flag only when it flips, on the write's tx", async () => {
    const pause = build({ selectRows: [[ROW], []] });
    await pause.mutations.pauseConfiguration({ id: "cfg-1", actor: pause.actor });
    expect(pause.emitted).toHaveLength(1);
    expect(pause.emitted[0]?.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
      changedFields: ["paused"],
    });
    expect(pause.emitted[0]?.opsBefore).toEqual(["update"]);

    // Already paused: nothing to announce.
    const alreadyPaused = build({ selectRows: [[{ ...ROW, paused: true }], []] });
    await alreadyPaused.mutations.pauseConfiguration({
      id: "cfg-1",
      actor: alreadyPaused.actor,
    });
    expect(alreadyPaused.emitted).toEqual([]);

    const resume = build({ selectRows: [[{ ...ROW, paused: true }]] });
    await resume.mutations.resumeConfiguration({ id: "cfg-1", actor: resume.actor });
    expect(resume.emitted).toHaveLength(1);
    expect(resume.emitted[0]?.opsBefore).toEqual(["update"]);
  });

  it("pause: a failing update emits nothing and rejects", async () => {
    const { mutations, emitted, actor } = build({
      failOn: "update",
      selectRows: [[ROW]],
    });
    await expect(
      mutations.pauseConfiguration({ id: "cfg-1", actor }),
    ).rejects.toThrow("update failed");
    expect(emitted).toEqual([]);
  });

  it("assign and unassign: an update of `assignments`, recorded on the write's tx", async () => {
    const assign = build({ selectRows: [[{ assignmentDefaults: null }], []] });
    await assign.mutations.associateSystem({
      assignment: { systemId: "sys-1", configurationId: "cfg-1", enabled: false },
      actor: assign.actor,
      queueManager: {} as never,
      alreadyAssociated: false,
    });
    expect(assign.emitted).toHaveLength(1);
    expect(assign.emitted[0]?.payload).toEqual({
      resourceType: healthCheckResourceTypes.configuration,
      ids: ["cfg-1"],
      changedFields: ["assignments"],
    });
    expect(assign.emitted[0]?.opsBefore).toEqual(["insert"]);

    const unassign = build();
    await unassign.mutations.disassociateSystem({
      systemId: "sys-1",
      configurationId: "cfg-1",
      configurationName: "old",
      actor: unassign.actor,
      queueManager: {} as never,
    });
    expect(unassign.emitted).toHaveLength(1);
    expect(unassign.emitted[0]?.opsBefore).toEqual(["delete"]);
  });

  it("unassign: a failing delete emits nothing and rejects", async () => {
    const { mutations, emitted, actor } = build({ failOn: "delete" });
    await expect(
      mutations.disassociateSystem({
        systemId: "sys-1",
        configurationId: "cfg-1",
        configurationName: "old",
        actor,
        queueManager: {} as never,
      }),
    ).rejects.toThrow("delete failed");
    expect(emitted).toEqual([]);
  });
});
