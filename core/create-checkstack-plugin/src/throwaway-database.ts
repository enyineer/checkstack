import { SQL } from "bun";

/**
 * A database of its own for ONE booted Checkstack instance in an integration
 * test. A booted backend runs the core migrations into the `public` schema of
 * whatever `DATABASE_URL` it gets, and other integration files leave tables in
 * the shared CI database's `public` (one even hand-creates `plugin_configs`),
 * which the instance's migration journal knows nothing about: `relation
 * "plugin_configs" already exists`. A fresh database per instance makes the
 * boot independent of every other file and of file order.
 */
export interface ThrowawayDatabase {
  /** Connection string of the new database (same server and credentials as `baseUrl`). */
  readonly url: string;
  readonly name: string;
  /** Evict any connection a still-dying process holds and drop the database. */
  drop(): Promise<void>;
}

export async function createThrowawayDatabase({
  baseUrl,
  prefix,
}: {
  baseUrl: string;
  prefix: string;
}): Promise<ThrowawayDatabase> {
  const name = `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Invalid database name: ${name}`);
  }
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = "/postgres";
  const databaseUrl = new URL(baseUrl);
  databaseUrl.pathname = `/${name}`;

  const withAdmin = async (run: (admin: SQL) => Promise<unknown>) => {
    const admin = new SQL(adminUrl.toString(), { max: 1 });
    try {
      await run(admin);
    } finally {
      await admin.end();
    }
  };
  await withAdmin((admin) => admin.unsafe(`CREATE DATABASE "${name}"`));
  return {
    url: databaseUrl.toString(),
    name,
    drop: () =>
      withAdmin((admin) =>
        admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
      ),
  };
}
