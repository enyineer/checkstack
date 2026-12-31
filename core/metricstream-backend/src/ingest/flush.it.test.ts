/**
 * The flush against a real database: what a failing write costs, and the
 * series-cap important-event emission + dedup. The latter drives the REAL
 * flush path (`createMetricFlusher.flushDrained` -> fold -> `writeFlushPlan` in a
 * real transaction) against real Postgres, with a MOCK recorder, and asserts a
 * `series_cap` event fires once when the cardinality cap drops series and is
 * DEDUPED within the 10-minute window (one event per episode, not per flush).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  createMockSignalService,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  DEFAULT_METRIC_STREAM_CONFIG,
  type MetricStreamConfig,
  type NormalizedDatapoint,
  type RecordImportantEventInput,
} from "@checkstack/metricstream-common";
import * as schema from "../schema";
import { createStorage } from "../storage";
import type { ImportantEventRecorder } from "../events/recorder";
import type { StreamConfigResolver } from "./stream-config";
import { createMetricFlusher, SERIES_CAP_EVENT_DEDUP_MS } from "./flush";
import type { BufferedDatapoint } from "./sink";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const STREAM = "flush-cap-it-stream";
const CREATED = new Date("2026-01-01T00:00:00.000Z");

/** A batch of `count` brand-new gauge series (unique labels), all one metric. */
function newSeriesBatch(count: number, salt: string, ts: Date): BufferedDatapoint[] {
  return Array.from({ length: count }, (_, i) => {
    const datapoint: NormalizedDatapoint = {
      name: "widgets",
      type: "gauge",
      labels: { host: `${salt}-${i}` },
      value: i,
      ts,
    };
    return { streamId: STREAM, datapoint };
  });
}

function createImportantEventRecorderStub(): ImportantEventRecorder {
  return {
    record: async (input) => ({
      ...input,
      id: "x",
      detail: input.detail ?? null,
      createdAt: new Date(),
    }),
  };
}

