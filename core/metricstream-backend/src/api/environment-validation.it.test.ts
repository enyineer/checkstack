import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import path from "node:path";
import {
  withTestDb,
  isIntegrationEnabled,
  createMockLogger,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createEnvironmentValidator } from "@checkstack/telemetry-backend";
import * as schema from "../schema";
import { createStorage } from "../storage";
import { clearDeletedEnvironment } from "../environment-cleanup";
import { createMetricstreamService, type MetricstreamService } from "./service";

const MIGRATIONS = path.join(import.meta.dir, "..", "..", "drizzle");
const KNOWN = new Set(["env-prod", "env-stage"]);

describe.skipIf(!isIntegrationEnabled())(
  "metricstream environment validation and cleanup (integration)",
  () => {
    let test: TestDb<typeof schema>;
    let service: MetricstreamService;

    beforeAll(async () => {
      test = await withTestDb({ schema, migrationsFolder: MIGRATIONS });
      service = createMetricstreamService({
        db: test.db,
        storage: createStorage({ db: test.db }),
        logger: createMockLogger(),
        validateEnvironment: createEnvironmentValidator({
          environmentExists: async (id) => KNOWN.has(id),
        }),
      });
    });
    afterAll(async () => {
      await test.dispose();
    });
    beforeEach(async () => {
      await test.db.delete(schema.metricStreams);
    });

    it("accepts a known environment and rejects an unknown one on create", async () => {
      const ok = await service.createStream({ name: "A", environmentId: "env-prod" });
      expect(ok.environmentId).toBe("env-prod");
      await expect(
        service.createStream({ name: "B", environmentId: "gone" }),
      ).rejects.toThrow(/Unknown environment "gone"/);
      const rows = await test.db.select().from(schema.metricStreams);
      expect(rows).toHaveLength(1);
    });

    it("rejects an unknown environment on update, keeps null and omitted valid", async () => {
      const stream = await service.createStream({ name: "A" });
      await expect(
        service.updateStream({ id: stream.id, body: { environmentId: "gone" } }),
      ).rejects.toThrow(/Unknown environment/);
      const renamed = await service.updateStream({ id: stream.id, body: { name: "A2" } });
      expect(renamed.environmentId).toBeNull();
      const moved = await service.updateStream({
        id: stream.id,
        body: { environmentId: "env-stage" },
      });
      expect(moved.environmentId).toBe("env-stage");
      const cleared = await service.updateStream({
        id: stream.id,
        body: { environmentId: null },
      });
      expect(cleared.environmentId).toBeNull();
    });

    it("clears the environment of streams when it is deleted, leaving others", async () => {
      const a = await service.createStream({ name: "A", environmentId: "env-prod" });
      const b = await service.createStream({ name: "B", environmentId: "env-stage" });
      const cleared = await clearDeletedEnvironment({
        db: test.db,
        environmentId: "env-prod",
      });
      expect(cleared).toBe(1);
      // Idempotent on a repeated delivery.
      expect(
        await clearDeletedEnvironment({ db: test.db, environmentId: "env-prod" }),
      ).toBe(0);
      expect((await service.getStream({ id: a.id })).environmentId).toBeNull();
      expect((await service.getStream({ id: b.id })).environmentId).toBe("env-stage");
    });
  },
);
