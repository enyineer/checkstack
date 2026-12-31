import { describe, expect, it } from "bun:test";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import { anomalyHooks } from "@checkstack/anomaly-common";
import type { EntityHandle } from "@checkstack/automation-backend-api";
import {
  createAnomalyEntityWriter,
  type AnomalyEntityState,
} from "./anomaly-entity";
import type * as schema from "./schema";

type RowState = "suspicious" | "anomaly" | "recovered";

function row(state: RowState) {
  return {
    id: "a1",
    systemId: "s1",
    environmentId: null,
    configurationId: "c1",
    fieldPath: "collectors.http.latencyMs",
    kind: "spike" as const,
    state,
    suppressedAt: null,
    confirmedAt: state === "suspicious" ? null : new Date("2026-01-01T00:05:00Z"),
    startedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

/**
 * A fake db whose `transaction(cb)` hands out ONE recorded tx. The row lives in
 * `store.row` (undefined = no row); reads on the tx return it and note whether
 * they locked it.
 */
function createFakeDb({ initial }: { initial: RowState | undefined }) {
  const store: { row: ReturnType<typeof row> | undefined; locked: number } = {
    row: initial ? row(initial) : undefined,
    locked: 0,
  };
  const txs: unknown[] = [];
  const outerReads: unknown[] = [];
  const makeSelect = (runnerIsTx: boolean) => () => ({
    from: () => ({
      where: () => {
        if (!runnerIsTx) outerReads.push(true);
        const rows = () => (store.row ? [{ ...store.row }] : []);
        return {
          for: () => {
            store.locked += 1;
            return Promise.resolve(rows());
          },
          then: (resolve: (value: unknown[]) => void) => resolve(rows()),
        };
      },
    }),
  });
  const db = {
    select: makeSelect(false),
    transaction: async (cb: (tx: unknown) => Promise<unknown>) => {
      const snapshot = store.row ? { ...store.row } : undefined;
      const tx = { select: makeSelect(true), id: `tx${txs.length + 1}` };
      txs.push(tx);
      try {
        return await cb(tx);
      } catch (error) {
        store.row = snapshot; // rollback
        throw error;
      }
    },
  };
  return { db: db as unknown as SafeDatabase<typeof schema>, store, txs, outerReads };
}

function recorder() {
  const emitted: { id: string; payload: unknown; tx: unknown }[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    emitted.push({ id: hook.id, payload, tx });
  }) as unknown as EmitHookFn;
  return { emitted, emitHook };
}

const logger = { warn: () => {} };

describe("anomaly entity writer: atomic detected|cleared hooks", () => {
  it("records detected through the SAME tx the write used when a suspicion confirms", async () => {
    const { db, store, txs, outerReads } = createFakeDb({ initial: "suspicious" });
    const { emitted, emitHook } = recorder();
    const writer = createAnomalyEntityWriter({ getHandle: () => undefined, db, logger });
    writer.bindEmitHook(emitHook);

    let writeTx: unknown;
    await writer.write({
      id: "a1",
      apply: async ({ tx }) => {
        writeTx = tx;
        store.row = row("anomaly");
      },
    });

    expect(txs).toHaveLength(1);
    expect(writeTx).toBe(txs[0]);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].tx).toBe(writeTx);
    expect(emitted[0].id).toBe(anomalyHooks.detected.id);
    expect(anomalyHooks.detected.payload.safeParse(emitted[0].payload).success).toBe(true);
    expect(emitted[0].payload).toMatchObject({ anomalyId: "a1", systemId: "s1" });
    // The state was read on the tx (locked), never on the outer db.
    expect(outerReads).toHaveLength(0);
    expect(store.locked).toBe(1);
  });

  it("records cleared when an anomaly recovers, and when a confirmed row is removed", async () => {
    for (const run of ["write", "remove"] as const) {
      const { db, store, txs } = createFakeDb({ initial: "anomaly" });
      const { emitted, emitHook } = recorder();
      const writer = createAnomalyEntityWriter({ getHandle: () => undefined, db, logger });
      writer.bindEmitHook(emitHook);
      await writer[run]({
        id: "a1",
        apply: async () => {
          store.row = run === "write" ? row("recovered") : undefined;
        },
      });
      expect(emitted.map((e) => e.id)).toEqual([anomalyHooks.cleared.id]);
      expect(emitted[0].tx).toBe(txs[0]);
    }
  });

  it("announces nothing for a new suspicion or the removal of an unconfirmed one", async () => {
    const created = createFakeDb({ initial: undefined });
    const a = recorder();
    const writerA = createAnomalyEntityWriter({ getHandle: () => undefined, db: created.db, logger });
    writerA.bindEmitHook(a.emitHook);
    await writerA.write({
      id: "a1",
      apply: async () => {
        created.store.row = row("suspicious");
      },
    });
    expect(a.emitted).toEqual([]);

    const cleared = createFakeDb({ initial: "suspicious" });
    const b = recorder();
    const writerB = createAnomalyEntityWriter({ getHandle: () => undefined, db: cleared.db, logger });
    writerB.bindEmitHook(b.emitHook);
    await writerB.remove({
      id: "a1",
      apply: async () => {
        cleared.store.row = undefined;
      },
    });
    expect(b.emitted).toEqual([]);
  });

  it("a write that throws emits nothing and rejects (the tx rolls back)", async () => {
    const { db, store } = createFakeDb({ initial: "suspicious" });
    const { emitted, emitHook } = recorder();
    const writer = createAnomalyEntityWriter({ getHandle: () => undefined, db, logger });
    writer.bindEmitHook(emitHook);
    await expect(
      writer.write({
        id: "a1",
        apply: async () => {
          store.row = row("anomaly");
          throw new Error("write failed");
        },
      }),
    ).rejects.toThrow("write failed");
    expect(emitted).toEqual([]);
    expect(store.row?.state).toBe("suspicious");
  });

  it("a failing emit rejects and rolls the write back instead of being swallowed", async () => {
    const { db, store } = createFakeDb({ initial: "suspicious" });
    const writer = createAnomalyEntityWriter({ getHandle: () => undefined, db, logger });
    writer.bindEmitHook((async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn);
    await expect(
      writer.write({
        id: "a1",
        apply: async () => {
          store.row = row("anomaly");
        },
      }),
    ).rejects.toThrow("outbox insert failed");
    expect(store.row?.state).toBe("suspicious");
  });

  it("before the emitter is bound the write still runs in a tx and announces nothing", async () => {
    const { db, store, txs } = createFakeDb({ initial: "suspicious" });
    const writer = createAnomalyEntityWriter({ getHandle: () => undefined, db, logger });
    await writer.write({
      id: "a1",
      apply: async () => {
        store.row = row("anomaly");
      },
    });
    expect(txs).toHaveLength(1);
    expect(store.locked).toBe(0);
  });

  it("with an entity handle the hook is emitted once, inside the mutate apply", async () => {
    const { db, store, txs } = createFakeDb({ initial: "suspicious" });
    const { emitted, emitHook } = recorder();
    const returned: AnomalyEntityState[] = [];
    const handle = {
      mutate: async ({ apply }: { apply: () => Promise<AnomalyEntityState> }) => {
        returned.push(await apply());
      },
      remove: async ({ apply }: { apply: () => Promise<void> }) => apply(),
    } as unknown as EntityHandle<AnomalyEntityState>;
    const writer = createAnomalyEntityWriter({ getHandle: () => handle, db, logger });
    writer.bindEmitHook(emitHook);

    await writer.write({
      id: "a1",
      apply: async () => {
        store.row = row("anomaly");
      },
    });

    expect(returned).toHaveLength(1);
    expect(returned[0].state).toBe("anomaly");
    expect(emitted.map((e) => e.id)).toEqual([anomalyHooks.detected.id]);
    expect(emitted[0].tx).toBe(txs[0]);
    expect(txs).toHaveLength(1);
  });
});
