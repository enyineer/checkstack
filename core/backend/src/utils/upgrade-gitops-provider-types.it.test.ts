/**
 * Upgrading GitOps providers of 0.x with the real migrations and the real
 * runner, against a real Postgres, while another connection keeps reading them
 * as a 0.x instance does. Migration 0007 writes type ids that instance misreads
 * and 0009 restores the old ones, so nobody may ever see the state in between.
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { prepareRuntimeMigrationsFolder } from "@checkstack/backend-api/host";
import { z } from "zod";
import { runPluginMigrations } from "./run-plugin-migrations";

setDefaultTimeout(60_000);

const GITOPS_MIGRATIONS = path.resolve(
  import.meta.dir,
  "../../../gitops-backend/drizzle",
);
const LAST_OF_0X = "0002_far_lady_vermin";
const QUALIFYING = "0007_pale_gargoyle";
const RESTORING = "0009_narrow_sunspot";

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string() })),
});

/** Every migration of the chain, so a new one needs no change here. */
const ALL_MIGRATIONS = journalSchema.parse(
  JSON.parse(
    readFileSync(path.join(GITOPS_MIGRATIONS, "meta", "_journal.json"), "utf8"),
  ),
).entries.length;

type Db = TestDb<Record<string, never>>;

describe.skipIf(!isIntegrationEnabled())(
  "upgrading GitOps providers of 0.x (Postgres)",
  () => {
    const folders: string[] = [];
    const dbs: Db[] = [];

    afterEach(async () => {
      for (const db of dbs.splice(0)) await db.dispose();
      for (const dir of folders.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    /** The chain as the host prepares it, optionally only up to `until`. */
    function migrationsCopy({ until }: { until?: string } = {}): string {
      const prepared = prepareRuntimeMigrationsFolder({
        migrationsFolder: GITOPS_MIGRATIONS,
      });
      const dir = mkdtempSync(path.join(tmpdir(), "gitops-chain-"));
      folders.push(dir, prepared.folder);
      cpSync(prepared.folder, dir, { recursive: true });
      if (until) {
        const file = path.join(dir, "meta", "_journal.json");
        const journal = journalSchema.parse(JSON.parse(readFileSync(file, "utf8")));
        const last = journal.entries.findIndex((entry) => entry.tag === until);
        expect(last).toBeGreaterThan(0);
        journal.entries.splice(last + 1);
        writeFileSync(file, JSON.stringify(journal));
      }
      return dir;
    }

    async function installAt(until: string): Promise<Db> {
      const db = await withTestDb({
        schema: {},
        migrationsFolder: migrationsCopy({ until }),
      });
      dbs.push(db);
      await db.pool.query(
        `INSERT INTO "providers" ("id", "type", "target", "path_pattern")
         VALUES ('p1', 'github', 'org', '*.yaml'), ('p2', 'gitlab', 'org', '*.yaml')`,
      );
      return db;
    }

    const upgrade = ({ db, folder }: { db: Db; folder: string }) =>
      runPluginMigrations({
        pool: db.openPool().pool,
        migrationsFolder: folder,
        migrationsSchema: db.schema,
      });

    async function readTypes(db: Db): Promise<string[]> {
      const { rows } = await db.pool.query<{ type: string }>(
        `SELECT "type" FROM "providers" ORDER BY "id"`,
      );
      return rows.map((row) => row.type);
    }

    async function appliedCount(db: Db): Promise<number> {
      const { rows } = await db.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM "__drizzle_migrations"`,
      );
      return rows[0]?.count ?? 0;
    }

    /**
     * Upgrade while a second connection reads the types all the time. A third
     * one holds a read lock on "provenance", which stops the upgrade between
     * 0007 and 0009 until the reader had its chance.
     */
    async function upgradeWhilePolling({
      db,
      folder,
    }: {
      db: Db;
      folder: string;
    }): Promise<{ failure: unknown; seen: Set<string> }> {
      const seen = new Set<string>();
      const blocker = await db.openPool({ max: 1 }).pool.connect();
      await blocker.query(`BEGIN`);
      await blocker.query(`LOCK TABLE "provenance" IN ACCESS SHARE MODE`);

      let running = true;
      let failure: unknown;
      const run = upgrade({ db, folder })
        .catch((error: unknown) => {
          failure = error;
        })
        .finally(() => {
          running = false;
        });
      const polling = (async () => {
        while (running) {
          for (const type of await readTypes(db)) seen.add(type);
        }
      })();

      try {
        let waiting = false;
        while (running && !waiting) {
          const { rows } = await db.pool.query<{ waiting: boolean }>(
            `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND relation = '"provenance"'::regclass) AS waiting`,
          );
          waiting = rows[0]?.waiting ?? false;
        }
        expect(waiting).toBe(true);
        await Bun.sleep(200);
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
      }
      await run;
      await polling;
      for (const type of await readTypes(db)) seen.add(type);
      return { failure, seen };
    }

    it("never shows a qualified type to another connection", async () => {
      const db = await installAt(LAST_OF_0X);
      const { failure, seen } = await upgradeWhilePolling({
        db,
        folder: migrationsCopy(),
      });
      expect(failure).toBeUndefined();
      expect([...seen].toSorted()).toEqual(["github", "gitlab"]);
      expect(await readTypes(db)).toEqual(["github", "gitlab"]);
      expect(await appliedCount(db)).toBe(ALL_MIGRATIONS);
    });

    it("leaves none behind when the run fails before the end, and continues on the next start", async () => {
      const db = await installAt(LAST_OF_0X);
      const broken = migrationsCopy();
      writeFileSync(
        path.join(broken, `${RESTORING}.sql`),
        `SELECT 1 / 0 AS "stops_here";`,
      );
      const { failure, seen } = await upgradeWhilePolling({ db, folder: broken });
      expect(failure).toBeInstanceOf(Error);
      expect([...seen].toSorted()).toEqual(["github", "gitlab"]);
      // What comes before the range is committed one by one, as always.
      expect(await appliedCount(db)).toBe(7);

      await upgrade({ db, folder: migrationsCopy() });
      expect(await readTypes(db)).toEqual(["github", "gitlab"]);
      expect(await appliedCount(db)).toBe(ALL_MIGRATIONS);
    });

    it("finishes a database that already has a part of the range", async () => {
      const db = await installAt(QUALIFYING);
      await db.pool.query(
        `UPDATE "providers" SET "type" = 'gitops-' || "type" || '.' || "type"`,
      );
      const broken = migrationsCopy();
      appendFileSync(
        path.join(broken, `${RESTORING}.sql`),
        `\n--> statement-breakpoint\nSELECT 1 / 0;`,
      );
      await expect(upgrade({ db, folder: broken })).rejects.toThrow();
      expect(await appliedCount(db)).toBe(8);

      await upgrade({ db, folder: migrationsCopy() });
      expect(await readTypes(db)).toEqual(["github", "gitlab"]);
      expect(await appliedCount(db)).toBe(ALL_MIGRATIONS);
    });
  },
);
