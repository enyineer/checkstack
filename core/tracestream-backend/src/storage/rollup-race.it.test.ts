import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createStorage } from ".";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("rollup and late spans (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  it("keeps a count written while the rollup runs", async () => {
    const storage = createStorage({ db: test.db });
    await storage.opBuckets.foldSpans({
      folds: [
        {
          streamId: "s",
          serviceName: "api",
          spanName: "GET",
          bucketStart: new Date("2026-01-01T10:00:00Z"),
          durationsMs: [5],
          errorCount: 0,
        },
      ],
    });
    const writer = await test.pool.connect();
    await writer.query("BEGIN");
    await writer.query("UPDATE trace_op_minute_buckets SET span_count = span_count + 1");
    const rolled = storage.opBuckets.rollupMinuteToHourly({
      streamId: "s",
      minuteCutoff: new Date("2026-01-02T00:00:00Z"),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await writer.query("COMMIT");
    writer.release();
    expect(await rolled).toBe(1);

    const result = await test.pool.query(
      "SELECT sum(span_count)::int AS n FROM trace_op_hourly_buckets",
    );
    expect(result.rows[0].n).toBe(2);
    // A health window wider than the minute retention still sees the spans.
    const window = {
      streamId: "s",
      from: new Date("2026-01-01T10:00:00Z"),
      to: new Date("2026-01-01T11:00:00Z"),
    };
    expect((await storage.opBuckets.sumWindowCounts(window)).spanCount).toBe(2);
    expect(
      (await storage.opBuckets.queryWindowLatency({ ...window, serviceName: "api" }))
        .spanCount,
    ).toBe(2);
  });
});
