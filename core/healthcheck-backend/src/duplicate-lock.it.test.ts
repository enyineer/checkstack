/**
 * Integration test for `withDuplicateLock` against a REAL Postgres: two
 * concurrent guarded sections on the same key must never overlap (the advisory
 * lock serialises them), while different keys run in parallel. A mocked db
 * cannot prove this - the database is the lock manager.
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { withDuplicateLock } from "./duplicate-lock";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";

let pool: Pool;

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "withDuplicateLock (shared Postgres)",
  () => {
    beforeAll(() => {
      pool = new Pool({ connectionString: PG_URL, max: 6 });
    });
    afterAll(async () => {
      await pool.end();
    });

    /** Records enter/exit of each section so overlap is observable. */
    async function section({
      key,
      log,
      name,
    }: {
      key: string;
      log: string[];
      name: string;
    }) {
      const database = drizzle(pool) as never;
      return withDuplicateLock({
        database,
        keys: [key],
        run: async () => {
          log.push(`${name}:enter`);
          await new Promise((resolve) => setTimeout(resolve, 80));
          log.push(`${name}:exit`);
        },
      });
    }

    it("serialises two sections on the same key", async () => {
      const log: string[] = [];
      await Promise.all([
        section({ key: "it:same", log, name: "a" }),
        section({ key: "it:same", log, name: "b" }),
      ]);
      // Never a:enter, b:enter back to back: one exits before the other enters.
      expect(log[1].endsWith(":exit")).toBe(true);
      expect(log[3].endsWith(":exit")).toBe(true);
    });

    it("lets different keys run in parallel", async () => {
      const log: string[] = [];
      await Promise.all([
        section({ key: "it:one", log, name: "a" }),
        section({ key: "it:two", log, name: "b" }),
      ]);
      expect(log[1].endsWith(":enter")).toBe(true);
    });
  },
);
