import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PoolClient } from "pg";
import { z } from "zod";

/**
 * Notices a migration that was changed after this database ran it.
 *
 * Drizzle decides what to run by comparing timestamps only, so an edited
 * migration is skipped without a word and every query on the columns it was
 * meant to add fails later. Drizzle does store a hash, but of the SQL as it was
 * executed (the host strips schema prefixes and builds indexes online), which
 * cannot be compared with the shipped file. The host therefore keeps its own
 * digest of the shipped file next to Drizzle's table, in the plugin's schema.
 */
const FILES_TABLE = "__checkstack_migration_files";

const journalSchema = z.object({
  entries: z.array(z.object({ when: z.number(), tag: z.string() })),
});

export interface MigrationFile {
  tag: string;
  when: number;
  digest: string;
}

/** The migrations a folder ships, oldest first. Empty for a folder without a journal. */
export function readMigrationFiles({
  migrationsFolder,
}: {
  migrationsFolder: string;
}): MigrationFile[] {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  if (!fs.existsSync(journalPath)) return [];
  const journal = journalSchema.parse(
    JSON.parse(fs.readFileSync(journalPath, "utf8")),
  );
  return journal.entries.map(({ when, tag }) => ({
    tag,
    when,
    digest: createHash("sha256")
      .update(fs.readFileSync(path.join(migrationsFolder, `${tag}.sql`)))
      .digest("hex"),
  }));
}

export interface MigrationDrift {
  /** Applied here before, and different now. */
  edited: string[];
  /** Older than the newest applied one, and never applied here. */
  skipped: string[];
}

/** Compare what a folder ships with what a database has applied. Pure. */
export function findMigrationDrift({
  files,
  applied,
  recorded,
}: {
  files: readonly MigrationFile[];
  /** `created_at` of every row in Drizzle's table. */
  applied: ReadonlySet<number>;
  /** `created_at` -> digest of the file as it was when it was applied. */
  recorded: ReadonlyMap<number, string>;
}): MigrationDrift {
  const newest = Math.max(0, ...applied);
  return {
    edited: files
      .filter((file) => {
        const digest = recorded.get(file.when);
        return digest !== undefined && digest !== file.digest;
      })
      .map((file) => file.tag),
    skipped: files
      .filter((file) => !applied.has(file.when) && file.when < newest)
      .map((file) => file.tag),
  };
}

/** Read the applied migrations of `schema`. Empty on a fresh database. */
export async function readAppliedMigrations({
  client,
  schema,
}: {
  client: PoolClient;
  schema: string;
}): Promise<Set<number>> {
  const exists = await client.query<{ present: boolean }>(
    "SELECT to_regclass($1) IS NOT NULL AS present",
    [`"${schema}"."__drizzle_migrations"`],
  );
  if (!exists.rows[0]?.present) return new Set();
  const rows = await client.query<{ created_at: string }>(
    `SELECT created_at FROM "${schema}"."__drizzle_migrations"`,
  );
  return new Set(rows.rows.map((row) => Number(row.created_at)));
}

/**
 * Compare before migrating, and return how to record the digests afterwards
 * (only what really was applied gets one). A database migrated before the host
 * kept digests has none: its files are recorded as they are now, silently.
 */
export async function inspectMigrations({
  client,
  schema,
  migrationsFolder,
}: {
  client: PoolClient;
  schema: string;
  migrationsFolder: string;
}): Promise<{ drift: MigrationDrift; record: () => Promise<void> }> {
  const files = readMigrationFiles({ migrationsFolder });
  await client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}"."${FILES_TABLE}" ("created_at" bigint PRIMARY KEY, "digest" text NOT NULL)`,
  );
  const stored = await client.query<{ created_at: string; digest: string }>(
    `SELECT created_at, digest FROM "${schema}"."${FILES_TABLE}"`,
  );
  const recorded = new Map(
    stored.rows.map((row) => [Number(row.created_at), row.digest]),
  );
  const drift = findMigrationDrift({
    files,
    applied: await readAppliedMigrations({ client, schema }),
    recorded,
  });
  return {
    drift,
    record: async () => {
      const applied = await readAppliedMigrations({ client, schema });
      for (const file of files) {
        if (!applied.has(file.when) || recorded.has(file.when)) continue;
        await client.query(
          `INSERT INTO "${schema}"."${FILES_TABLE}" ("created_at", "digest") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [file.when, file.digest],
        );
      }
    },
  };
}
