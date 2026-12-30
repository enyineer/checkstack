import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { rollupPatternBuckets, rollupSeverityBuckets } from "./retention";
import { rollupVariableBuckets } from "../storage/variable-buckets";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const MINUTE = "2026-01-01T10:00:00Z";

describe.skipIf(!isIntegrationEnabled())("rollups and late lines (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  const cases = [
    {
      name: "severity",
      table: "log_severity_buckets",
      hourly: "log_severity_hourly",
      insert: `INSERT INTO log_severity_buckets (stream_id, bucket_start, band, count) VALUES ('s', '${MINUTE}', 'info', 1)`,
      rollup: rollupSeverityBuckets,
    },
    {
      name: "pattern",
      table: "log_pattern_buckets",
      hourly: "log_pattern_hourly",
      insert: `INSERT INTO log_pattern_buckets (stream_id, bucket_start, pattern_id, count) VALUES ('s', '${MINUTE}', 'p', 1)`,
      rollup: rollupPatternBuckets,
    },
    {
      name: "variable",
      table: "log_pattern_variable_buckets",
      hourly: "log_pattern_variable_hourly",
      insert: `INSERT INTO log_pattern_variable_buckets (stream_id, pattern_id, var_index, bucket_start, count, sum, min, max) VALUES ('s', 'p', 0, '${MINUTE}', 1, 1, 1, 1)`,
      rollup: rollupVariableBuckets,
    },
  ];

  for (const { name, table, hourly, insert, rollup } of cases) {
    it(`keeps a ${name} count written while the rollup runs`, async () => {
      await test.pool.query(insert);
      // A flush that adds to the same minute and commits during the rollup.
      const writer = await test.pool.connect();
      await writer.query("BEGIN");
      await writer.query(`UPDATE ${table} SET count = count + 1`);
      const rolled = rollup({
        db: test.db,
        streamId: "s",
        minuteCutoff: new Date("2026-01-02T00:00:00Z"),
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      await writer.query("COMMIT");
      writer.release();
      await rolled;

      const result = await test.pool.query(`SELECT sum(count)::int AS n FROM ${hourly}`);
      expect(result.rows[0].n).toBe(2);
    });
  }
});
