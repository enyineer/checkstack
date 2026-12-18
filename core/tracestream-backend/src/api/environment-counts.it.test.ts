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
import { createTracestreamService, type TracestreamService } from "./service";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const NOW = new Date("2026-03-01T12:00:00.000Z");
const at = (iso: string) => new Date(iso);

describe.skipIf(!isIntegrationEnabled())(
  "tracestream environment + counts (integration)",
  () => {
    let test: TestDb<typeof schema>;
    let service: TracestreamService;

    beforeAll(async () => {
      // Applies the FULL migration chain, including the environment column.
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
      service = createTracestreamService({
        storage: createStorage({ db: test.db }),
        logger: createMockLogger(),
        now: () => NOW,
      });
    });
    afterAll(async () => {
      await test.dispose();
    });
    beforeEach(async () => {
      await test.db.delete(schema.traceSummaries);
      await test.db.delete(schema.traceStreams);
    });

    it("persists, updates and clears a stream's environment", async () => {
      const created = await service.createStream({
        name: "Prod traces",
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

    it("counts traces started in the window with error traces as problems", async () => {
      const a = await service.createStream({ name: "A" }, { emitHook: async () => {} });
      const b = await service.createStream({ name: "B" }, { emitHook: async () => {} });
      const row = (
        streamId: string,
        traceId: string,
        start: string,
        hasError: boolean,
      ) => ({
        streamId,
        traceId,
        rootServiceName: "gateway",
        rootSpanName: "GET /pay",
        startTs: at(start),
        durationMs: 5,
        spanCount: 1,
        errorSpanCount: hasError ? 1 : 0,
        hasError,
        retained: true,
        lastSpanAt: at(start),
      });
      await test.db.insert(schema.traceSummaries).values([
        row(a.id, "t1", "2026-03-01T10:00:00Z", false),
        row(a.id, "t2", "2026-03-01T10:05:00Z", true),
        row(a.id, "t3", "2026-02-25T10:00:00Z", true), // before the window
        row(b.id, "t4", "2026-03-01T11:00:00Z", true),
      ]);
      const counted = await service.countTracesInStreams({
        streamIds: [a.id, b.id],
        from: at("2026-03-01T06:00:00Z"),
        to: NOW,
      });
      expect(counted.total).toBe(3);
      expect(counted.problems).toBe(2);
      expect(counted.byStream).toEqual(
        [
          { streamId: a.id, count: 2 },
          { streamId: b.id, count: 1 },
        ].toSorted((x, y) => x.streamId.localeCompare(y.streamId)),
      );
    });

    it("counts nothing for an empty stream list", async () => {
      expect(
        await service.countTracesInStreams({
          streamIds: [],
          from: new Date(0),
          to: NOW,
        }),
      ).toEqual({ total: 0, problems: 0, byStream: [] });
    });
  },
);
