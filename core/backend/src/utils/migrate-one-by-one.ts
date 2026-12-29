import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { groupByCommit, type CommitTogetherRange } from "./commit-together";

/**
 * Drizzle's `migrate()`, but each migration in a transaction of its own, except
 * for the ranges a package declares in `commit-together.json`.
 *
 * Drizzle runs all pending ones in a single transaction. A table that the first
 * one alters then stays locked, for reads too, until the last one has rewritten
 * its rows, and the replicas of the older version wait for all of it. The
 * records are the same, so either can continue what the other began.
 */
export async function migrateOneByOne(
  db: NodePgDatabase<Record<string, unknown>>,
  config: {
    migrationsFolder: string;
    migrationsSchema: string;
    commitTogether: readonly CommitTogetherRange[];
  },
): Promise<void> {
  const schema = sql.identifier(config.migrationsSchema);
  const table = sql`${schema}.${sql.identifier("__drizzle_migrations")}`;
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await db.execute(
    sql`CREATE TABLE IF NOT EXISTS ${table} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`,
  );
  const { rows } = await db.execute<{ created_at: string | null }>(
    sql`SELECT created_at FROM ${table} ORDER BY created_at DESC LIMIT 1`,
  );
  const last = rows[0];
  const pending = readMigrationFiles(config).filter(
    ({ folderMillis }) => !last || Number(last.created_at) < folderMillis,
  );
  const groups = groupByCommit({ pending, ranges: config.commitTogether });
  for (const group of groups) {
    await db.transaction(async (tx) => {
      for (const { sql: statements, hash, folderMillis } of group) {
        for (const statement of statements) await tx.execute(sql.raw(statement));
        await tx.execute(
          sql`INSERT INTO ${table} ("hash", "created_at") VALUES (${hash}, ${folderMillis})`,
        );
      }
    });
  }
}
