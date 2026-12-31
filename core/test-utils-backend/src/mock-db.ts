import { mock } from "bun:test";

/**
 * Creates a mock Drizzle database instance suitable for unit testing.
 * This mock supports the most common query patterns:
 * - select().from()
 * - select().from().where()
 * - select().from().where().limit()
 * - insert().values()
 * - insert().values().onConflictDoUpdate()
 * - insert().values().onConflictDoNothing()
 * - update().set().where()
 * - delete().where()
 *
 * @returns A mock database object that can be used in place of a real Drizzle database
 *
 * @example
 * ```typescript
 * const mockDb = createMockDb();
 * const rows = await mockDb.select().from();
 * ```
 */
export function createMockDb() {
  const createSelectChain = () => {
    const whereResult = Object.assign(Promise.resolve([]), {
      limit: mock(() => Promise.resolve([])),
      orderBy: mock(function () {
        return Object.assign(Promise.resolve([]), {
          limit: mock(() => Promise.resolve([])),
        });
      }),
    });
    const innerJoinResult = Object.assign(Promise.resolve([]), {
      where: mock(() => whereResult),
      leftJoin: mock(function () {
        return Object.assign(Promise.resolve([]), {
          where: mock(() => whereResult),
        });
      }),
    });
    const fromResult = Object.assign(Promise.resolve([]), {
      where: mock(() => whereResult),
      innerJoin: mock(() => innerJoinResult),
      leftJoin: mock(() => innerJoinResult),
      groupBy: mock(function () {
        return Object.assign(Promise.resolve([]), {
          as: mock(() => ({})), // For subquery aliasing
        });
      }),
    });
    return {
      from: mock(() => fromResult),
    };
  };

  const db = {
    select: mock(() => createSelectChain()),
    insert: mock(() => ({
      values: mock(() => ({
        onConflictDoUpdate: mock(() => Promise.resolve()),
        onConflictDoNothing: mock(() => Promise.resolve()),
        returning: mock(() => Promise.resolve([])),
      })),
    })),
    update: mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
        returning: mock(() => Promise.resolve([])),
      })),
    })),
    delete: mock(() => ({
      where: mock(() => Promise.resolve()),
    })),
    execute: mock(() => Promise.resolve()),
  };
  return withTransactionMock(db);
}

/**
 * Add a `.transaction(cb)` passthrough to a mock database so it matches the
 * scoped-db contract used by production code.
 *
 * The real scoped-db proxy exposes `.transaction(cb)`, injecting
 * `SET LOCAL search_path` ONCE at transaction start and running `cb` against a
 * transaction handle (see `withScopedTransaction`). This mirrors that by
 * invoking `cb` with the SAME mock db, so a batched read/write group resolves
 * through the identical stubbed query chains (preserving any per-call ordering
 * state a test's `select` mock keeps). Mutates and returns `db` for ergonomic
 * inline use: `const mockDb = withTransactionMock({ select: mock(...), ... })`.
 */
export function withTransactionMock<T extends object>(
  db: T,
): T & { transaction: (cb: (tx: T) => unknown) => unknown } {
  return Object.assign(db, {
    transaction: mock((cb: (tx: T) => unknown) => cb(db)),
  });
}

/**
 * Creates a mock database module export suitable for use with Bun's mock.module().
 * This includes both the database instance and the admin pool.
 *
 * @returns An object with adminPool and db properties
 *
 * @example
 * ```typescript
 * mock.module("./db", () => createMockDbModule());
 * ```
 */
export function createMockDbModule() {
  return {
    adminPool: { query: mock(() => Promise.resolve()) },
    // Dedicated advisory-lock pool (mirrors the real `db` module's `lockPool`).
    // Shaped as an AdvisoryLockPool: `connect()` yields a client the advisory-
    // lock service drives (query/release/on/off), so a rotation critical section
    // running through the default KeyStore does not crash under the mock.
    lockPool: {
      connect: mock(async () => ({
        query: mock(async () => ({ rows: [] })),
        release: mock(() => {}),
        on: mock(() => {}),
        off: mock(() => {}),
      })),
    },
    db: createMockDb(),
  };
}
