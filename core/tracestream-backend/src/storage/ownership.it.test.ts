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

describe.skipIf(!isIntegrationEnabled())("stream-owned rows (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  const streamIds = async (table: string) => {
    const result = await test.pool.query(
      `SELECT stream_id AS id FROM ${table} ORDER BY 1`,
    );
    return result.rows.map((row) => row.id as string);
  };

  it("writes nothing for a stream that is gone", async () => {
    const storage = createStorage({ db: test.db });
    await storage.activity.touch({ streamId: "gone", receivedAt: new Date(), received: 1 });
    await storage.activity.addInTransitDrops({ streamId: "gone", dropped: 2 });
    await storage.importantEvents.insert({
      streamId: "gone",
      ts: new Date(),
      type: "rate_limited",
      title: "t",
    });
    expect(await streamIds("trace_stream_activity")).toEqual([]);
    expect(await streamIds("trace_important_events")).toEqual([]);
    expect(
      await storage.withFlushTransaction((ports) => ports.streams.lock({ id: "gone" })),
    ).toBe(false);
  });

  it("removes what deleted streams left behind and keeps the rest", async () => {
    const storage = createStorage({ db: test.db });
    const stream = await storage.streams.create({ name: "kept" });
    for (const streamId of [stream.id, "old"]) {
      await test.pool.query(
        `INSERT INTO trace_stream_activity (stream_id) VALUES ($1)`,
        [streamId],
      );
    }
    await storage.deleteOrphanedStreamData();
    expect(await streamIds("trace_stream_activity")).toEqual([stream.id]);
  });
});
