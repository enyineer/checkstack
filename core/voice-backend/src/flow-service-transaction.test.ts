import { describe, expect, test } from "bun:test";
import { FlowService } from "./flow-service";

/** A tx stub whose select chain yields `rows` and records the delete. */
function fakeDb({ rows }: { rows: Array<{ id: string; isDefault: boolean }> }) {
  const log: string[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          for: async () => {
            log.push("select");
            return rows;
          },
        }),
      }),
    }),
    delete: () => ({
      where: async () => {
        log.push("delete");
      },
    }),
  };
  let outcome: "committed" | "rolled-back" | "none" = "none";
  const db = {
    transaction: async (run: (t: typeof tx) => Promise<unknown>) => {
      try {
        const out = await run(tx);
        outcome = "committed";
        return out;
      } catch (error) {
        outcome = "rolled-back";
        throw error;
      }
    },
  };
  return { db, tx, log, outcome: () => outcome };
}

describe("FlowService.remove transaction", () => {
  test("delete and the outbox hook run in one transaction with the same tx", async () => {
    const { db, tx, log, outcome } = fakeDb({ rows: [{ id: "f1", isDefault: false }] });
    const service = new FlowService(db as never, {} as never);
    let seen: unknown;
    await service.remove({
      id: "f1",
      onRemoved: async ({ tx: given }) => {
        seen = given;
        log.push("hook");
      },
    });
    expect(seen).toBe(tx);
    expect(log).toEqual(["select", "delete", "hook"]);
    expect(outcome()).toBe("committed");
  });

  test("a failing hook rolls the delete back (the error propagates)", async () => {
    const { db, outcome } = fakeDb({ rows: [{ id: "f1", isDefault: false }] });
    const service = new FlowService(db as never, {} as never);
    await expect(
      service.remove({
        id: "f1",
        onRemoved: async () => {
          throw new Error("outbox down");
        },
      }),
    ).rejects.toThrow("outbox down");
    expect(outcome()).toBe("rolled-back");
  });

  test("a refused delete (default flow) never reaches the hook", async () => {
    const { db } = fakeDb({ rows: [{ id: "f1", isDefault: true }] });
    const service = new FlowService(db as never, {} as never);
    let called = false;
    await expect(
      service.remove({
        id: "f1",
        onRemoved: async () => {
          called = true;
        },
      }),
    ).rejects.toThrow();
    expect(called).toBe(false);
  });
});
