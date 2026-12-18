import { prepareRuntimeMigrationsFolder } from "@checkstack/backend-api/host";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import {
  type SafeDatabase,
} from "@checkstack/backend-api";

/**
 * A real-Postgres test database, isolated in a throwaway schema, for
 * `*.it.test.ts` query-correctness tests. Use this when the SQL itself is the
 * risk (team-scoping/visibility filters, joins, aggregations) — the
 * `createMockDb()` stub returns canned empty results and cannot verify query
 * shape, so it proves branch logic only, not the SQL.
 *
 * Mirrors `core/e2e/scripts/start-e2e-server.ts` and the existing IT tests'
 * per-run schema isolation: every call creates a uniquely named schema, runs
 * the package's Drizzle migrations into it with a strict `search_path`, hands
 * back a `SafeDatabase` bound to that schema, and tears it all down on
 * `dispose()`.
 */
export interface TestDb<S extends Record<string, unknown>> {
  /** A `SafeDatabase` bound to the isolated schema (relational API omitted). */
  readonly db: SafeDatabase<S>;
  /**
   * The raw `pg` pool behind {@link db}. Every connection resolves the
   * isolated schema first, so raw SQL (seeding a backdated row, reading a
   * column the test asserts on) can use unqualified table names.
   */
  readonly pool: Pool;
  /** The unique, throwaway schema name this database lives in. */
  readonly schema: string;
  /**
   * Open ANOTHER independent pool on the SAME schema, e.g. to simulate a
   * second pod in a cross-pod conformance test. `max` caps the pool's
   * connections (pg's default otherwise). The pool is closed by
   * {@link dispose}.
   */
  openPool(options?: { max?: number }): TestDbPool<S>;
  /** Drop the schema and close every pool. Always call this in `afterAll`/`afterEach`. */
  dispose(): Promise<void>;
}

/** An independent connection pool on a {@link TestDb}'s schema. */
export interface TestDbPool<S extends Record<string, unknown>> {
  readonly db: SafeDatabase<S>;
  readonly pool: Pool;
}

export interface WithTestDbOptions<S extends Record<string, unknown>> {
  /**
   * The package's Drizzle schema object (the `* as schema` import). Passed to
   * `drizzle({ schema })` so the returned `db` is fully typed.
   */
  schema: S;
  /**
   * Absolute path to the package's `drizzle/` migrations folder (the one with
   * the `.sql` files + `meta/`). Run the package generator to keep it in sync;
   * never hand-edit applied migrations (see `.claude/rules/migrations.md`).
   */
  migrationsFolder: string;
  /**
   * Postgres connection string. Defaults to `CHECKSTACK_IT_PG_URL`, matching the
   * existing IT lane + the CI `integration` job.
   */
  connectionString?: string;
  /** Override the generated schema name (mostly for deterministic debugging). */
  schemaName?: string;
}

const DEFAULT_PG_URL = "postgres://checkstack:checkstack@localhost:5432/checkstack";

/**
 * True only when the integration lane is enabled. Suites that use
 * {@link withTestDb} MUST wrap themselves in
 * `describe.skipIf(!isIntegrationEnabled())(...)` (or the `CHECKSTACK_IT`
 * env check) so the default `bun test` never tries to reach a real database.
 */
export function isIntegrationEnabled(): boolean {
  return Boolean(process.env.CHECKSTACK_IT);
}

/**
 * True only when the LOAD-testing lane is explicitly enabled
 * (`CHECKSTACK_LOAD_TESTS=1` in addition to the integration lane). Load
 * guards hammer the machine by design (sustained multi-thousand-rows/s
 * ingest, event-loop pressure probes), so they stay out of `bun run test` and
 * the main integration step: CI runs them in a step of their own, and
 * `bun run test:load` runs them locally when chasing a performance regression.
 */
export function isLoadTestEnabled(): boolean {
  return isIntegrationEnabled() && Boolean(process.env.CHECKSTACK_LOAD_TESTS);
}

/**
 * Provision an isolated, migration-fresh test database. Throws if the
 * integration lane is not enabled, so a misconfigured suite fails loudly
 * instead of silently hitting a developer's working database.
 */
