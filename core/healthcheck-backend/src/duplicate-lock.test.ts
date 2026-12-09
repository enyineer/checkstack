import { describe, expect, it } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { withDuplicateLock } from "./duplicate-lock";

const dialect = new PgDialect();

function fakeDatabase() {
  const events: string[] = [];
  const database = {
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      events.push("begin");
      const result = await fn({
        execute: async (query: SQL) => {
          const { params } = dialect.sqlToQuery(query);
          events.push(`lock:${String(params[0])}`);
        },
      });
      events.push("end");
      return result;
    },
  };
  return { database: database as never, events };
}

describe("withDuplicateLock", () => {
  it("runs directly, without a transaction, when there are no keys", async () => {
    const { database, events } = fakeDatabase();
    const result = await withDuplicateLock({
      database,
      keys: [],
      run: async () => "ok",
    });
    expect(result).toBe("ok");
    expect(events).toEqual([]);
  });

  it("takes one lock per distinct key, sorted, and runs inside the transaction", async () => {
    const { database, events } = fakeDatabase();
    await withDuplicateLock({
      database,
      keys: ["b", "a", "b"],
      run: async () => {
        events.push("run");
      },
    });
    expect(events).toEqual([
      "begin",
      "lock:healthcheck.duplicate:a",
      "lock:healthcheck.duplicate:b",
      "run",
      "end",
    ]);
  });

  it("propagates a failure of the guarded work", async () => {
    const { database } = fakeDatabase();
    await expect(
      withDuplicateLock({
        database,
        keys: ["a"],
        run: async () => {
          throw new Error("conflict");
        },
      }),
    ).rejects.toThrow("conflict");
  });
});
