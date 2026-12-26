import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createStorage } from "../storage";
import {
  createMetricstreamService,
  type MetricstreamService,
} from "./service";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const NOW = new Date("2026-03-01T12:00:00.000Z");
const at = (iso: string) => new Date(iso);

describe.skipIf(!isIntegrationEnabled())(
  "metricstream environment + counts (integration)",
  () => {
    let test: TestDb<typeof schema>;
    let service: MetricstreamService;

    beforeAll(async () => {
      // Applies the FULL migration chain, including the environment column.
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
      service = createMetricstreamService({
        db: test.db,
        storage: createStorage({ db: test.db }),
        logger: createMockLogger(),
        now: () => NOW,
      });
    });
    afterAll(async () => {
      await test.dispose();
    });
    beforeEach(async () => {
      await test.db.delete(schema.metricSeries);
      await test.db.delete(schema.metricStreams);
    });

    it("persists, updates and clears a stream's environment", async () => {
      const created = await service.createStream({
        name: "Prod metrics",
        environmentId: "env-prod",
      }, { emitHook: async () => {} });
      expect(created.environmentId).toBe("env-prod");
      const moved = await service.updateStream({
        id: created.id,
        body: { environmentId: "env-stage" },
      }, { emitHook: async () => {} });
      expect(moved.environmentId).toBe("env-stage");
      const kept = await service.updateStream({
        id: created.id,
        body: { name: "Renamed" },
      }, { emitHook: async () => {} });
      expect(kept.environmentId).toBe("env-stage");
      const cleared = await service.updateStream({
        id: created.id,
        body: { environmentId: null },
      }, { emitHook: async () => {} });
      expect(cleared.environmentId).toBeNull();
    });

    it("resolves the scope to the selected environment plus streams without one", async () => {
      const prod = await service.createStream({
        name: "A prod",
        environmentId: "env-prod",
      }, { emitHook: async () => {} });
      await service.createStream({ name: "B stage", environmentId: "env-stage" }, { emitHook: async () => {} });
      const shared = await service.createStream({ name: "C shared" }, { emitHook: async () => {} });
      const inProd = await service.resolveStreamScope({
        environmentId: "env-prod",
      });
      expect(inProd.map((s) => s.id)).toEqual([prod.id, shared.id]);
      expect(await service.resolveStreamScope({})).toHaveLength(3);
    });

    it("counts the metrics seen in the window, per stream, however many series they have", async () => {
      const a = await service.createStream({ name: "A" }, { emitHook: async () => {} });
      const b = await service.createStream({ name: "B" }, { emitHook: async () => {} });
      const series = (
        id: string,
        streamId: string,
        first: string,
        last: string,
      ) => ({
        id,
        streamId,
        name: "m",
        labels: { id },
        counterKind: null,
        firstSeenAt: at(first),
        lastSeenAt: at(last),
      });
      await test.db.insert(schema.metricSeries).values([
        // Inside the window.
        series("a1", a.id, "2026-03-01T08:00:00Z", "2026-03-01T11:00:00Z"),
        // Started before the window but still reporting inside it.
        series("a2", a.id, "2026-02-20T00:00:00Z", "2026-03-01T10:30:00Z"),
        // Went silent before the window.
        series("a3", a.id, "2026-02-01T00:00:00Z", "2026-02-02T00:00:00Z"),
        // First seen after the window ends.
        series("a4", a.id, "2026-03-01T13:00:00Z", "2026-03-01T14:00:00Z"),
        series("b1", b.id, "2026-03-01T09:00:00Z", "2026-03-01T11:59:00Z"),
      ]);
      const counted = await service.countMetricsInStreams({
        streamIds: [a.id, b.id],
        from: at("2026-03-01T06:00:00Z"),
        to: NOW,
      });
      // a1 and a2 are two series of ONE metric.
      expect(counted.total).toBe(2);
      expect(counted.byStream).toEqual(
        [
          { streamId: a.id, count: 1 },
          { streamId: b.id, count: 1 },
        ].toSorted((x, y) => x.streamId.localeCompare(y.streamId)),
      );
      const seriesCounted = await service.countSeriesInStreams({
        streamIds: [a.id, b.id],
        from: at("2026-03-01T06:00:00Z"),
        to: NOW,
      });
      expect(seriesCounted.total).toBe(3);
      // Only the requested streams are counted.
      const onlyB = await service.countMetricsInStreams({
        streamIds: [b.id],
        from: at("2026-03-01T06:00:00Z"),
        to: NOW,
      });
      expect(onlyB.total).toBe(1);
    });

    it("counts nothing for an empty stream list", async () => {
      expect(
        await service.countMetricsInStreams({
          streamIds: [],
          from: new Date(0),
          to: NOW,
        }),
      ).toEqual({ total: 0, byStream: [] });
    });
  },
);
