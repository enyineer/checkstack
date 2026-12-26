import { describe, expect, it } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { MAX_COUNTER_KEYS_PER_DAY } from "./caps";
import { DROPPED_KEY } from "./counter-keys";
import type * as schema from "./schema";
import { capLockKey, createDbUsageStore } from "./store";

const dialect = new PgDialect();

/**
 * A fake database that records the ORDER of the statements a transaction runs
 * and serializes concurrent transactions only through the advisory lock, the
 * way Postgres does. The counts it returns come from `storedKeys`.
 */
function createFakeDb({ storedKeys }: { storedKeys: string[] }) {
  const events: string[] = [];
  let lockHeld: Promise<void> = Promise.resolve();
  const inserted: Array<Record<string, unknown> & { key: string }> = [];

  const makeTx = ({ release }: { release: () => void }) => {
    let locked = false;
    return {
      release,
      tx: {
        execute: async (query: SQL) => {
          const text = dialect.sqlToQuery(query);
          events.push(`lock:${text.sql.includes("pg_advisory_xact_lock") ? "advisory" : "other"}:${String(text.params[0])}`);
          locked = true;
        },
        select: (fields?: Record<string, unknown>) => ({
          from: () => ({
            where: async () => {
              events.push(locked ? "read-after-lock" : "read-BEFORE-lock");
              return fields && "n" in fields
                ? [{ n: storedKeys.length }]
                : storedKeys.map((key) => ({ key }));
            },
          }),
        }),
        insert: () => ({
          values: (rows: Array<Record<string, unknown> & { key: string }>) => ({
            onConflictDoUpdate: async () => {
              events.push("insert");
              inserted.push(...rows);
            },
          }),
        }),
      },
    };
  };

  const db = {
    transaction: async <T>(callback: (tx: unknown) => Promise<T>): Promise<T> => {
      // The advisory lock is taken by the callback itself; model the blocking
      // by chaining transactions: the next one starts when the previous ends.
      const previous = lockHeld;
      let release: () => void = () => {};
      lockHeld = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      const { tx } = makeTx({ release });
      try {
        return await callback(tx);
      } finally {
        release();
      }
    },
  } as unknown as SafeDatabase<typeof schema>;
  return { db, events, inserted };
}

describe("db usage store: per-day cap", () => {
  it("takes the per-day advisory lock BEFORE counting, so pods cannot both pass the check", async () => {
    const { db, events } = createFakeDb({ storedKeys: [] });
    const store = createDbUsageStore({ db });
    await store.incrementCounters({
      day: "2026-03-05",
      rows: [{ key: "f:catalog.a", count: 1 }],
    });
    expect(events[0]).toBe(
      `lock:advisory:${capLockKey({ table: "counters", day: "2026-03-05" })}`,
    );
    expect(events.indexOf("read-after-lock")).toBeGreaterThan(0);
    expect(events).not.toContain("read-BEFORE-lock");
    expect(events.at(-1)).toBe("insert");
  });

  it("locks per table and day, so other days and the error table do not contend", () => {
    expect(capLockKey({ table: "counters", day: "2026-03-05" })).not.toBe(
      capLockKey({ table: "counters", day: "2026-03-06" }),
    );
    expect(capLockKey({ table: "counters", day: "2026-03-05" })).not.toBe(
      capLockKey({ table: "errors", day: "2026-03-05" }),
    );
  });

  it("drops new keys beyond the cap, reports how many, and keeps updates to stored keys", async () => {
    const storedKeys = Array.from(
      { length: MAX_COUNTER_KEYS_PER_DAY - 1 },
      (_, index) => `f:catalog.k${index}`,
    );
    const { db, inserted } = createFakeDb({ storedKeys });
    const store = createDbUsageStore({ db });
    const result = await store.incrementCounters({
      day: "2026-03-05",
      rows: [
        { key: "f:catalog.k0", count: 5 }, // stored: always updated
        { key: "f:catalog.new1", count: 1 }, // the one slot left
        { key: "f:catalog.new2", count: 1 }, // over the cap
        { key: "f:catalog.new3", count: 1 }, // over the cap
      ],
    });
    expect(result).toEqual({ dropped: 2 });
    expect(inserted.map((row) => row.key).toSorted()).toEqual([
      "f:catalog.k0",
      "f:catalog.new1",
    ]);
  });

  it("always admits the dropped-counter row, even on a full day", async () => {
    const storedKeys = Array.from(
      { length: MAX_COUNTER_KEYS_PER_DAY },
      (_, index) => `f:catalog.k${index}`,
    );
    const { db, inserted } = createFakeDb({ storedKeys });
    const store = createDbUsageStore({ db });
    const result = await store.incrementCounters({
      day: "2026-03-05",
      rows: [{ key: DROPPED_KEY, count: 9 }],
    });
    expect(result).toEqual({ dropped: 0 });
    expect(inserted).toEqual([{ day: "2026-03-05", key: DROPPED_KEY, count: 9 }]);
  });

  it("serializes concurrent batches: the second sees the first's rows", async () => {
    // Two "pods" each try to add 1000 new keys to a day that has room for
    // 1500: with the lock the day ends at exactly the cap, never over it.
    const rows = (prefix: string) =>
      Array.from({ length: 1000 }, (_, index) => ({
        key: `f:catalog.${prefix}${index}`,
        count: 1,
      }));
    const stored: string[] = [];
    const { db: base } = createFakeDb({ storedKeys: [] });
    const db = {
      transaction: async <T>(callback: (tx: unknown) => Promise<T>) =>
        (base as unknown as { transaction: typeof base.transaction }).transaction(
          async (tx: unknown) => {
            const fake = tx as {
              select: (f?: Record<string, unknown>) => unknown;
              insert: unknown;
              execute: unknown;
            };
            const wrapped = {
              ...fake,
              select: (fields?: Record<string, unknown>) => ({
                from: () => ({
                  where: async () =>
                    fields && "n" in fields
                      ? [{ n: stored.length }]
                      : stored.map((key) => ({ key })),
                }),
              }),
              insert: () => ({
                values: (batch: Array<{ key: string }>) => ({
                  onConflictDoUpdate: async () => {
                    for (const row of batch) {
                      if (!stored.includes(row.key)) stored.push(row.key);
                    }
                  },
                }),
              }),
            };
            return callback(wrapped);
          },
        ),
    } as unknown as SafeDatabase<typeof schema>;
    const store = createDbUsageStore({ db });
    const [a, b] = await Promise.all([
      store.incrementCounters({ day: "2026-03-05", rows: rows("a") }),
      store.incrementCounters({ day: "2026-03-05", rows: rows("b") }),
    ]);
    expect(stored.length).toBe(MAX_COUNTER_KEYS_PER_DAY);
    expect(a.dropped + b.dropped).toBe(2000 - MAX_COUNTER_KEYS_PER_DAY);
  });
});
