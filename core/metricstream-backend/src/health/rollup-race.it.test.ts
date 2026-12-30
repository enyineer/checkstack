import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { rollupStreamMinuteBuckets } from "./retention";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("rollup and late datapoints (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  it("keeps a count written while the rollup runs", async () => {
    await test.db.insert(schema.metricSeries).values({
      id: "series",
      streamId: "s",
      name: "m",
      labels: {},
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
    });
    await test.pool.query(
      `INSERT INTO metric_minute_buckets (series_id, bucket_start, count, sum, min, max, last, last_ts, delta_sum)
       VALUES ('series', '2026-01-01T10:00:00Z', 1, 1, 1, 1, 1, '2026-01-01T10:00:00Z', 0)`,
    );
    const writer = await test.pool.connect();
    await writer.query("BEGIN");
    await writer.query("UPDATE metric_minute_buckets SET count = count + 1");
    const rolled = rollupStreamMinuteBuckets({
      db: test.db,
      streamId: "s",
      minuteCutoff: new Date("2026-01-02T00:00:00Z"),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await writer.query("COMMIT");
    writer.release();
    await rolled;

    const result = await test.pool.query(
      "SELECT sum(count)::int AS n FROM metric_hourly_buckets",
    );
    expect(result.rows[0].n).toBe(2);
  });
});
