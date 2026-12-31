import { describe, it, expect } from "bun:test";
import type { PoolClient } from "pg";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { runPluginMigrations } from "./run-plugin-migrations";

type MigrationDb = NodePgDatabase<Record<string, unknown>>;

/**
 * A fake pooled client that records the SQL it runs and whether it was
 * released, modeling the bits of `pg.PoolClient` the helper touches.
 */
function makeFakeClient() {
  const queries: string[] = [];
  let released = false;
  const client = {
    query: async (text: string) => {
      queries.push(text);
      return { rows: [] };
    },
    release: () => {
      released = true;
    },
  };
  return {
    client: client as unknown as PoolClient,
    queries,
    isReleased: () => released,
  };
}

/** A relocation step that does nothing (keeps tests off the filesystem/db). */
const noopRelocate = async () => {};

/** No online index builds / no advisory lock: keeps these tests on the SQL they pin. */
const noOnline = {
  buildIndexesOnline: async () => [],
  inspect: async () => ({
    drift: { edited: [], skipped: [] },
    record: async () => {},
  }),
  migrationLock: { acquire: async () => {}, release: async () => {} },
};

describe("runPluginMigrations", () => {
  it("looks for left-over tables in public only for a plugin that ships with the platform", async () => {
    for (const { runtimeInstalled, expected } of [
      { runtimeInstalled: true, expected: 0 },
      { runtimeInstalled: false, expected: 1 },
    ]) {
      let relocations = 0;
      await runPluginMigrations({
        pool: { connect: async () => makeFakeClient().client },
        migrationsFolder: "/x",
        migrationsSchema: "plugin_x",
        runtimeInstalled,
        relocateLegacyObjects: async () => {
          relocations++;
        },
        ...noOnline,
        createMigrationDb: () => ({}) as unknown as MigrationDb,
        migrate: async () => {},
      });
      expect(relocations).toBe(expected);
    }
  });

  it("runs the migrator on a single pinned connection with a strict search_path set first", async () => {
    const { client, queries, isReleased } = makeFakeClient();

    let connectCount = 0;
    const pool = {
      connect: async () => {
        connectCount++;
        return client;
      },
    };

    const fakeDb = { __fake: true } as unknown as MigrationDb;
    let dbPassedToMigrate: unknown;
    let clientPassedToFactory: PoolClient | undefined;
    let queriesBeforeMigrate: string[] = [];

    await runPluginMigrations({
      pool,
      migrationsFolder: "/plugins/healthcheck/drizzle",
      migrationsSchema: "plugin_healthcheck",
      relocateLegacyObjects: noopRelocate,
      ...noOnline,
      ...noOnline,
      createMigrationDb: (c) => {
        clientPassedToFactory = c;
        return fakeDb;
      },
      migrate: async (db, config) => {
        dbPassedToMigrate = db;
        queriesBeforeMigrate = [...queries];
        expect(config.migrationsFolder).toBe("/plugins/healthcheck/drizzle");
        expect(config.migrationsSchema).toBe("plugin_healthcheck");
      },
    });

    // Exactly ONE connection is checked out: the SET and the migration must
    // share a physical connection, which was the whole bug.
    expect(connectCount).toBe(1);

    // The migrator runs against a Drizzle instance bound to that same pinned
    // client.
    expect(clientPassedToFactory).toBe(client);
    expect(dbPassedToMigrate).toBe(fakeDb);

    // The plugin schema is created BEFORE search_path points at it (so new
    // objects can never fall through to `public`), and the search_path is
    // STRICT - plugin schema only, no `public` fallback.
    expect(queriesBeforeMigrate).toEqual([
      'CREATE SCHEMA IF NOT EXISTS "plugin_healthcheck"',
      'SET search_path = "plugin_healthcheck"',
    ]);

    // Afterwards the connection is reset and returned to the pool.
    expect(queries.at(-1)).toBe("SET search_path = public");
    expect(isReleased()).toBe(true);
  });

  it("relocates legacy public objects after creating the schema and before setting search_path / migrating", async () => {
    const { client, queries } = makeFakeClient();
    const pool = { connect: async () => client };

    const events: string[] = [];
    let schemaPassedToRelocate: string | undefined;
    let folderPassedToRelocate: string | undefined;
    let clientPassedToRelocate: PoolClient | undefined;

    await runPluginMigrations({
      pool,
      migrationsFolder: "/plugins/healthcheck/drizzle",
      migrationsSchema: "plugin_healthcheck",
      relocateLegacyObjects: async ({ client: c, schema, migrationsFolder }) => {
        clientPassedToRelocate = c;
        schemaPassedToRelocate = schema;
        folderPassedToRelocate = migrationsFolder;
        events.push(`relocate@${queries.length}`);
      },
      ...noOnline,
      createMigrationDb: () => ({}) as unknown as MigrationDb,
      migrate: async () => {
        events.push(`migrate@${queries.length}`);
      },
    });

    // Relocation runs on the same pinned client, with the plugin schema and
    // the plugin's own migrations folder.
    expect(clientPassedToRelocate).toBe(client);
    expect(schemaPassedToRelocate).toBe("plugin_healthcheck");
    expect(folderPassedToRelocate).toBe("/plugins/healthcheck/drizzle");

    // Ordering: CREATE SCHEMA, then relocate, then SET search_path, then migrate.
    // After CREATE SCHEMA only (1 query) relocate runs; after the SET (2
    // queries) migrate runs.
    expect(events).toEqual(["relocate@1", "migrate@2"]);
    expect(queries).toEqual([
      'CREATE SCHEMA IF NOT EXISTS "plugin_healthcheck"',
      'SET search_path = "plugin_healthcheck"',
      "SET search_path = public",
    ]);
  });

  it("uses a strict plugin-only search_path with no `public` fallback", async () => {
    const { client, queries } = makeFakeClient();
    const pool = { connect: async () => client };

    await runPluginMigrations({
      pool,
      migrationsFolder: "/x",
      migrationsSchema: "plugin_healthcheck",
      relocateLegacyObjects: noopRelocate,
      ...noOnline,
      createMigrationDb: () => ({}) as unknown as MigrationDb,
      migrate: async () => {},
    });

    const setStatement = queries.find(
      (q) => q.startsWith("SET search_path =") && q.includes("plugin_healthcheck"),
    );
    expect(setStatement).toBe('SET search_path = "plugin_healthcheck"');
    expect(setStatement).not.toContain("public");
  });

  it("resets search_path and releases the connection even when the migrator throws", async () => {
    const { client, queries, isReleased } = makeFakeClient();
    const pool = { connect: async () => client };
    const boom = new Error("migration failed");

    await expect(
      runPluginMigrations({
        pool,
        migrationsFolder: "/x",
        migrationsSchema: "plugin_x",
        relocateLegacyObjects: noopRelocate,
        ...noOnline,
      ...noOnline,
        createMigrationDb: () => ({}) as unknown as MigrationDb,
        migrate: async () => {
          throw boom;
        },
      }),
    ).rejects.toThrow("migration failed");

    expect(queries.at(-1)).toBe("SET search_path = public");
    expect(isReleased()).toBe(true);
  });

  it("never touches anything but connect() on the pool (no session SET on the shared pool)", async () => {
    const { client } = makeFakeClient();
    const pool = { connect: async () => client };

    await runPluginMigrations({
      pool,
      migrationsFolder: "/x",
      migrationsSchema: "plugin_x",
      relocateLegacyObjects: noopRelocate,
      ...noOnline,
      createMigrationDb: () => ({}) as unknown as MigrationDb,
      migrate: async () => {},
    });

    // The pool surface the helper depends on is exactly `connect`; everything
    // else (CREATE SCHEMA, relocation, SET search_path, the migration itself)
    // happens on the checked-out client. If this contract ever widens, the
    // regression that motivated the pinned connection could creep back in.
    expect(Object.keys(pool)).toEqual(["connect"]);
  });
});

