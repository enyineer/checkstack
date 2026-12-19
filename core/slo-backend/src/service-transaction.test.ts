import { describe, expect, it } from "bun:test";
import { SloService } from "./service";

/**
 * Every objective write hands its `inTransaction` hook the transaction it ran
 * in, AFTER its statements: the caller records the outbox event through that
 * `tx`, so the event commits or rolls back with the write.
 */

const NOW = new Date();
const ROW = {
  id: "o1",
  systemId: "S1",
  healthCheckConfigurationId: null,
  target: 99.9,
  windowDays: 30,
  dependencyExclusion: "strict",
  excludedDependencyIds: [],
  excludeMaintenanceWindows: false,
  burnRateWarningPercent: 50,
  burnRateCriticalPercent: 80,
  burnRateFastBurnMultiplier: 5,
  createdAt: NOW,
  updatedAt: NOW,
};

interface FakeTx {
  ops: string[];
}

function createFakeDb({ failOn }: { failOn?: string } = {}) {
  const transactions: FakeTx[] = [];
  const executor = (tx: FakeTx) => {
    const statement = (kind: string, rows: unknown[]) => {
      let run: Promise<unknown[]> | undefined;
      const execute = () => {
        if (!run) {
          tx.ops.push(kind);
          run =
            failOn === kind
              ? Promise.reject(new Error(`${kind} failed`))
              : Promise.resolve(rows);
        }
        return run;
      };
      return {
        then: (
          resolve: (value: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown,
        ) => execute().then(resolve, reject),
        returning: () => execute(),
        where: () => statement(kind, rows),
        set: () => statement(kind, rows),
        from: () => statement(kind, rows),
      };
    };
    return {
      insert: () => ({ values: () => statement("insert", []) }),
      update: () => statement("update", [ROW]),
      delete: () => statement("delete", [{ id: "o1" }, { id: "o2" }]),
      select: () => statement("select", [ROW]),
    };
  };
  const db = {
    ...executor({ ops: [] }),
    transaction: async <R>(fn: (tx: unknown) => Promise<R>) => {
      const tx: FakeTx = { ops: [] };
      transactions.push(tx);
      return fn(Object.assign(executor(tx), { __tx: tx }));
    },
  };
  return { db, transactions };
}

/** Records the hook call: the tx it got and what that tx had already run. */
function hookRecorder() {
  const calls: Array<{ tx: unknown; opsBefore: string[]; args: object }> = [];
  const inTransaction = async ({ tx, ...args }: { tx: unknown }) => {
    const fakeTx = (tx as { __tx: FakeTx }).__tx;
    calls.push({ tx, opsBefore: [...fakeTx.ops], args });
  };
  return { calls, inTransaction };
}

describe("SloService writes run the hook last, on the write's own transaction", () => {
  it("createObjective: after the objective and streak inserts", async () => {
    const { db, transactions } = createFakeDb();
    const { calls, inTransaction } = hookRecorder();
    await new SloService(db as never).createObjective({
      input: { systemId: "S1", target: 99.9, windowDays: 30 } as never,
      inTransaction,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.opsBefore).toEqual(["insert", "insert"]);
    expect((calls[0]?.tx as { __tx: FakeTx }).__tx).toBe(transactions[0]!);
    expect(calls[0]?.args).toEqual({ id: expect.any(String) });
  });

  it("createObjective: a failing insert never reaches the hook and rejects", async () => {
    const { db } = createFakeDb({ failOn: "insert" });
    const { calls, inTransaction } = hookRecorder();
    await expect(
      new SloService(db as never).createObjective({
        input: { systemId: "S1", target: 99.9, windowDays: 30 } as never,
        inTransaction,
      }),
    ).rejects.toThrow("insert failed");
    expect(calls).toEqual([]);
  });

  it("updateObjective: after the update, with the updated objective", async () => {
    const { db } = createFakeDb();
    const { calls, inTransaction } = hookRecorder();
    const updated = await new SloService(db as never).updateObjective({
      input: { id: "o1", target: 99.5 } as never,
      inTransaction,
    });
    expect(updated?.id).toBe("o1");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.opsBefore).toEqual(["select", "update"]);
    expect(calls[0]?.args).toEqual({ objective: expect.objectContaining({ id: "o1" }) });
  });

  it("deleteObjective: after the delete; a failing delete never reaches the hook", async () => {
    const ok = createFakeDb();
    const okHook = hookRecorder();
    await new SloService(ok.db as never).deleteObjective({
      id: "o1",
      inTransaction: okHook.inTransaction,
    });
    expect(okHook.calls).toHaveLength(1);
    expect(okHook.calls[0]?.opsBefore).toEqual(["delete"]);

    const failing = createFakeDb({ failOn: "delete" });
    const failHook = hookRecorder();
    await expect(
      new SloService(failing.db as never).deleteObjective({
        id: "o1",
        inTransaction: failHook.inTransaction,
      }),
    ).rejects.toThrow("delete failed");
    expect(failHook.calls).toEqual([]);
  });

  it("deleteObjectivesForSystem: the hook receives exactly the deleted ids", async () => {
    const { db } = createFakeDb();
    const { calls, inTransaction } = hookRecorder();
    const ids = await new SloService(db as never).deleteObjectivesForSystem({
      systemId: "S1",
      inTransaction,
    });
    expect(ids).toEqual(["o1", "o2"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.opsBefore).toEqual(["delete"]);
    expect(calls[0]?.args).toEqual({ ids: ["o1", "o2"] });
  });
});
