/**
 * Rows a plugin owns on behalf of a parent row (a stream) without a foreign key,
 * because the parent is written to at a high rate. Two tools keep them from
 * outliving it: writers lock the parent for the length of their transaction, and
 * a sweep removes what was left behind.
 *
 * The delete of a parent must remove the parent row FIRST (in the same
 * transaction as, or before, its data): that waits for writers holding the lock,
 * and every later writer finds no parent.
 */

import { eq, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  withScopedTransaction,
  type ScopedQueryRunner,
  type ScopedTransaction,
} from "./scoped-transaction";
import type { SafeDatabase } from "./plugin-system";

/**
 * Lock the parent row `column = id` against deletion until `tx` ends. False when
 * it is gone: write nothing then.
 */
export async function lockParentRow<S extends Record<string, unknown>>({
  tx,
  table,
  column,
  id,
}: {
  tx: ScopedTransaction<S>;
  table: PgTable;
  column: PgColumn;
  id: string;
}): Promise<boolean> {
  const rows = await tx
    .select({ id: column })
    .from(table)
    .where(eq(column, id))
    .for("key share");
  return rows.length > 0;
}

/** Run `write` in a transaction, only while the parent row exists. */
export function writeWhileParentExists<S extends Record<string, unknown>>({
  runner,
  table,
  column,
  id,
  write,
}: {
  runner: ScopedQueryRunner<S>;
  table: PgTable;
  column: PgColumn;
  id: string;
  write: (tx: ScopedTransaction<S>) => Promise<unknown>;
}): Promise<void> {
  return runner.transaction(async (tx) => {
    if (await lockParentRow({ tx, table, column, id })) await write(tx);
  });
}

/**
 * The values of `column` (a child table's parent id) that name no parent row.
 * Steps from one distinct value to the next along the index, so it stays cheap
 * on a large table as long as `column` leads an index.
 */
export async function findOrphanedParentIds<S extends Record<string, unknown>>({
  db,
  table,
  column,
  parentTable,
  parentColumn,
}: {
  db: SafeDatabase<S>;
  table: PgTable;
  column: PgColumn;
  parentTable: PgTable;
  parentColumn: PgColumn;
}): Promise<string[]> {
  const result = await withScopedTransaction({
    db,
    run: (tx) =>
      tx.execute<{ id: string }>(sql`
        WITH RECURSIVE ids(id) AS (
          SELECT min(${column}) FROM ${table}
          UNION ALL
          SELECT (SELECT min(${column}) FROM ${table} WHERE ${column} > ids.id)
          FROM ids WHERE ids.id IS NOT NULL
        )
        SELECT id FROM ids
        WHERE id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM ${parentTable} WHERE ${parentColumn} = ids.id
          )
      `),
  });
  return result.rows.map((row) => row.id);
}
