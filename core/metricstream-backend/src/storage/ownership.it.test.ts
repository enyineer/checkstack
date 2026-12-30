import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { DEFAULT_METRIC_STREAM_CONFIG } from "@checkstack/metricstream-common";
import * as schema from "../schema";
import { addInTransitDrops } from "./activity";
import { deleteOrphanedStreamData } from "./ownership";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("stream-owned rows (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  const ids = async (table: string, column: string) => {
    const result = await test.pool.query(
      `SELECT ${column} AS id FROM ${table} ORDER BY 1`,
    );
    return result.rows.map((row) => row.id as string);
  };

  it("writes nothing for a stream that is gone", async () => {
    await addInTransitDrops({ runner: test.db, streamId: "gone", dropped: 3 });
    expect(await ids("metric_stream_activity", "stream_id")).toEqual([]);
  });

  it("removes what deleted streams left behind, buckets included", async () => {
    await test.db
      .insert(schema.metricStreams)
      .values({ id: "kept", name: "kept", config: DEFAULT_METRIC_STREAM_CONFIG });
    const now = new Date();
    for (const streamId of ["kept", "old"]) {
      await test.db.insert(schema.metricSeries).values({
        id: `series-${streamId}`,
        streamId,
        name: "m",
        labels: {},
        firstSeenAt: now,
        lastSeenAt: now,
      });
      await test.pool.query(
        `INSERT INTO metric_minute_buckets (series_id, bucket_start, count, sum, min, max, last, last_ts, delta_sum)
         VALUES ($1, now(), 1, 1, 1, 1, 1, now(), 0)`,
        [`series-${streamId}`],
      );
      await test.pool.query(
        `INSERT INTO metric_stream_activity (stream_id) VALUES ($1)`,
        [streamId],
      );
    }
    await deleteOrphanedStreamData({ db: test.db });
    expect(await ids("metric_series", "stream_id")).toEqual(["kept"]);
    expect(await ids("metric_minute_buckets", "series_id")).toEqual([
      "series-kept",
    ]);
    expect(await ids("metric_stream_activity", "stream_id")).toEqual(["kept"]);
  });
});