describe.skipIf(!isIntegrationEnabled())(
  "metricstream flush series-cap events (integration)",
  () => {
    let test: TestDb<typeof schema>;

    beforeAll(async () => {
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
    });
    afterAll(async () => {
      await test.dispose();
    });

    beforeEach(async () => {
      const { db } = test;
      await db.delete(schema.metricMinuteBuckets);
      await db.delete(schema.metricSeries);
      await db.delete(schema.metricNames);
      await db.delete(schema.metricImportantEvents);
      await db.delete(schema.metricStreamActivity);
      await db.delete(schema.metricStreams);
      await db.insert(schema.metricStreams).values({
        id: STREAM,
        name: "Flush Cap IT",
        config: DEFAULT_METRIC_STREAM_CONFIG,
        createdAt: CREATED,
        updatedAt: CREATED,
      });
    });

    it("emits one series_cap event and dedups within the 10-minute window", async () => {
      const { db } = test;
      const recorded: RecordImportantEventInput[] = [];
      const recorder: ImportantEventRecorder = {
        record: async (input) => {
          recorded.push(input);
          return { ...input, id: "x", detail: input.detail ?? null, createdAt: new Date() };
        },
      };
      // Cap of 1: the first new series is admitted, the rest are dropped.
      const config: MetricStreamConfig = { ...DEFAULT_METRIC_STREAM_CONFIG, seriesCap: 1 };
      const configResolver: StreamConfigResolver = { resolve: async () => config };

      let clock = new Date("2026-06-01T12:00:00.000Z");
      const flusher = createMetricFlusher({
        db,
        storage: createStorage({ db }),
        recorder,
        signalService: createMockSignalService(),
        configResolver,
        logger: createMockLogger(),
        now: () => clock,
      });

      // Flush 1: 4 new series, cap 1 -> 3 dropped -> ONE event.
      await flusher.flushDrained(
        new Map([[STREAM, newSeriesBatch(4, "a", clock)]]),
      );
      expect(recorded).toHaveLength(1);
      expect(recorded[0]!.type).toBe("series_cap");

      // Flush 2, five minutes later (< dedup window): more drops, NO new event.
      clock = new Date(clock.getTime() + 5 * 60_000);
      await flusher.flushDrained(
        new Map([[STREAM, newSeriesBatch(4, "b", clock)]]),
      );
      expect(recorded).toHaveLength(1);

      // Flush 3, past the dedup window: a fresh episode -> a second event.
      clock = new Date(clock.getTime() + SERIES_CAP_EVENT_DEDUP_MS + 60_000);
      await flusher.flushDrained(
        new Map([[STREAM, newSeriesBatch(4, "c", clock)]]),
      );
      expect(recorded).toHaveLength(2);

      // The one admitted series persisted; the metric name counts exactly 1.
      const [nameRow] = await db
        .select({ seriesCount: schema.metricNames.seriesCount })
        .from(schema.metricNames);
      expect(Number(nameRow!.seriesCount)).toBe(1);
    });

    function build({
      resolve = async () => DEFAULT_METRIC_STREAM_CONFIG,
      storage = {},
    }: {
      resolve?: StreamConfigResolver["resolve"];
      storage?: Partial<ReturnType<typeof createStorage>>;
    } = {}) {
      const { db } = test;
      return createMetricFlusher({
        db,
        storage: { ...createStorage({ db }), ...storage },
        recorder: createImportantEventRecorderStub(),
        signalService: createMockSignalService(),
        configResolver: { resolve },
        logger: createMockLogger(),
        retryDelaysMs: [0, 0],
      });
    }
    const storedSeries = async () =>
      (await test.db.select({ labels: schema.metricSeries.labels }).from(schema.metricSeries))
        .map(({ labels }) => labels.host)
        .toSorted();
    const droppedDatapoints = async () => {
      const [row] = await test.db.select().from(schema.metricStreamActivity);
      return Number(row?.droppedDatapointsCount);
    };

    it("loses only the datapoint the database refuses", async () => {
      const at = new Date();
      const batch = newSeriesBatch(9, "ok", at);
      // Past the sink on purpose: this is the second line of defense.
      batch.splice(4, 0, ...newSeriesBatch(1, "bad\u0000", at));
      await build().flushDrained(new Map([[STREAM, batch]]));
      expect(await storedSeries()).toEqual(
        Array.from({ length: 9 }, (_, index) => `ok-${index}`),
      );
      expect(await droppedDatapoints()).toBe(1);
    });

    it("writes the batch after an error that passes, once", async () => {
      let failures = 2;
      const flusher = build({
        resolve: async () => {
          if (failures-- > 0) throw new Error("Connection terminated unexpectedly");
          return DEFAULT_METRIC_STREAM_CONFIG;
        },
      });
      await flusher.flushDrained(new Map([[STREAM, newSeriesBatch(3, "a", new Date())]]));
      expect(await storedSeries()).toHaveLength(3);
      expect(await droppedDatapoints()).toBe(0);
    });

    it("counts a lost batch and goes on with the other streams", async () => {
      await test.db.insert(schema.metricStreams).values({
        id: "other",
        name: "Other",
        config: DEFAULT_METRIC_STREAM_CONFIG,
        createdAt: CREATED,
        updatedAt: CREATED,
      });
      const flusher = build({
        resolve: async (streamId) => {
          if (streamId === STREAM) throw new Error("stored config is broken");
          return DEFAULT_METRIC_STREAM_CONFIG;
        },
      });
      const batch = newSeriesBatch(2, "a", new Date());
      await flusher.flushDrained(
        new Map([
          [STREAM, batch],
          ["other", batch.map((item) => ({ ...item, streamId: "other" }))],
        ]),
      );
      expect(await storedSeries()).toHaveLength(2);
      const rows = await test.db.select().from(schema.metricStreamActivity);
      expect(
        rows.map((row) => [row.streamId, Number(row.droppedDatapointsCount)]).toSorted(),
      ).toEqual([
        [STREAM, 2],
        ["other", 0],
      ]);
    });

    it("two pods with the same series in another order do not block each other", async () => {
      const at = new Date();
      const batch = newSeriesBatch(1500, "a", at);
      await build().flushDrained(new Map([[STREAM, batch]]));
      let attempts = 0;
      const counting = {
        countStreamSeries: async (
          args: Parameters<ReturnType<typeof createStorage>["countStreamSeries"]>[0],
        ) => {
          attempts += 1;
          return createStorage({ db: test.db }).countStreamSeries(args);
        },
      };
      const pods = [build({ storage: counting }), build({ storage: counting })];
      const rounds = 6;
      for (let round = 0; round < rounds; round += 1) {
        await Promise.all([
          pods[0]!.flushDrained(new Map([[STREAM, batch]])),
          pods[1]!.flushDrained(new Map([[STREAM, batch.toReversed()]])),
        ]);
      }
      // No attempt failed, so none was repeated.
      expect(attempts).toBe(rounds * 2);
      const [bucket] = await test.db.select().from(schema.metricMinuteBuckets).limit(1);
      expect(Number(bucket?.count)).toBe(1 + rounds * 2);
    });
  },
);
