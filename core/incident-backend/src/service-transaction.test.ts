import { describe, expect, it } from "bun:test";
import { IncidentService } from "./service";
import { incidentLinks, incidentSystems, incidents } from "./schema";
import type { ComparableIncident } from "./hooks";

/**
 * Every incident write runs its `inTransaction` hook LAST, on the write's own
 * transaction, with the state THAT transaction sees: the caller records the
 * outbox event through that `tx`, so it commits or rolls back with the write.
 * These tests drive the real service over a fake db whose `transaction(cb)`
 * hands each callback its own recorded tx.
 */

const ROW = {
  id: "inc-1",
  number: 1,
  title: "DB down",
  description: null,
  status: "investigating" as const,
  severity: "major" as const,
  suppressNotifications: false,
  healthOverride: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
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
        for: () => statement(kind, rows),
        orderBy: () => statement(kind, rows),
        limit: () => statement(kind, rows),
        where: () => statement(kind, rows),
        set: () => statement(kind, rows),
        values: () => statement(kind, rows),
      };
    };
    return {
      insert: () => statement("insert", [{ id: "link-1", incidentId: "inc-1" }]),
      update: () => statement("update", [ROW]),
      delete: () => statement("delete", [{ incidentId: "inc-1" }, { incidentId: "inc-2" }]),
      select: () => ({
        from: (table: unknown) =>
          statement(
            "select",
            table === incidents
              ? [ROW]
              : table === incidentSystems
                ? [{ systemId: "sys-1", incidentId: "inc-1" }]
                : table === incidentLinks
                  ? [{ id: "link-1", incidentId: "inc-1" }]
                  : [],
          ),
      }),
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

function hookRecorder() {
  const calls: Array<{
    tx: unknown;
    opsBefore: string[];
    incident: ComparableIncident;
  }> = [];
  const inTransaction = async ({
    tx,
    incident,
  }: {
    tx: unknown;
    incident: ComparableIncident;
  }) => {
    const fakeTx = (tx as { __tx: FakeTx }).__tx;
    calls.push({ tx, opsBefore: [...fakeTx.ops], incident });
  };
  return { calls, options: { inTransaction } };
}

const serviceOver = (db: unknown) =>
  new IncidentService(db as never, {} as never);

describe("IncidentService writes run the hook last, on the write's own transaction", () => {
  it("createIncident: after the incident and system inserts, with the tx's snapshot", async () => {
    const { db, transactions } = createFakeDb();
    const { calls, options } = hookRecorder();
    await serviceOver(db).createIncident(
      { title: "DB down", severity: "major", systemIds: ["sys-1"] } as never,
      undefined,
      "inc-1",
      options,
    );
    expect(calls).toHaveLength(1);
    expect((calls[0]!.tx as { __tx: FakeTx }).__tx).toBe(transactions[0]!);
    // The two inserts ran first; then the snapshot reads, then the hook.
    expect(calls[0]!.opsBefore.slice(0, 2)).toEqual(["insert", "insert"]);
    expect(calls[0]!.incident).toMatchObject({
      id: "inc-1",
      status: "investigating",
      severity: "major",
      systemIds: ["sys-1"],
    });
  });

  it("createIncident: a failing insert never reaches the hook and rejects", async () => {
    const { db } = createFakeDb({ failOn: "insert" });
    const { calls, options } = hookRecorder();
    await expect(
      serviceOver(db).createIncident(
        { title: "t", severity: "major", systemIds: ["sys-1"] } as never,
        undefined,
        "inc-1",
        options,
      ),
    ).rejects.toThrow("insert failed");
    expect(calls).toEqual([]);
  });

  it("resolveIncident: the hook runs after the status update and the timeline entry", async () => {
    const { db } = createFakeDb();
    const { calls, options } = hookRecorder();
    await serviceOver(db).resolveIncident("inc-1", "fixed", undefined, options);
    expect(calls).toHaveLength(1);
    // The row is locked and read before it is written.
    expect(calls[0]!.opsBefore.slice(0, 3)).toEqual([
      "select",
      "update",
      "insert",
    ]);
  });

  it("deleteIncident: the hook gets the incident as it was BEFORE the delete, after the delete", async () => {
    const { db } = createFakeDb();
    const { calls, options } = hookRecorder();
    await expect(serviceOver(db).deleteIncident("inc-1", options)).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.opsBefore.at(-1)).toBe("delete");
    expect(calls[0]!.incident.id).toBe("inc-1");
  });

  it("deleteIncident: a failing delete never reaches the hook and rejects", async () => {
    const { db } = createFakeDb({ failOn: "delete" });
    const { calls, options } = hookRecorder();
    await expect(serviceOver(db).deleteIncident("inc-1", options)).rejects.toThrow(
      "delete failed",
    );
    expect(calls).toEqual([]);
  });

  it("addLink and removeLink: the hook runs after the link write", async () => {
    const add = createFakeDb();
    const addHook = hookRecorder();
    await serviceOver(add.db).addLink(
      { incidentId: "inc-1", label: "l", url: "https://example.com" } as never,
      addHook.options,
    );
    expect(addHook.calls).toHaveLength(1);
    expect(addHook.calls[0]!.opsBefore[0]).toBe("insert");

    const remove = createFakeDb();
    const removeHook = hookRecorder();
    await serviceOver(remove.db).removeLink("link-1", "inc-1", removeHook.options);
    expect(removeHook.calls).toHaveLength(1);
    expect(removeHook.calls[0]!.opsBefore[0]).toBe("delete");
  });

  it("removeSystemAssociations: ONE transaction, the hook runs once per affected incident", async () => {
    const { db, transactions } = createFakeDb();
    const { calls, options } = hookRecorder();
    const affected = await serviceOver(db).removeSystemAssociations("sys-1", options);
    expect(affected).toEqual(["inc-1", "inc-2"]);
    expect(transactions).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => (call.tx as { __tx: FakeTx }).__tx === transactions[0]!)).toBe(
      true,
    );
  });

  it("a write without a hook behaves as before (no extra reads)", async () => {
    const { db, transactions } = createFakeDb();
    await serviceOver(db).addLink({
      incidentId: "inc-1",
      label: "l",
      url: "https://example.com",
    } as never);
    expect(transactions[0]!.ops).toEqual(["insert"]);
  });
});
