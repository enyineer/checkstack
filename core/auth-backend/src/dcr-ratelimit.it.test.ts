/**
 * DCR rate-limit shared-Postgres conformance (matrix #10).
 *
 * The DCR endpoint throttle MUST hold across pods, because an in-memory per-pod
 * limiter would let N pods each allow the cap = N x the intended limit. This
 * test simulates TWO pods (two independent pools to the SAME schema) hammering
 * the same key and asserts the combined count respects the single shared cap.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`. Runs
 * in a freshly created, self-cleaning schema built from the real migrations.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
  type TestDbPool,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { checkRateLimit } from "./rate-limit";
import { pruneExpiredRateLimitRows } from "./login-throttle";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("DCR rate-limit (shared Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let podA: TestDbPool<typeof schema>;
  let podB: TestDbPool<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    podA = testDb.openPool();
    podB = testDb.openPool();
  });

  afterAll(async () => {
    await testDb?.dispose();
  });

  it("enforces ONE shared cap across two pods (no N x cap leak)", async () => {
    const key = `dcr:203.0.113.5`;
    const max = 5;
    const windowSeconds = 3600;
    const now = new Date("2026-06-02T12:00:00.000Z");

    // Alternate pods, sharing the same window. After `max` calls the limit is
    // hit regardless of WHICH pod served the call.
    const results = [];
    for (let i = 0; i < 8; i++) {
      const pod = i % 2 === 0 ? podA : podB;
      results.push(
        await checkRateLimit({ db: pod.db, key, max, windowSeconds, now }),
      );
    }

    const allowedCount = results.filter((r) => r.allowed).length;
    // Exactly `max` allowed across BOTH pods — not `max` per pod.
    expect(allowedCount).toBe(max);
    expect(results[results.length - 1].allowed).toBe(false);
    expect(results[results.length - 1].count).toBe(8);
  });

  it("resets in the next window", async () => {
    const key = `dcr:198.51.100.9`;
    const first = await checkRateLimit({
      db: podA.db,
      key,
      max: 1,
      windowSeconds: 60,
      now: new Date("2026-06-02T12:00:30.000Z"),
    });
    expect(first.allowed).toBe(true);
    const sameWindow = await checkRateLimit({
      db: podB.db,
      key,
      max: 1,
      windowSeconds: 60,
      now: new Date("2026-06-02T12:00:45.000Z"),
    });
    expect(sameWindow.allowed).toBe(false);
    const nextWindow = await checkRateLimit({
      db: podA.db,
      key,
      max: 1,
      windowSeconds: 60,
      now: new Date("2026-06-02T12:01:05.000Z"),
    });
    expect(nextWindow.allowed).toBe(true); // fresh window, counter reset
  });

  it("verifies the counter is visible from a second pod (durable, not pod-local)", async () => {
    const key = `dcr:192.0.2.1`;
    const now = new Date("2026-06-02T13:00:00.000Z");
    await checkRateLimit({ db: podA.db, key, max: 10, windowSeconds: 3600, now });
    // Pod B reads the SAME counter row written by pod A.
    const windowStart = new Date("2026-06-02T13:00:00.000Z");
    const rows = await podB.db
      .select({ count: schema.aiRateLimit.count })
      .from(schema.aiRateLimit)
      .where(
        sql`${schema.aiRateLimit.key} = ${key} AND ${schema.aiRateLimit.windowStart} = ${windowStart}`,
      );
    expect(rows[0]?.count).toBe(1);
  });

  it("prunes registration counters once their window is long over, and only then", async () => {
    const day = 86_400_000;
    const now = new Date("2030-01-10T00:00:00.000Z");
    const count = (key: string, at: Date) =>
      checkRateLimit({ db: podA.db, key, max: 5, windowSeconds: 3600, now: at });
    await count("dcr:old", new Date(now.getTime() - 3 * day));
    await count("dcr:recent", new Date(now.getTime() - 3_600_000));
    const keys = async () =>
      (await testDb.db.select().from(schema.aiRateLimit)).map((row) => row.key);

    // A window longer than a day is still being counted in.
    await pruneExpiredRateLimitRows({ db: testDb.db, longestWindowSeconds: 7 * 86_400, now: now.getTime() });
    expect(await keys()).toContain("dcr:old");
    await pruneExpiredRateLimitRows({ db: testDb.db, longestWindowSeconds: 3600, now: now.getTime() });
    expect(await keys()).not.toContain("dcr:old");
    expect(await keys()).toContain("dcr:recent");
  });
});
