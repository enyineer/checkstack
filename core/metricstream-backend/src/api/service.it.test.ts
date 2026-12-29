import { describe, it, expect, beforeAll, afterAll, beforeEach, mock } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  type TestDb, stubRpcClient } from "@checkstack/test-utils-backend";
import type { RpcClient } from "@checkstack/backend-api";
import {
  DEFAULT_METRIC_STREAM_CONFIG,
  GetMetricBucketsResultSchema,
} from "@checkstack/metricstream-common";
import { eq } from "drizzle-orm";
import * as schema from "../schema";
import { createStorage, computeSeriesId, floorToHour, floorToMinute } from "../storage";
import {
  createMetricstreamService,
  type MetricstreamService,
} from "./service";
import type { AssertAddedSystemsReadable } from "./system-links";

/** No-op added-readability gate for the pure-persistence link tests. */
const allowAll: AssertAddedSystemsReadable = async () => {};

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const STREAM = "stream-svc-it";
const CREATED = new Date("2026-01-01T00:00:00.000Z");

describe.skipIf(!isIntegrationEnabled())("metricstream service (integration)", () => {
  let test: TestDb<typeof schema>;

  beforeAll(async () => {
    test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
  });
  afterAll(async () => {
    await test.dispose();
  });

  beforeEach(async () => {
    const { db } = test;
    for (const table of [
      schema.metricMinuteBuckets,
      schema.metricHourlyBuckets,
      schema.metricSeries,
      schema.metricNames,
      schema.metricImportantEvents,
      schema.metricStreamSystemLinks,
      schema.metricStreamActivity,
      schema.metricStreams,
    ]) {
      await db.delete(table);
    }
    await db.insert(schema.metricStreams).values({
      id: STREAM,
      name: "Service IT",
      config: DEFAULT_METRIC_STREAM_CONFIG,
      createdAt: CREATED,
      updatedAt: CREATED,
    });
  });

  function buildService(overrides?: {
    rpcClient?: RpcClient;
    now?: () => Date;
  }): MetricstreamService {
    return createMetricstreamService({
      db: test.db,
      storage: createStorage({ db: test.db }),
      logger: createMockLogger(),
      rpcClient: overrides?.rpcClient,
      ...(overrides?.now ? { now: overrides.now } : {}),
    });
  }

  it("listImportantEvents pages same-millisecond events by keyset without loss", async () => {
    const service = buildService();
    const sharedTs = new Date("2026-01-02T00:00:00.000Z");
    // Five cap/rate events at the SAME ts: an offset-by-ts cursor would skip or
    // repeat rows when a page boundary lands inside the cluster.
    await test.db.insert(schema.metricImportantEvents).values(
      Array.from({ length: 5 }, (_, i) => ({
        id: `evt-${i}`,
        streamId: STREAM,
        ts: sharedTs,
        type: "series_cap" as const,
        title: `event ${i}`,
      })),
    );

    const seen: string[] = [];
    let cursor: { ts: Date; id: string } | undefined;
    let pages = 0;
    for (;;) {
      const page = await service.listImportantEvents({
        streamId: STREAM,
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      pages++;
      seen.push(...page.events.map((e) => e.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
      if (pages > 10) throw new Error("paging did not terminate");
    }
    expect(pages).toBe(3); // 2 + 2 + 1
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5); // each row once, none skipped
  });

  it("deleteStream cascades every stream-scoped table + cleans grants", async () => {
    const { db } = test;
    const seriesId = computeSeriesId({ streamId: STREAM, name: "m", labels: {} });

    // Seed one row in every stream-scoped table. (Push tokens are the platform's
    // now - deleting a stream no longer touches a plugin token table.)
    await db.insert(schema.metricNames).values({
      streamId: STREAM,
      name: "m",
      type: "gauge",
      counterKind: null,
      unit: null,
      help: null,
      seriesCount: 1,
      lastSeenAt: CREATED,
    });
    await db.insert(schema.metricSeries).values({
      id: seriesId,
      streamId: STREAM,
      name: "m",
      labels: {},
      counterKind: null,
      firstSeenAt: CREATED,
      lastSeenAt: CREATED,
    });
    const bucket = {
      seriesId,
      bucketStart: CREATED,
      count: 1,
      sum: 1,
      min: 1,
      max: 1,
      last: 1,
      lastTs: CREATED,
      deltaSum: 0,
    };
    await db.insert(schema.metricMinuteBuckets).values(bucket);
    await db.insert(schema.metricHourlyBuckets).values(bucket);
    await db.insert(schema.metricImportantEvents).values({
      id: "ev-1",
      streamId: STREAM,
      ts: CREATED,
      type: "series_cap",
      title: "cap",
      detail: null,
      createdAt: CREATED,
    });
    await db.insert(schema.metricStreamActivity).values({
      streamId: STREAM,
      lastReceivedAt: CREATED,
      approxDatapointsPerMinute: 1,
      droppedSeriesCount: 0,
      droppedDatapointsCount: 0,
    });

    let grantCleanup: { objectType: string; objectId: string } | undefined;
    const rpcClient = stubRpcClient({
      forPlugin: () => ({
        deleteObjectRelations: async (arg: {
          objectType: string;
          objectId: string;
        }) => {
          grantCleanup = arg;
        },
      }),
    });

    const service = buildService({ rpcClient });

    await service.deleteStream({ id: STREAM }, { emitHook: async () => {} });

    // Every stream-scoped table is empty.
    for (const table of [
      schema.metricStreams,
      schema.metricNames,
      schema.metricSeries,
      schema.metricMinuteBuckets,
      schema.metricHourlyBuckets,
      schema.metricImportantEvents,
      schema.metricStreamActivity,
    ]) {
      const rows = await db.select().from(table);
      expect(rows).toHaveLength(0);
    }
    // Grants cleaned under the qualified type.
    expect(grantCleanup).toEqual({
      objectType: "metricstream.stream",
      objectId: STREAM,
    });
  });

  it("label autocomplete returns distinct keys and filtered values", async () => {
    const { db } = test;
    const name = "http_requests_total";
    await db.insert(schema.metricNames).values({
      streamId: STREAM,
      name,
      type: "counter",
      counterKind: "cumulative",
      unit: null,
      help: null,
      seriesCount: 2,
      lastSeenAt: CREATED,
    });
    await db.insert(schema.metricSeries).values([
      {
        id: computeSeriesId({ streamId: STREAM, name, labels: { method: "GET", code: "200" } }),
        streamId: STREAM,
        name,
        labels: { method: "GET", code: "200" },
        counterKind: "cumulative",
        firstSeenAt: CREATED,
        lastSeenAt: CREATED,
      },
      {
        id: computeSeriesId({ streamId: STREAM, name, labels: { method: "POST", code: "500" } }),
        streamId: STREAM,
        name,
        labels: { method: "POST", code: "500" },
        counterKind: "cumulative",
        firstSeenAt: CREATED,
        lastSeenAt: CREATED,
      },
    ]);

    const service = buildService();
    const { keys } = await service.listLabelKeys({
      streamId: STREAM,
      metricName: name,
      limit: 200,
    });
    expect(keys.toSorted()).toEqual(["code", "method"]);

    const { values } = await service.listLabelValues({
      streamId: STREAM,
      metricName: name,
      key: "method",
      limit: 200,
    });
    expect(values.toSorted()).toEqual(["GET", "POST"]);

    const filtered = await service.listLabelValues({
      streamId: STREAM,
      metricName: name,
      key: "method",
      query: "GE",
      limit: 200,
    });
    expect(filtered.values).toEqual(["GET"]);
  });

  it("getMetricBuckets stitches the hourly + minute tiers across the rollup boundary", async () => {
    const { db } = test;
    const HOUR = 3_600_000;
    const NOW = new Date("2026-06-01T12:00:00.000Z");
    // 6h minute retention -> the older part of a 24h window is in the hourly tier.
    await db
      .update(schema.metricStreams)
      .set({ config: { ...DEFAULT_METRIC_STREAM_CONFIG, minuteRetentionHours: 6 } })
      .where(eq(schema.metricStreams.id, STREAM));

    const name = "queue_depth";
    const seriesId = computeSeriesId({ streamId: STREAM, name, labels: {} });
    await db.insert(schema.metricNames).values({
      streamId: STREAM,
      name,
      type: "gauge",
      counterKind: null,
      unit: "ms",
      help: null,
      seriesCount: 1,
      lastSeenAt: NOW,
    });
    await db.insert(schema.metricSeries).values({
      id: seriesId,
      streamId: STREAM,
      name,
      labels: {},
      counterKind: null,
      firstSeenAt: new Date(NOW.getTime() - 24 * HOUR),
      lastSeenAt: NOW,
    });
    const mk = (bucketStart: Date, v: number) => ({
      seriesId,
      bucketStart,
      count: 1,
      sum: v,
      min: v,
      max: v,
      last: v,
      lastTs: new Date(bucketStart.getTime() + 30_000),
      deltaSum: 0,
    });
    // Coarse (older than 6h) -> hourly tier; fine (within 6h) -> minute tier.
    const coarseHour = floorToHour(new Date(NOW.getTime() - 12 * HOUR));
    const fineMinute = floorToMinute(new Date(NOW.getTime() - 2 * HOUR));
    await db.insert(schema.metricHourlyBuckets).values(mk(coarseHour, 11));
    await db.insert(schema.metricMinuteBuckets).values(mk(fineMinute, 22));

    const service = buildService({ now: () => NOW });
    const { grain, points, unit } = await service.getMetricBuckets({
      streamId: STREAM,
      metricName: name,
      from: new Date(NOW.getTime() - 24 * HOUR),
      to: NOW,
    });
    // A 24h window auto-selects hour grain and merges both tiers.
    expect(grain).toBe("hour");
    // The registered metric unit rides along so charts can format values.
    expect(unit).toBe("ms");
    const byHour = new Map(points.map((p) => [p.bucketStart.getTime(), p.sum]));
    // The coarse hourly point AND the fine minute point (folded to its hour) both appear.
    expect(byHour.get(coarseHour.getTime())).toBe(11);
    expect(byHour.get(floorToHour(fineMinute).getTime())).toBe(22);
  });


  it("getMetricBuckets sums each counter series' own increase (multi-series, reset, new series)", async () => {
    const { db } = test;
    const MIN = 60_000;
    const NOW = new Date("2026-06-01T12:00:00.000Z");
    const name = "http_requests_total";
    await db.insert(schema.metricNames).values({
      streamId: STREAM,
      name,
      type: "counter",
      counterKind: "cumulative",
      unit: null,
      help: null,
      seriesCount: 3,
      lastSeenAt: NOW,
    });
    const ids = {
      get: computeSeriesId({ streamId: STREAM, name, labels: { method: "GET" } }),
      post: computeSeriesId({ streamId: STREAM, name, labels: { method: "POST" } }),
      head: computeSeriesId({ streamId: STREAM, name, labels: { method: "HEAD" } }),
    };
    for (const [method, id] of Object.entries(ids)) {
      await db.insert(schema.metricSeries).values({
        id,
        streamId: STREAM,
        name,
        labels: { method: method.toUpperCase() },
        counterKind: "cumulative",
        firstSeenAt: new Date(NOW.getTime() - 60 * MIN),
        lastSeenAt: NOW,
      });
    }
    const t = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * MIN);
    // `lastTs` offsets make the bucket-wide `last` flip between series, which is
    // exactly what used to fake a counter reset across series.
    const mk = (seriesId: string, bucketStart: Date, v: number, offsetMs: number) => ({
      seriesId,
      bucketStart,
      count: 1,
      sum: v,
      min: v,
      max: v,
      last: v,
      lastTs: new Date(bucketStart.getTime() + offsetMs),
      deltaSum: 0,
    });
    await db.insert(schema.metricMinuteBuckets).values([
      // Baseline bucket BEFORE the window: the first in-window bucket diffs against it.
      mk(ids.get, t(4), 85_000, 10_000),
      mk(ids.post, t(4), 3_000, 20_000),
      // +6 GET, +4 POST.
      mk(ids.get, t(3), 85_006, 20_000),
      mk(ids.post, t(3), 3_004, 10_000),
      // +4 GET; POST restarted at 2 (reset -> +2); HEAD appears (no baseline -> +0).
      mk(ids.get, t(2), 85_010, 10_000),
      mk(ids.post, t(2), 2, 20_000),
      mk(ids.head, t(2), 500, 30_000),
      // +0 GET, +1 HEAD.
      mk(ids.get, t(1), 85_010, 30_000),
      mk(ids.head, t(1), 501, 10_000),
    ]);

    const service = buildService({ now: () => NOW });
    const { grain, points } = await service.getMetricBuckets({
      streamId: STREAM,
      metricName: name,
      from: t(3),
      to: NOW,
      grain: "minute",
    });
    expect(grain).toBe("minute");
    expect(points.map((p) => [p.bucketStart.getTime(), p.increase])).toEqual([
      [t(3).getTime(), 10],
      [t(2).getTime(), 6],
      [t(1).getTime(), 1],
    ]);
  });

  describe("a stored counter", () => {
    const MIN = 60_000;
    const HOUR = 60 * MIN;
    const NOW = new Date("2026-06-10T12:00:00.000Z");
    const name = "jobs_total";
    const seriesId = computeSeriesId({ streamId: STREAM, name, labels: {} });
    const bucket = (startMs: number, last: number, offsetMs = 0) => ({
      seriesId,
      bucketStart: new Date(startMs),
      count: 1,
      sum: last,
      min: last,
      max: last,
      last,
      lastTs: new Date(startMs + offsetMs),
      deltaSum: 0,
    });
    const kind = { type: "counter", counterKind: "cumulative" } as const;

    beforeEach(async () => {
      const { db } = test;
      await db.insert(schema.metricNames).values({
        streamId: STREAM,
        name,
        ...kind,
        unit: null,
        help: null,
        seriesCount: 1,
        lastSeenAt: NOW,
      });
      await db.insert(schema.metricSeries).values({
        id: seriesId,
        streamId: STREAM,
        name,
        labels: {},
        counterKind: "cumulative",
        firstSeenAt: NOW,
        lastSeenAt: NOW,
      });
    });

    it("has the same rate however far apart its samples are", async () => {
      // 1/s, sampled every 5 minutes.
      const samples = Array.from({ length: 13 }, (_, index) => index * 5 * MIN);
      await test.db.insert(schema.metricMinuteBuckets).values(
        samples.map((ms) => bucket(NOW.getTime() - HOUR + ms, 1000 + ms / 1000)),
      );
      const service = buildService({ now: () => NOW });
      const read = async (grain: "minute" | "hour") => {
        const { points } = await service.getMetricBuckets({
          streamId: STREAM,
          metricName: name,
          from: new Date(NOW.getTime() - 30 * MIN),
          to: NOW,
          grain,
        });
        return points.map((p) => p.increasePerSecond);
      };
      expect(await read("minute")).toEqual([1, 1, 1, 1, 1, 1]);
      // One hour of 1/s, minus the 5 minutes before its first sample.
      expect((await read("hour"))[0]).toBeCloseTo(3300 / 3600);
    });

    it("compares the first minute with the hour rolled up before it", async () => {
      const { db } = test;
      const boundary = NOW.getTime() - 48 * HOUR;
      await db
        .insert(schema.metricHourlyBuckets)
        .values(bucket(boundary - HOUR, 1000, 59 * MIN));
      await db
        .insert(schema.metricMinuteBuckets)
        .values([bucket(boundary, 1060), bucket(boundary + MIN, 1120)]);
      const { grain, points } = await buildService({ now: () => NOW }).getMetricBuckets({
        streamId: STREAM,
        metricName: name,
        from: new Date(boundary),
        to: NOW,
        grain: "minute",
      });
      expect(grain).toBe("minute");
      expect(points.map((p) => p.increase)).toEqual([60, 60]);
    });

    it("answers a short window in hours once its minutes are gone", async () => {
      const { db } = test;
      const from = NOW.getTime() - 5 * 24 * HOUR;
      await db
        .insert(schema.metricHourlyBuckets)
        .values([bucket(from, 1000), bucket(from + HOUR, 4600)]);
      const input = {
        streamId: STREAM,
        metricName: name,
        // Not on the hour: the hour the window starts in counts too.
        from: new Date(from + 10 * MIN),
        to: new Date(from + 2 * HOUR),
        grain: "minute" as const,
      };
      const service = buildService({ now: () => NOW });
      const { grain, points } = await service.getMetricBuckets(input);
      expect(grain).toBe("hour");
      expect(points.map((p) => p.increasePerSecond)).toEqual([0, 1]);
      const byLabel = await service.getMetricBucketsByLabel({
        ...input,
        groupBy: "method",
        aggregation: "rate",
      });
      expect(byLabel.grain).toBe("hour");
      expect(byLabel.groups[0]?.points).toEqual(points);
    });

    it("leaves out stored buckets that are no finite number", async () => {
      const { db } = test;
      const from = NOW.getTime() - 3 * MIN;
      await db
        .insert(schema.metricMinuteBuckets)
        .values([
          bucket(from, 10),
          { ...bucket(from + MIN, Number.NaN), last: 20 },
          bucket(from + 2 * MIN, Infinity),
        ]);
      const result = await buildService({ now: () => NOW }).getMetricBuckets({
        streamId: STREAM,
        metricName: name,
        from: new Date(from),
        to: NOW,
      });
      expect(result.points.map((p) => p.sum)).toEqual([10]);
      expect(GetMetricBucketsResultSchema.safeParse(result).success).toBe(true);
    });
  });

  it("listMetricNames finds the exact name behind more matches than the limit", async () => {
    const now = new Date("2026-06-01T12:00:00.000Z");
    await test.db.insert(schema.metricNames).values(
      ["requests", ...Array.from({ length: 60 }, (_, i) => `a${i}.requests`)].map((name) => ({
        streamId: STREAM,
        name,
        type: "gauge" as const,
        lastSeenAt: now,
      })),
    );
    const { names } = await buildService().listMetricNames({
      streamId: STREAM,
      query: "requests",
      limit: 50,
    });
    expect(names).toHaveLength(50);
    expect(names[0]?.name).toBe("requests");
  });

  /** 14 regions (the later ones larger), one series without the label. */
  async function seedRegions({ now }: { now: Date }) {
    const { db } = test;
    const name = "requests";
    const HOUR = 3_600_000;
    const labelSets = [
      ...Array.from({ length: 14 }, (_, i) => ({
        region: `region-${String(i).padStart(2, "0")}`,
      })),
      {},
    ];
    for (const [i, labels] of labelSets.entries()) {
      const seriesId = computeSeriesId({ streamId: STREAM, name, labels });
      await db.insert(schema.metricSeries).values({
        id: seriesId,
        streamId: STREAM,
        name,
        labels,
        counterKind: null,
        firstSeenAt: new Date(now.getTime() - 24 * HOUR),
        lastSeenAt: now,
      });
      const mk = (bucketStart: Date) => ({
        seriesId,
        bucketStart,
        count: 1,
        sum: i + 1,
        min: i + 1,
        max: i + 1,
        last: i + 1,
        lastTs: new Date(bucketStart.getTime() + 30_000),
        deltaSum: i + 1,
      });
      await db
        .insert(schema.metricHourlyBuckets)
        .values(mk(floorToHour(new Date(now.getTime() - 20 * HOUR))));
      for (const minutesAgo of [5, 10, 15]) {
        await db
          .insert(schema.metricMinuteBuckets)
          .values(mk(floorToMinute(new Date(now.getTime() - minutesAgo * 60_000))));
      }
    }
    return name;
  }

  for (const [grain, hours] of [["minute", 1], ["hour", 24]] as const) {
    it(`getMetricBucketsByLabel: the series add up to the metric at ${grain} grain`, async () => {
      const now = new Date("2026-06-01T12:30:00.000Z");
      await test.db
        .update(schema.metricStreams)
        .set({ config: { ...DEFAULT_METRIC_STREAM_CONFIG, minuteRetentionHours: 6 } })
        .where(eq(schema.metricStreams.id, STREAM));
      const metricName = await seedRegions({ now });
      const service = buildService({ now: () => now });
      const window = {
        streamId: STREAM,
        metricName,
        from: new Date(now.getTime() - hours * 3_600_000),
        to: now,
        grain,
      };
      const whole = await service.getMetricBuckets(window);
      const split = await service.getMetricBucketsByLabel({
        ...window,
        groupBy: "region",
        aggregation: "sum",
      });

      // The nine largest (the series without the label is the largest), by name.
      expect(split.groups.map((g) => g.value)).toEqual([
        ...["06", "07", "08", "09", "10", "11", "12", "13"].map((n) => `region-${n}`),
        null,
      ]);
      expect(split.other?.valueCount).toBe(6);

      const added = new Map<number, number>();
      for (const { points } of [...split.groups, split.other ?? { points: [] }]) {
        for (const p of points) {
          const key = p.bucketStart.getTime();
          added.set(key, (added.get(key) ?? 0) + p.sum);
        }
      }
      expect(whole.points.length).toBeGreaterThan(1);
      expect([...added].toSorted(([a], [b]) => a - b)).toEqual(
        whole.points.map((p) => [p.bucketStart.getTime(), p.sum]),
      );
    });
  }

  it("getMetricBucketsByLabel keeps every value when they fit", async () => {
    const now = new Date("2026-06-01T12:30:00.000Z");
    const metricName = await seedRegions({ now });
    const split = await buildService({ now: () => now }).getMetricBucketsByLabel({
      streamId: STREAM,
      metricName,
      from: new Date(now.getTime() - 3_600_000),
      to: now,
      groupBy: "missing-label",
      aggregation: "avg",
    });
    expect(split.groups.map((g) => g.value)).toEqual([null]);
    expect(split.other).toBeNull();
  });

  it("setSystemLinks replaces the whole set (picker semantics, not a patch)", async () => {
    const service = buildService();
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a", "sys-b"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([
      "sys-a",
      "sys-b",
    ]);

    // A second call REPLACES: sys-a is dropped, sys-c added, sys-b kept.
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-b", "sys-c"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([
      "sys-b",
      "sys-c",
    ]);

    // De-dupes a repeated id; clears to empty on an empty set.
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-b", "sys-b"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([
      "sys-b",
    ]);
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: [],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([]);
  });

  it("setSystemLinks gates ONLY newly-added systems; retained/removed need no readability", async () => {
    const service = buildService();
    // Seed a link the caller can (hypothetically) not read.
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-existing"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });

    const seen: string[][] = [];
    const spy: AssertAddedSystemsReadable = async (added) => {
      seen.push(added);
    };

    // Keep sys-existing (retained), remove nothing, add sys-new: only sys-new
    // is gated - the retained id is NOT re-checked.
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-existing", "sys-new"],
      assertAddedReadable: spy,
    }, { emitHook: async () => {} });
    expect(seen).toEqual([["sys-new"]]);

    // A pure REMOVE (drop sys-new, keep sys-existing) adds nothing -> gate over [].
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-existing"],
      assertAddedReadable: spy,
    }, { emitHook: async () => {} });
    expect(seen[1]).toEqual([]);
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([
      "sys-existing",
    ]);
  });

  it("setSystemLinks blocks the write when the added-gate rejects (nothing persists)", async () => {
    const service = buildService();
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    const deny: AssertAddedSystemsReadable = async () => {
      throw new Error("forbidden: cannot read sys-secret");
    };
    await expect(
      service.setSystemLinks({
        streamId: STREAM,
        systemIds: ["sys-a", "sys-secret"],
        assertAddedReadable: deny,
      }, { emitHook: async () => {} }),
    ).rejects.toThrow(/forbidden/i);
    // The prior set is untouched (delete+insert happens AFTER the gate).
    expect((await service.listSystemLinks({ streamId: STREAM })).systemIds).toEqual([
      "sys-a",
    ]);
  });

  it("setSystemLinks checks existence BEFORE the added-gate (NOT_FOUND, gate never called)", async () => {
    const service = buildService();
    const spy = mock<AssertAddedSystemsReadable>(async () => {});
    await expect(
      service.setSystemLinks({
        streamId: "ghost-stream",
        systemIds: ["sys-a"],
        assertAddedReadable: spy,
      }, { emitHook: async () => {} }),
    ).rejects.toThrow(/not found/i);
    expect(spy).not.toHaveBeenCalled();
  });

  it("listStreamsForSystem returns the linked streams with names (joined)", async () => {
    const { db } = test;
    await db.insert(schema.metricStreams).values({
      id: "stream-2",
      name: "Second stream",
      config: DEFAULT_METRIC_STREAM_CONFIG,
      createdAt: CREATED,
      updatedAt: CREATED,
    });
    const service = buildService();
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    await service.setSystemLinks({
      streamId: "stream-2",
      systemIds: ["sys-a"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });

    const result = await service.listStreamsForSystem({ systemId: "sys-a" });
    // Ordered by name: "Second stream" < "Service IT".
    expect(result.streams).toEqual([
      { id: "stream-2", name: "Second stream" },
      { id: STREAM, name: "Service IT" },
    ]);
    // A system with no links resolves to nothing.
    expect(
      (await service.listStreamsForSystem({ systemId: "sys-none" })).streams,
    ).toEqual([]);
  });

  it("listLinkedStreamStatuses groups systems, attaches newest recent event, drops stale", async () => {
    const { db } = test;
    const nowTs = new Date("2026-02-01T12:00:00.000Z");
    const service = buildService({ now: () => nowTs });
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a", "sys-b"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });

    // Two events: a stale one (>24h old, must be ignored) and a recent newest one.
    await db.insert(schema.metricImportantEvents).values([
      {
        id: "evt-stale",
        streamId: STREAM,
        ts: new Date("2026-01-30T00:00:00.000Z"),
        type: "series_cap" as const,
        title: "old",
      },
      {
        id: "evt-recent-old",
        streamId: STREAM,
        ts: new Date("2026-02-01T06:00:00.000Z"),
        type: "silence" as const,
        title: "recent but not newest",
      },
      {
        id: "evt-recent-new",
        streamId: STREAM,
        ts: new Date("2026-02-01T11:00:00.000Z"),
        type: "scrape_failing" as const,
        title: "newest recent",
      },
    ]);

    const result = await service.listLinkedStreamStatuses({
      systemIds: ["sys-a", "sys-b"],
    });
    expect(result.matches).toHaveLength(1);
    const match = result.matches[0]!;
    expect(match.id).toBe(STREAM);
    expect(match.name).toBe("Service IT");
    expect([...match.systemIds].sort()).toEqual(["sys-a", "sys-b"]);
    // Newest RECENT event within 24h wins; the stale one is excluded.
    expect(match.lastImportantEvent).toEqual({
      type: "scrape_failing",
      ts: new Date("2026-02-01T11:00:00.000Z"),
    });
  });

  it("listLinkedStreamStatuses returns null event when none in the 24h window", async () => {
    const { db } = test;
    const nowTs = new Date("2026-02-01T12:00:00.000Z");
    const service = buildService({ now: () => nowTs });
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    await db.insert(schema.metricImportantEvents).values({
      id: "evt-stale-only",
      streamId: STREAM,
      ts: new Date("2026-01-01T00:00:00.000Z"),
      type: "series_cap" as const,
      title: "way old",
    });
    const result = await service.listLinkedStreamStatuses({ systemIds: ["sys-a"] });
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]!.lastImportantEvent).toBeNull();
    // Empty request short-circuits.
    expect((await service.listLinkedStreamStatuses({ systemIds: [] })).matches).toEqual(
      [],
    );
  });

  it("listLinkedStreamStatuses: a benign NEWER event does not MASK an active failure", async () => {
    const { db } = test;
    const nowTs = new Date("2026-02-01T12:00:00.000Z");
    const service = buildService({ now: () => nowTs });
    await service.setSystemLinks({
      streamId: STREAM,
      systemIds: ["sys-a"],
      assertAddedReadable: allowAll,
    }, { emitHook: async () => {} });
    // A scrape_failing, then a NEWER silence_recovered. Without the type filter
    // the recovery (newest of ANY type) would win and the deriver would emit no
    // signal - hiding the active failure. The filter constrains the lookup to
    // signal-worthy types, so the scrape_failing surfaces.
    await db.insert(schema.metricImportantEvents).values([
      {
        id: "evt-failing",
        streamId: STREAM,
        ts: new Date("2026-02-01T10:00:00.000Z"),
        type: "scrape_failing" as const,
        title: "scrape failing",
      },
      {
        id: "evt-recovered",
        streamId: STREAM,
        ts: new Date("2026-02-01T11:30:00.000Z"),
        type: "silence_recovered" as const,
        title: "benign newer recovery",
      },
    ]);
    const result = await service.listLinkedStreamStatuses({ systemIds: ["sys-a"] });
    expect(result.matches[0]!.lastImportantEvent).toEqual({
      type: "scrape_failing",
      ts: new Date("2026-02-01T10:00:00.000Z"),
    });
  });
});
