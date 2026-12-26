/**
 * Core migrations under concurrent boot, against a real Postgres.
 *
 * N pods start together against ONE database. Without a lock, two of them both
 * see the whole chain pending and race `CREATE TABLE`: the loser dies with
 * `relation "..." already exists`. `runCoreMigrations` serializes the pass with
 * a session advisory lock, so every pod succeeds and the chain is applied once.
 *
 * Gated behind `CHECKSTACK_IT=1`; the server comes from `CHECKSTACK_IT_PG_URL`.
 * Each test runs in a DATABASE of its own (the core chain writes `public`).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dropTestDatabase } from "@checkstack/test-utils-backend";
import { Pool } from "pg";
import { runCoreMigrations } from "./run-core-migrations";

const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);
const baseUrl =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const PODS = 4;

const journalLength = (): number =>
  (
    JSON.parse(
      fs.readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8"),
    ) as { entries: unknown[] }
  ).entries.length;

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "core migrations on concurrent boot (real Postgres)",
  () => {
    const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    const databases: string[] = [];
    let admin: Pool;

    const urlFor = ({ database }: { database: string }): string => {
      const url = new URL(baseUrl);
      url.pathname = `/${database}`;
      return url.toString();
    };
    const freshDatabase = async ({ label }: { label: string }): Promise<string> => {
      const name = `it_core_mig_${label}_${suffix}`;
      await admin.query(`CREATE DATABASE "${name}"`);
      databases.push(name);
      return name;
    };
    /** One pod: its own pool, its own boot. */
    const bootPod = async ({ database }: { database: string }) => {
      const pool = new Pool({ connectionString: urlFor({ database }), max: 2 });
      try {
        await runCoreMigrations({ pool, migrationsFolder });
      } finally {
        await pool.end();
      }
    };
    const appliedCount = async ({ database }: { database: string }) => {
      const pool = new Pool({ connectionString: urlFor({ database }), max: 1 });
      try {
        const result = await pool.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations",
        );
        return result.rows[0]?.n;
      } finally {
        await pool.end();
      }
    };

    beforeAll(() => {
      admin = new Pool({ connectionString: baseUrl, max: 1 });
    });
    afterAll(async () => {
      for (const name of databases) {
        await dropTestDatabase({ pool: admin, name });
      }
      await admin.end();
    });

    it("applies the whole chain once when several pods boot at the same time", async () => {
      const database = await freshDatabase({ label: "locked" });
      const results = await Promise.allSettled(
        Array.from({ length: PODS }, () => bootPod({ database })),
      );
      expect(
        results.filter((r) => r.status === "rejected").map((r) => String(r.reason)),
      ).toEqual([]);
      expect(await appliedCount({ database })).toBe(journalLength());
    }, 120_000);

    it("a pod booting on an already-migrated database does nothing", async () => {
      const database = await freshDatabase({ label: "again" });
      await bootPod({ database });
      await bootPod({ database });
      expect(await appliedCount({ database })).toBe(journalLength());
    }, 120_000);

    it("brings a database of the previous migration along, with its rows", async () => {
      const database = await freshDatabase({ label: "previous" });
      const previous = fs.mkdtempSync(path.join(os.tmpdir(), "core-migrations-"));
      const pool = new Pool({ connectionString: urlFor({ database }), max: 2 });
      try {
        fs.cpSync(migrationsFolder, previous, { recursive: true });
        const journalFile = path.join(previous, "meta", "_journal.json");
        const journal = JSON.parse(fs.readFileSync(journalFile, "utf8")) as {
          entries: unknown[];
        };
        journal.entries.pop();
        fs.writeFileSync(journalFile, JSON.stringify(journal));
        await runCoreMigrations({ pool, migrationsFolder: previous });
        expect(await appliedCount({ database })).toBe(journalLength() - 1);
        await pool.query(
          "INSERT INTO plugins (name, path, type) VALUES ('@acme/kept', '/x', 'backend')",
        );

        await runCoreMigrations({ pool, migrationsFolder });
        expect(await appliedCount({ database })).toBe(journalLength());
        const { rows } = await pool.query("SELECT name FROM plugins");
        expect(rows).toEqual([{ name: "@acme/kept" }]);
      } finally {
        await pool.end();
        fs.rmSync(previous, { recursive: true, force: true });
      }
    }, 120_000);
  },
);