export async function withTestDb<S extends Record<string, unknown>>(
  options: WithTestDbOptions<S>,
): Promise<TestDb<S>> {
  if (!isIntegrationEnabled()) {
    throw new Error(
      "withTestDb() requires CHECKSTACK_IT=1 and a real Postgres. Wrap the " +
        "suite in describe.skipIf(!isIntegrationEnabled()) so the default " +
        "`bun test` lane never reaches a database.",
    );
  }

  const connectionString =
    options.connectionString ??
    process.env.CHECKSTACK_IT_PG_URL ??
    DEFAULT_PG_URL;

  const schema =
    options.schemaName ??
    `it_${crypto.randomUUID().replaceAll("-", "")}`;

  // A dedicated pool whose every connection resolves the throwaway schema
  // first. Binding via the pool `options` keeps the search_path on every
  // physical connection the pool hands out (a session-level SET on a Pool is
  // not guaranteed to land on the same connection a later query checks out).
  const openSchemaPool = ({ max }: { max?: number } = {}): Pool =>
    new Pool({ connectionString, options: `-c search_path=${schema}`, max });
  const pool = openSchemaPool();

  await migrateInto({
    pool,
    schema,
    migrationsFolder: options.migrationsFolder,
  });

  // `drizzle()` returns a NodePgDatabase<S>; SafeDatabase<S> is that minus the
  // relational `query` API. The cast strips it at the type level (the same
  // pattern the existing IT tests use); the scoped-db runtime proxy blocks the
  // relational API in production, and tests simply never call it.
  const bind = (client: Pool): SafeDatabase<S> => {
    const fullDb: NodePgDatabase<S> = drizzle({ client, schema: options.schema });
    return fullDb as unknown as SafeDatabase<S>;
  };
  const db = bind(pool);
  const extraPools: Pool[] = [];

  return {
    db,
    pool,
    schema,
    openPool: ({ max }: { max?: number } = {}) => {
      const extra = openSchemaPool({ max });
      extraPools.push(extra);
      return { db: bind(extra), pool: extra };
    },
    dispose: async () => {
      await Promise.all(extraPools.map((extra) => extra.end()));
      const cleanup = await pool.connect();
      try {
        await cleanup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        cleanup.release();
      }
      await pool.end();
    },
  };
}

/**
 * Open a database on an EXISTING throwaway schema (one another process made
 * with {@link withTestDb}), e.g. a second process that must see the first one's
 * rows. It migrates nothing and drops nothing: `close()` only ends the pool.
 */
export function openExistingTestSchema<S extends Record<string, unknown>>({
  schema,
  schemaName,
  connectionString,
}: {
  schema: S;
  schemaName: string;
  connectionString: string;
}): { db: SafeDatabase<S>; pool: Pool; close: () => Promise<void> } {
  if (!/^[a-z0-9_]+$/.test(schemaName)) {
    throw new Error(`Invalid schema name: ${schemaName}`);
  }
  const pool = new Pool({ connectionString, options: `-c search_path=${schemaName}`, max: 2 });
  const fullDb: NodePgDatabase<S> = drizzle({ client: pool, schema });
  return {
    db: fullDb as unknown as SafeDatabase<S>,
    pool,
    close: () => pool.end(),
  };
}

/**
 * Run the package's migrations into `schema`. The migrator must run with the
 * schema present and the search_path pinned to a single connection (Drizzle
 * wraps all pending migrations in one transaction), mirroring
 * runPluginMigrations(). It uses the SAME prepared folder the runtime uses
 * (`"public".` references stripped), so a migration that only works through
 * the runtime's rewrite fails here too, and one that passes here passes at
 * startup.
 */
async function migrateInto({
  pool,
  schema,
  migrationsFolder,
}: {
  pool: Pool;
  schema: string;
  migrationsFolder: string;
}): Promise<void> {
  const prepared = prepareRuntimeMigrationsFolder({ migrationsFolder });
  const migrationClient = await pool.connect();
  try {
    await migrationClient.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await migrationClient.query(`SET search_path = "${schema}"`);
    await migrate(drizzle(migrationClient), {
      migrationsFolder: prepared.folder,
      migrationsSchema: schema,
    });
  } finally {
    migrationClient.release();
    prepared.cleanup();
  }
}
