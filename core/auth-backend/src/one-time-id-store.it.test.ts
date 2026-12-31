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
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
  type TestDbPool,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { consumeOneTimeId, pruneExpiredOneTimeIds } from "./one-time-id-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

type Pod = TestDbPool<typeof schema>;

describe.skipIf(!isIntegrationEnabled())(
  "consumed one-time ids (shared Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let podA: Pod;
    let podB: Pod;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      podA = testDb.openPool();
      podB = testDb.openPool();
    });

    afterAll(async () => {
      await testDb?.dispose();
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

    it.each(["Asia/Tokyo", "America/Los_Angeles"])(
      "rejects a replay when the process runs in %s",
      async (zone) => {
        const previous = process.env.TZ;
        process.env.TZ = zone;
        try {
          const now = new Date("2026-06-02T12:00:00.000Z");
          const use = (at: Date) =>
            consumeOneTimeId({
              db: podA.db,
              key: `auth-saml:${zone}`,
              expiresAt: new Date(at.getTime() + 5 * 60_000),
              now: at,
            });
          expect((await use(now)).firstUse).toBe(true);
          expect((await use(now)).firstUse).toBe(false);
          // Past its end the id is free again.
          expect((await use(new Date(now.getTime() + 6 * 60_000))).firstUse).toBe(true);
        } finally {
          if (previous === undefined) delete process.env.TZ;
          else process.env.TZ = previous;
        }
      },
    );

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
