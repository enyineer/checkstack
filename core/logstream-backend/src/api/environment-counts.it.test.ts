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
import { createLogstreamService, type LogstreamService } from "./service";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const NOW = new Date("2026-03-01T12:00:00.000Z");

describe.skipIf(!isIntegrationEnabled())(
  "logstream environment + counts (integration)",
  () => {
    let test: TestDb<typeof schema>;
    let service: LogstreamService;

    beforeAll(async () => {
      // Applies the FULL migration chain, including the environment column.
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
      service = createLogstreamService({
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
      await test.db.delete(schema.logSeverityBuckets);
      await test.db.delete(schema.logSeverityHourly);
      await test.db.delete(schema.logStreams);
    });

    it("persists, updates and clears a stream's environment", async () => {
      const created = await service.createStream({
        name: "Prod logs",
        environmentId: "env-prod",
      }, { emitHook: async () => {} });
      expect(created.environmentId).toBe("env-prod");
      const plain = await service.createStream({ name: "Shared logs" }, { emitHook: async () => {} });
      expect(plain.environmentId).toBeNull();

      const moved = await service.updateStream({
        id: created.id,
        body: { environmentId: "env-stage" },
      }, { emitHook: async () => {} });
      expect(moved.environmentId).toBe("env-stage");
      // Omitted keeps it; null clears it.
      const renamed = await service.updateStream({
        id: created.id,
        body: { name: "Renamed" },
      }, { emitHook: async () => {} });
      expect(renamed.environmentId).toBe("env-stage");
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
      const all = await service.resolveStreamScope({});
      expect(all).toHaveLength(3);
    });

    it("counts lines from both tiers in one pass, per stream, with problems", async () => {
      const a = await service.createStream({ name: "A" }, { emitHook: async () => {} });
      const b = await service.createStream({ name: "B" }, { emitHook: async () => {} });
      const minute = new Date("2026-03-01T11:30:00.000Z");
      const oldHour = new Date("2026-03-01T06:00:00.000Z");
      await test.db.insert(schema.logSeverityBuckets).values([
        { streamId: a.id, bucketStart: minute, band: "info", count: 10 },
        { streamId: a.id, bucketStart: minute, band: "error", count: 2 },
        { streamId: b.id, bucketStart: minute, band: "fatal", count: 1 },
      ]);
      await test.db.insert(schema.logSeverityHourly).values([
        { streamId: a.id, bucketStart: oldHour, band: "info", count: 100 },
        { streamId: a.id, bucketStart: oldHour, band: "error", count: 5 },
      ]);

      const wide = await service.countLogsInStreams({
        streamIds: [a.id, b.id],
        from: new Date("2026-03-01T05:00:00.000Z"),
        to: NOW,
      });
      expect(wide.total).toBe(10 + 2 + 1 + 100 + 5);
      expect(wide.problems).toBe(2 + 1 + 5);
      expect(wide.byStream).toEqual(
        [
          { streamId: a.id, count: 117 },
          { streamId: b.id, count: 1 },
        ].toSorted((x, y) => x.streamId.localeCompare(y.streamId)),
      );

      // A narrow window sees only the minute tier, and excludes other streams.
      const narrow = await service.countLogsInStreams({
        streamIds: [a.id],
        from: new Date("2026-03-01T11:00:00.000Z"),
        to: NOW,
      });
      expect(narrow.total).toBe(12);
      expect(narrow.problems).toBe(2);
    });

    it("counts nothing for an empty stream list", async () => {
      expect(
        await service.countLogsInStreams({
          streamIds: [],
          from: new Date(0),
          to: NOW,
        }),
      ).toEqual({ total: 0, problems: 0, byStream: [] });
    });
  },
);
