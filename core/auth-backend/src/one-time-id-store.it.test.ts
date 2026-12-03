/**
 * Consumed one-time-id store: shared-Postgres conformance.
 *
 * A replayed one-time id (e.g. a SAML assertion) must be rejected no matter
 * which pod serves the replay, and two pods racing on the same id must let
 * exactly ONE through. Simulates two pods (two pools on one schema).
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { consumeOneTimeId, pruneExpiredOneTimeIds } from "./one-time-id-store";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";

const SCHEMA = `it_one_time_id_${crypto.randomUUID().replace(/-/g, "")}`;

function makePod() {
  const pool = new Pool({
    connectionString: PG_URL,
    options: `-c search_path=${SCHEMA}`,
  });
  const db = drizzle(pool, { schema }) as unknown as SafeDatabase<
    typeof schema
  >;
  return { db, end: () => pool.end() };
}

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "consumed one-time ids (shared Postgres)",
  () => {
    let admin: Pool;
    let podA: ReturnType<typeof makePod>;
    let podB: ReturnType<typeof makePod>;

    beforeAll(async () => {
      admin = new Pool({ connectionString: PG_URL });
      await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
      await admin.query(
        `CREATE TABLE "${SCHEMA}".consumed_one_time_id (
          key text PRIMARY KEY NOT NULL,
          expires_at timestamp NOT NULL
        )`,
      );
      podA = makePod();
      podB = makePod();
    });

    afterAll(async () => {
      await podA?.end();
      await podB?.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.end();
    });

    it("rejects a replay served by a different pod", async () => {
      const now = new Date("2026-06-02T12:00:00.000Z");
      const expiresAt = new Date("2026-06-02T12:05:00.000Z");
      const first = await consumeOneTimeId({
        db: podA.db,
        key: "auth-saml:a1",
        expiresAt,
        now,
      });
      const replay = await consumeOneTimeId({
        db: podB.db,
        key: "auth-saml:a1",
        expiresAt,
        now,
      });
      expect(first.firstUse).toBe(true);
      expect(replay.firstUse).toBe(false);
    });

    it("lets exactly one of two concurrent consumers through", async () => {
      const now = new Date("2026-06-02T12:00:00.000Z");
      const expiresAt = new Date("2026-06-02T12:05:00.000Z");
      const results = await Promise.all([
        consumeOneTimeId({ db: podA.db, key: "auth-saml:race", expiresAt, now }),
        consumeOneTimeId({ db: podB.db, key: "auth-saml:race", expiresAt, now }),
      ]);
      expect(results.filter((r) => r.firstUse)).toHaveLength(1);
    });

    it("accepts the id again once the previous use expired, and prunes it", async () => {
      const first = await consumeOneTimeId({
        db: podA.db,
        key: "auth-saml:exp",
        expiresAt: new Date("2026-06-02T12:05:00.000Z"),
        now: new Date("2026-06-02T12:00:00.000Z"),
      });
      const afterExpiry = await consumeOneTimeId({
        db: podB.db,
        key: "auth-saml:exp",
        expiresAt: new Date("2026-06-02T12:15:00.000Z"),
        now: new Date("2026-06-02T12:10:00.000Z"),
      });
      expect(first.firstUse).toBe(true);
      expect(afterExpiry.firstUse).toBe(true);

      const { deletedCount } = await pruneExpiredOneTimeIds({
        db: podA.db,
        now: new Date("2030-01-01T00:00:00.000Z"),
      });
      expect(deletedCount).toBeGreaterThan(0);
    });
  },
);