describe("runPluginMigrations: lock and online index builds", () => {
  it("holds the migration lock around relocation, online builds and the migrator, then releases it", async () => {
    const { client, isReleased } = makeFakeClient();
    const pool = { connect: async () => client };
    const events: string[] = [];

    await runPluginMigrations({
      pool,
      migrationsFolder: "/runtime-copy",
      migrationsSchema: "plugin_healthcheck",
      migrationLock: {
        acquire: async ({ schema }) => {
          events.push(`lock:${schema}`);
        },
        release: async ({ schema }) => {
          events.push(`unlock:${schema}`);
        },
      },
      relocateLegacyObjects: async () => {
        events.push("relocate");
      },
      buildIndexesOnline: async ({ schema, migrationsFolder }) => {
        events.push(`online:${schema}:${migrationsFolder}`);
        return [];
      },
      createMigrationDb: () => ({}) as unknown as MigrationDb,
      migrate: async () => {
        events.push("migrate");
      },
    });

    expect(events).toEqual([
      "lock:plugin_healthcheck",
      "relocate",
      "online:plugin_healthcheck:/runtime-copy",
      "migrate",
      "unlock:plugin_healthcheck",
    ]);
    expect(isReleased()).toBe(true);
  });

  it("releases the lock when the migrator throws", async () => {
    const { client } = makeFakeClient();
    const pool = { connect: async () => client };
    const events: string[] = [];

    await expect(
      runPluginMigrations({
        pool,
        migrationsFolder: "/x",
        migrationsSchema: "plugin_x",
        migrationLock: {
          acquire: async () => {
            events.push("lock");
          },
          release: async () => {
            events.push("unlock");
          },
        },
        relocateLegacyObjects: noopRelocate,
        buildIndexesOnline: async () => [],
  inspect: async () => ({
    drift: { edited: [], skipped: [] },
    record: async () => {},
  }),
        createMigrationDb: () => ({}) as unknown as MigrationDb,
        migrate: async () => {
          throw new Error("boom");
        },
      }),
    ).rejects.toThrow("boom");

    expect(events).toEqual(["lock", "unlock"]);
  });

  it("destroys the connection when the lock cannot be released", async () => {
    const { client } = makeFakeClient();
    let releaseArg: unknown = "unset";
    (client as unknown as { release: (arg?: unknown) => void }).release = (
      arg?: unknown,
    ) => {
      releaseArg = arg;
    };

    await runPluginMigrations({
      pool: { connect: async () => client },
      migrationsFolder: "/x",
      migrationsSchema: "plugin_x",
      migrationLock: {
        acquire: async () => {},
        release: async () => {
          throw new Error("unlock failed");
        },
      },
      relocateLegacyObjects: noopRelocate,
      buildIndexesOnline: async () => [],
  inspect: async () => ({
    drift: { edited: [], skipped: [] },
    record: async () => {},
  }),
      createMigrationDb: () => ({}) as unknown as MigrationDb,
      migrate: async () => {},
    });

    expect(releaseArg).toBe(true);
  });
});
