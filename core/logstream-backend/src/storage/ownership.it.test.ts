import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { DEFAULT_LOG_STREAM_CONFIG } from "@checkstack/logstream-common";
import * as schema from "../schema";
import { addInTransitDrops } from "./activity";
import { deleteOrphanedStreamData, STREAM_OWNED_TABLES } from "./ownership";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("stream-owned rows (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  const count = async (table: string, streamId: string) => {
    const result = await test.pool.query(
      `SELECT count(*)::int AS n FROM ${table} WHERE stream_id = $1`,
      [streamId],
    );
    return result.rows[0].n as number;
  };

  it("writes nothing for a stream that is gone", async () => {
    await addInTransitDrops({ runner: test.db, streamId: "gone", dropped: 3 });
    expect(await count("log_stream_activity", "gone")).toBe(0);
  });

  it("removes what deleted streams left behind and keeps the rest", async () => {
    await test.db.insert(schema.logStreams).values({
      id: "kept",
      name: "kept",
      config: DEFAULT_LOG_STREAM_CONFIG,
    });
    for (const streamId of ["kept", "old-a", "old-b"]) {
      await test.pool.query(
        `INSERT INTO log_stream_activity (stream_id) VALUES ($1)`,
        [streamId],
      );
      await test.pool.query(
        `INSERT INTO log_pattern_variable_buckets (stream_id, pattern_id, var_index, bucket_start, count, sum, min, max)
         VALUES ($1, 'p', 0, now(), 1, 1, 1, 1)`,
        [streamId],
      );
    }
    await deleteOrphanedStreamData({ db: test.db });
    for (const table of ["log_stream_activity", "log_pattern_variable_buckets"]) {
      expect(await count(table, "kept")).toBe(1);
      expect(await count(table, "old-a")).toBe(0);
      expect(await count(table, "old-b")).toBe(0);
    }
    expect(STREAM_OWNED_TABLES).toHaveLength(11);
  });
});
