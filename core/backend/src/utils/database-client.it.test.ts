/**
 * The platform's connections on a database whose own time zone is not UTC, and
 * when Postgres closes them, against a real Postgres. Gated behind
 * `CHECKSTACK_IT=1`; each run has a DATABASE of its own.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { integer, pgTable, timestamp } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import {
  checkSessionTimeZone,
  databaseClientOptions,
  sendDatesInUtc,
} from "./database-client";
import { runCoreMigrations } from "./run-core-migrations";
import { createScopedDb } from "./scoped-db";

const ADMIN_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const CORE_MIGRATIONS = path.resolve(import.meta.dir, "../../drizzle");
const runs = pgTable("runs", {
  id: integer("id").primaryKey(),
  at: timestamp("at").defaultNow().notNull(),
});

describe.skipIf(!isIntegrationEnabled())("database connections (Postgres)", () => {
  const name = `it_client_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const lines: string[] = [];
  const log = (line: string) => void lines.push(line);
  const logger = { warn: log, error: log };
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    sendDatesInUtc();
    admin = new Pool({ connectionString: ADMIN_URL });
    await admin.query(`CREATE DATABASE "${name}"`);
    await admin.query(`ALTER DATABASE "${name}" SET timezone = 'Asia/Kolkata'`);
    pool = new Pool({
      connectionString: url.toString(),
      max: 2,
      ...databaseClientOptions({ poolName: "test", logger }),
    });
    pool.on("error", () => {});
    await pool.query("CREATE SCHEMA app");
    await pool.query(
      "CREATE TABLE app.runs (id integer PRIMARY KEY, at timestamp DEFAULT now() NOT NULL)",
    );
  });
  afterAll(async () => {
    await pool?.end();
    if (admin) {
      await dropTestDatabase({ pool: admin, name });
      await admin.end();
    }
  });

  const scoped = () =>
    createScopedDb<{ runs: typeof runs }>(
      drizzle(pool) as unknown as SafeDatabase<Record<string, unknown>>,
      "app",
    );

  it("stores and compares times in UTC on a server in another zone", async () => {
    const db = scoped();
    await db.insert(runs).values({ id: 1 });
    const [row] = await db.select().from(runs);
    expect(Math.abs(Date.now() - row.at.getTime())).toBeLessThan(60_000);

    // A Date in raw SQL, in a process that runs in a zone of its own.
    const before = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const recent = await db.execute(
        sql`SELECT id FROM runs WHERE at BETWEEN ${new Date(Date.now() - 60_000)} AND ${new Date(Date.now() + 60_000)}`,
      );
      expect(recent.rows).toHaveLength(1);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("reports a session that is not in UTC", async () => {
    expect(await checkSessionTimeZone({ client: pool, logger })).toBe(true);
    const plain = new Pool({ connectionString: url.toString(), max: 1 });
    try {
      expect(await checkSessionTimeZone({ client: plain, logger })).toBe(false);
    } finally {
      await plain.end();
    }
    expect(lines.at(-1)).toContain("Asia/Kolkata");
  });

  it("converts what an earlier release stored in the server's zone, then goes on in UTC", async () => {
    const previous = fs.mkdtempSync(path.join(os.tmpdir(), "core-zone-"));
    try {
      fs.cpSync(CORE_MIGRATIONS, previous, { recursive: true });
      const file = path.join(previous, "meta", "_journal.json");
      const journal = JSON.parse(fs.readFileSync(file, "utf8")) as {
        entries: { tag: string }[];
      };
      journal.entries = journal.entries.filter((entry) => entry.tag < "0008");
      fs.writeFileSync(file, JSON.stringify(journal));
      await runCoreMigrations({ pool, migrationsFolder: previous });
    } finally {
      fs.rmSync(previous, { recursive: true, force: true });
    }
    const happened = new Date("2026-05-01T10:00:00.000Z");
    // Written by the column default of a session in the server's zone.
    await pool.query(
      `INSERT INTO hook_outbox (hook_id, queue_id, payload, meta, created_at)
       VALUES ('x', 'x', '{}', '{}', $1::timestamptz AT TIME ZONE 'Asia/Kolkata')`,
      [happened],
    );
    await runCoreMigrations({ pool, migrationsFolder: CORE_MIGRATIONS });
    const { rows } = await pool.query(
      `SELECT "meta"->>'occurredAt' AS at FROM hook_outbox`,
    );
    expect(rows).toEqual([{ at: happened.toISOString() }]);
    expect(await checkSessionTimeZone({ client: pool, logger })).toBe(true);
  });

  it.each([
    ["while a query runs", 5],
    ["between two statements", 0],
  ])("survives losing the connection of a transaction %s", async (_when, seconds) => {
    lines.length = 0;
    const lost = scoped().transaction(async (tx) => {
      const { rows } = await tx.execute(sql`SELECT pg_backend_pid() AS pid`);
      const terminate = () =>
        admin.query("SELECT pg_terminate_backend($1)", [rows[0]?.pid]);
      if (seconds > 0) {
        setTimeout(() => void terminate(), 50);
      } else {
        await terminate();
        await Bun.sleep(100);
      }
      await tx.execute(sql`SELECT pg_sleep(${seconds})`);
    });
    await expect(lost).rejects.toThrow();
    expect(lines.some((line) => line.includes("Lost a database connection"))).toBe(true);
    // The pool goes on with a new connection.
    expect(await scoped().$count(runs)).toBe(1);
  });
});
