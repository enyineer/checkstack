import type pg from "pg";

/** The rows of one read, for the seeds and lookups that go to the throwaway database directly. */
export async function queryRows<T>({ pool, sql, params = [] }: { pool: pg.Pool; sql: string; params?: unknown[] }): Promise<T[]> {
  const result = await pool.query(sql, params);
  return result.rows as T[];
}
