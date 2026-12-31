/**
 * The 0010 data migration rewrites the stored subscriber categories from the
 * closed `incident | maintenance | health` list to plugin-qualified ids. This
 * runs the migration SQL against a POPULATED table (the fresh-database case is
 * the full chain every IT test applies), and proves it is idempotent and keeps
 * NULL ("every category") and unknown values.
 *
 * Gated on CHECKSTACK_IT like the other *.it.test.ts files.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import * as schema from "./schema";

const drizzleFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const migrationSql = readFileSync(
  resolve(drizzleFolder, "0010_qualify_subscription_categories.sql"),
  "utf8",
);

describe.skipIf(!isIntegrationEnabled())(
  "0010_qualify_subscription_categories (populated database)",
  () => {
    let testDb: TestDb<typeof schema>;
    let pool: Pool;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder: drizzleFolder });
      pool = testDb.pool;
      await pool.query(
        `INSERT INTO status_pages (id, slug, title) VALUES ('p1', 'p1', 'P1')`,
      );
      const rows: Array<[string, string[] | null]> = [
        ["s-legacy", null],
        ["s-all", ["incident", "maintenance", "health"]],
        ["s-order", ["health", "incident"]],
        ["s-empty", []],
        ["s-new", ["incident.incident"]],
        ["s-unknown", ["incident", "custom.thing"]],
      ];
      for (const [id, categories] of rows) {
        await pool.query(
          `INSERT INTO status_page_subscribers
             (id, status_page_id, email, unsubscribe_token, categories)
           VALUES ($1, 'p1', $2, $3, $4)`,
          [id, `${id}@x.com`, `unsub-${id}`, categories],
        );
      }
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    async function categoriesOf(id: string): Promise<string[] | null> {
      const res = await pool.query(
        `SELECT categories FROM status_page_subscribers WHERE id = $1`,
        [id],
      );
      return res.rows[0].categories;
    }

    it("qualifies stored categories in order, leaving NULL, empty and unknown values alone", async () => {
      await pool.query(migrationSql);
      expect(await categoriesOf("s-legacy")).toBeNull();
      expect(await categoriesOf("s-all")).toEqual([
        "incident.incident",
        "maintenance.maintenance",
        "healthcheck.health",
      ]);
      expect(await categoriesOf("s-order")).toEqual([
        "healthcheck.health",
        "incident.incident",
      ]);
      expect(await categoriesOf("s-empty")).toEqual([]);
      expect(await categoriesOf("s-new")).toEqual(["incident.incident"]);
      expect(await categoriesOf("s-unknown")).toEqual([
        "incident.incident",
        "custom.thing",
      ]);
    });

    it("is idempotent", async () => {
      await pool.query(migrationSql);
      expect(await categoriesOf("s-all")).toEqual([
        "incident.incident",
        "maintenance.maintenance",
        "healthcheck.health",
      ]);
    });
  },
);
