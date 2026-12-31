import type { Pool } from "pg";

const DATABASE_NAME = /^[a-z0-9_]+$/;

/**
 * Drop a throwaway test database once every session on it has gone.
 *
 * `DROP DATABASE ... WITH (FORCE)` terminates whatever is still connected. A
 * `pg` pool that has just been `end()`ed can still hold a socket that is
 * closing; when the server kills that backend, the client receives a 57P01
 * ("terminating connection due to administrator command") error event after
 * the pool removed its listener, and Bun reports it as an unhandled error that
 * fails the whole run. So this waits (bounded) for the sessions to disconnect
 * on their own and only then drops; FORCE remains the fallback for a session
 * that really is stuck (e.g. a crashed child process).
 */
export async function dropTestDatabase({
  pool,
  name,
  timeoutMs = 10_000,
}: {
  /** A pool connected to a DIFFERENT database on the same server. */
  pool: Pool;
  name: string;
  timeoutMs?: number;
}): Promise<void> {
  if (!DATABASE_NAME.test(name)) {
    throw new Error(`Invalid test database name: ${name}`);
  }
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { rows } = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [name],
    );
    if ((rows[0]?.n ?? 0) === 0 || Date.now() >= deadline) break;
    await Bun.sleep(50);
  }
  await pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}
