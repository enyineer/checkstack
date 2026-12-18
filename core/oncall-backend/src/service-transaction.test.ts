import { describe, expect, test } from "bun:test";
import { OncallService } from "./service";

/**
 * A fake scoped db: `transaction(cb)` runs the callback on a recorded `tx`
 * whose statements log themselves, and records whether it committed.
 */
function fakeDb({ deleted }: { deleted: Array<Record<string, string>> }) {
  const log: string[] = [];
  const tx = {
    insert: () => ({
      values: () => ({
        returning: async () => {
          log.push("insert");
          return [
            {
              id: "o1",
              scheduleId: "s1",
              userId: "u1",
              startsAt: new Date("2026-01-01T00:00:00Z"),
              endsAt: new Date("2026-01-02T00:00:00Z"),
              createdAt: new Date("2026-01-01T00:00:00Z"),
            },
          ];
        },
      }),
    }),
    delete: () => ({
      where: () => ({
        returning: async () => {
          log.push("delete");
          return deleted;
        },
      }),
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

describe("OncallService writes run their hook in the write's transaction", () => {
  test("deletePolicy: hook gets the SAME tx, after the delete", async () => {
    const { db, tx, log } = fakeDb({ deleted: [{ id: "p1" }] });
    const service = new OncallService(db as never);
    let seen: unknown;
    const ok = await service.deletePolicy({
      id: "p1",
      onWritten: async ({ tx: given }) => {
        seen = given;
        log.push("hook");
      },
    });
    expect(ok).toBe(true);
    expect(seen).toBe(tx);
    expect(log).toEqual(["delete", "hook"]);
  });

  test("deletePolicy: a missing policy never calls the hook", async () => {
    const { db } = fakeDb({ deleted: [] });
    const service = new OncallService(db as never);
    let called = false;
    const ok = await service.deletePolicy({
      id: "gone",
      onWritten: async () => {
        called = true;
      },
    });
    expect(ok).toBe(false);
    expect(called).toBe(false);
  });

  test("deletePolicy: a failing hook rolls the delete back", async () => {
    const { db, outcome } = fakeDb({ deleted: [{ id: "p1" }] });
    const service = new OncallService(db as never);
    await expect(
      service.deletePolicy({
        id: "p1",
        onWritten: async () => {
          throw new Error("outbox down");
        },
      }),
    ).rejects.toThrow("outbox down");
    expect(outcome()).toBe("rolled-back");
  });

  test("addOverride: insert and hook share the tx; the hook gets the override", async () => {
    const { db, tx, log } = fakeDb({ deleted: [] });
    const service = new OncallService(db as never);
    let seen: unknown;
    let override: { id: string } | undefined;
    await service.addOverride({
      scheduleId: "s1",
      userId: "u1",
      start: new Date("2026-01-01T00:00:00Z"),
      end: new Date("2026-01-02T00:00:00Z"),
      onWritten: async ({ tx: given, result }) => {
        seen = given;
        override = result;
        log.push("hook");
      },
    });
    expect(seen).toBe(tx);
    expect(override?.id).toBe("o1");
    expect(log).toEqual(["insert", "hook"]);
  });

  test("removeOverride: hook only when a row was removed, on the same tx", async () => {
    const hit = fakeDb({ deleted: [{ id: "o1" }] });
    const service = new OncallService(hit.db as never);
    let seen: unknown;
    expect(
      await service.removeOverride({
        scheduleId: "s1",
        overrideId: "o1",
        onWritten: async ({ tx }) => {
          seen = tx;
        },
      }),
    ).toBe(true);
    expect(seen).toBe(hit.tx);

    const miss = fakeDb({ deleted: [] });
    let called = false;
    expect(
      await new OncallService(miss.db as never).removeOverride({
        scheduleId: "s1",
        overrideId: "o1",
        onWritten: async () => {
          called = true;
        },
      }),
    ).toBe(false);
    expect(called).toBe(false);
  });

  test("removeAttachment: hook gets the removed links through the tx; none removed = no hook", async () => {
    const hit = fakeDb({ deleted: [{ scheduleId: "s1", policyId: "p1" }] });
    let links: unknown;
    let seen: unknown;
    await new OncallService(hit.db as never).removeAttachment({
      targetKind: "system",
      targetId: "sys",
      onWritten: async ({ tx, result }) => {
        seen = tx;
        links = result;
      },
    });
    expect(seen).toBe(hit.tx);
    expect(links).toEqual([{ scheduleId: "s1", policyId: "p1" }]);

    const miss = fakeDb({ deleted: [] });
    let called = false;
    await new OncallService(miss.db as never).removeAttachment({
      targetKind: "system",
      targetId: "sys",
      onWritten: async () => {
        called = true;
      },
    });
    expect(called).toBe(false);
  });
});
