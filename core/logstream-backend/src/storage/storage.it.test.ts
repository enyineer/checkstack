import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { DEFAULT_LOG_STREAM_CONFIG } from "@checkstack/logstream-common";
import * as schema from "../schema";
import { insertLogEventsBatch } from "./events";
import {
  upsertSeverityBuckets,
  upsertPatternBuckets,
  upsertPatterns,
  readSeverityBuckets,
  sumSeverityBands,
} from "./buckets";
import {
  touchStreamActivity,
  readStreamActivity,
  addInTransitDrops,
} from "./activity";
import { floorToMinute } from "./time";
import { createStorage } from ".";
import { createDbReader } from "../health/reader";
import { eq } from "drizzle-orm";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("logstream storage (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  it("inserts raw events in a batch", async () => {
    const runner = test.db;
    const now = new Date();
    await insertLogEventsBatch({
      runner,
      rows: [
        {
          streamId: "s1",
          ts: now,
          observedAt: now,
          severityNumber: 18,
          band: "error",
          body: "boom",
        },
        {
          streamId: "s1",
          ts: now,
          observedAt: now,
          severityNumber: 9,
          band: "info",
          body: "hello",
        },
      ],
    });
    const rows = await runner.select().from(schema.logEvents);
    expect(rows).toHaveLength(2);
  });

  it("accumulates severity buckets on conflict", async () => {
    const runner = test.db;
    const bucketStart = floorToMinute(new Date());
    const delta = {
      streamId: "s2",
      bucketStart,
      band: "error" as const,
      count: 3,
    };
    await upsertSeverityBuckets({ runner, deltas: [delta] });
    await upsertSeverityBuckets({ runner, deltas: [{ ...delta, count: 4 }] });

    const totals = await sumSeverityBands({
      runner,
      streamId: "s2",
      from: new Date(bucketStart.getTime() - 1),
      to: new Date(bucketStart.getTime() + 60_000),
      grain: "minute",
    });
    expect(totals.error).toBe(7);

    const points = await readSeverityBuckets({
      runner,
      streamId: "s2",
      from: new Date(bucketStart.getTime() - 1),
      to: new Date(bucketStart.getTime() + 60_000),
      grain: "minute",
    });
    expect(points).toEqual([{ bucketStart, band: "error", count: 7 }]);
  });

  it("tracks the muted subset: alerting sums exclude it, volume sums keep it", async () => {
    const runner = test.db;
    const bucketStart = floorToMinute(new Date());
    const delta = { streamId: "s-mute", bucketStart, band: "error" as const };
    await upsertSeverityBuckets({ runner, deltas: [{ ...delta, count: 5, mutedCount: 3 }] });
    await upsertSeverityBuckets({ runner, deltas: [{ ...delta, count: 2, mutedCount: 1 }] });
    // A delta without mutedCount (e.g. nothing muted) adds 0 muted lines.
    await upsertSeverityBuckets({ runner, deltas: [{ ...delta, count: 1 }] });

    const window = {
      runner,
      streamId: "s-mute",
      from: new Date(bucketStart.getTime() - 1),
      to: new Date(bucketStart.getTime() + 60_000),
      grain: "minute" as const,
    };
    expect((await sumSeverityBands(window)).error).toBe(8);
    expect((await sumSeverityBands({ ...window, excludeMuted: true })).error).toBe(4);
  });

  it("accumulates pattern buckets and pattern totals on conflict", async () => {
    const runner = test.db;
    const bucketStart = floorToMinute(new Date());
    await upsertPatternBuckets({
      runner,
      deltas: [{ streamId: "s3", bucketStart, patternId: "p1", count: 2 }],
    });
    await upsertPatternBuckets({
      runner,
      deltas: [{ streamId: "s3", bucketStart, patternId: "p1", count: 5 }],
    });
    const [bucket] = await runner
      .select()
      .from(schema.logPatternBuckets);
    expect(Number(bucket.count)).toBe(7);

    const seen1 = new Date("2026-07-12T10:00:00Z");
    const seen2 = new Date("2026-07-12T11:00:00Z");
    const base = {
      id: "p1",
      streamId: "s3",
      template: "error <*>",
      tokenCount: 2,
      firstSeenAt: seen1,
      sampleBody: "error 42",
    };
    await upsertPatterns({
      runner,
      patterns: [
        { ...base, lastSeenAt: seen1, totalCount: 2, severityMax: 18 },
      ],
    });
    await upsertPatterns({
      runner,
      patterns: [
        { ...base, lastSeenAt: seen2, totalCount: 5, severityMax: 12 },
      ],
    });
    const [pattern] = await runner.select().from(schema.logPatterns);
    expect(Number(pattern.totalCount)).toBe(7);
    expect(pattern.lastSeenAt).toEqual(seen2);
    expect(pattern.severityMax).toBe(18); // monotonic max, not overwritten
  });

  it("touches stream activity once (upsert)", async () => {
    const runner = test.db;
    const t1 = new Date("2026-07-12T10:00:00Z");
    const t2 = new Date("2026-07-12T10:05:00Z");
    await touchStreamActivity({
      runner,
      streamId: "s4",
      receivedAt: t1,
      flushAt: t1,
      received: 120,
    });
    await touchStreamActivity({
      runner,
      streamId: "s4",
      receivedAt: t2,
      flushAt: t2,
      received: 240,
    });
    const activity = await readStreamActivity({ runner, streamId: "s4" });
    expect(activity?.lastReceivedAt).toEqual(t2);
    expect(activity?.approxRatePerMinute).toBe(240);
  });

  it("counts a burst as its lines and a steady stream at its real rate", async () => {
    const runner = test.db;
    const start = Date.parse("2026-07-12T10:00:00Z");
    const flush = ({ streamId, atMs, received }: { streamId: string; atMs: number; received: number }) => {
      const at = new Date(start + atMs);
      return touchStreamActivity({ runner, streamId, receivedAt: at, flushAt: at, received });
    };
    const rateOf = async (streamId: string) =>
      (await readStreamActivity({ runner, streamId }))?.approxRatePerMinute;

    // 60 lines at once are 60 per minute, not 60 for each flush of a minute.
    await flush({ streamId: "burst", atMs: 0, received: 60 });
    expect(await rateOf("burst")).toBe(60);
    // Half a minute later half of the burst still counts.
    await flush({ streamId: "burst", atMs: 30_000, received: 1 });
    expect(await rateOf("burst")).toBe(31);

    // One line each two seconds: 30 per minute. Rounded sums would climb forever.
    for (let i = 0; i < 300; i++) {
      await flush({ streamId: "slow", atMs: i * 2000, received: 1 });
    }
    expect(await rateOf("slow")).toBe(30);

    // One batch a minute, as from a scrape.
    for (let i = 0; i < 3; i++) await flush({ streamId: "scrape", atMs: i * 60_000, received: 100 });
    expect(await rateOf("scrape")).toBe(100);
  });

  it("accumulates satellite in-transit drops on conflict (upsert)", async () => {
    const runner = test.db;
    await runner
      .insert(schema.logStreams)
      .values({ id: "s5", name: "s5", config: DEFAULT_LOG_STREAM_CONFIG });
    // First drop upserts the row even though the stream never touched activity.
    await addInTransitDrops({ runner, streamId: "s5", dropped: 4 });
    const afterFirst = await readStreamActivity({ runner, streamId: "s5" });
    expect(afterFirst?.droppedInTransitCount).toBe(4);

    // A second drop accumulates onto the running total.
    await addInTransitDrops({ runner, streamId: "s5", dropped: 3 });
    const afterSecond = await readStreamActivity({ runner, streamId: "s5" });
    expect(afterSecond?.droppedInTransitCount).toBe(7);

    // A non-positive count is a no-op.
    await addInTransitDrops({ runner, streamId: "s5", dropped: 0 });
    const afterNoop = await readStreamActivity({ runner, streamId: "s5" });
    expect(afterNoop?.droppedInTransitCount).toBe(7);
  });

  it("does not count a pattern created by hand before a line matches it", async () => {
    const runner = test.db;
    const created = new Date("2026-01-01T10:00:00Z");
    const matched = new Date("2026-01-01T12:00:00Z");
    const row = {
      id: "user-pattern",
      streamId: "s-new-pattern",
      template: "boom",
      tokenCount: 1,
      sampleBody: "boom",
    };
    await upsertPatterns({
      runner,
      patterns: [
        { ...row, firstSeenAt: created, lastSeenAt: created, totalCount: 0 },
      ],
    });
    const reader = createDbReader({
      db: test.db,
      storage: createStorage({ db: test.db }),
      handle: { streamId: row.streamId, streamCreatedAt: created },
    });
    const window = {
      from: new Date("2026-01-01T09:00:00Z"),
      to: new Date("2026-01-01T13:00:00Z"),
    };
    expect(await reader.readNewPatternCount(window)).toBe(0);

    const match = { ...row, firstSeenAt: matched, lastSeenAt: matched, totalCount: 1 };
    await upsertPatterns({ runner, patterns: [match] });
    expect(await reader.readNewPatternCount(window)).toBe(1);
    const [stored] = await test.db
      .select()
      .from(schema.logPatterns)
      .where(eq(schema.logPatterns.id, row.id));
    expect(stored!.firstSeenAt).toEqual(matched);
  });
});
