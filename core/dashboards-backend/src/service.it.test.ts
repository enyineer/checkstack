/**
 * Integration test (real Postgres) for the DashboardService. Gated behind
 * `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { CreateDashboardInputSchema, PanelSchema } from "@checkstack/dashboards-common";
import * as schema from "./schema";
import { DashboardService, toSummary } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("DashboardService (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: DashboardService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new DashboardService(testDb.db);
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  const panel = PanelSchema.parse({
    id: "p1",
    type: "dashboards.stat",
    gridPos: { x: 0, y: 0, w: 6, h: 4 },
  });

  it("round-trips a dashboard with panels and settings", async () => {
    const created = await service.create({
      input: CreateDashboardInputSchema.parse({
        systemId: "sys-1",
        title: "API",
        tags: ["prod"],
        panels: [panel],
      }),
      createdBy: "user-1",
    });
    const loaded = await service.get({ id: created.id });
    expect(loaded?.panels).toEqual([panel]);
    expect(loaded?.settings.timeRange).toEqual({ from: "now-6h", to: "now" });
    expect(loaded && toSummary(loaded).panelCount).toBe(1);
  });

  it("patches only the given fields", async () => {
    const created = await service.create({
      input: CreateDashboardInputSchema.parse({ systemId: "sys-1", title: "Keep" }),
      createdBy: null,
    });
    const updated = await service.update({
      input: { id: created.id, description: "new" },
    });
    expect(updated?.title).toBe("Keep");
    expect(updated?.description).toBe("new");
    expect(await service.update({ input: { id: "missing", title: "x" } })).toBeUndefined();
  });

  it("lists per system and cleans up a deleted system", async () => {
    await service.create({
      input: CreateDashboardInputSchema.parse({ systemId: "sys-2", title: "Other" }),
      createdBy: null,
    });
    expect((await service.listForSystem({ systemId: "sys-2" })).length).toBe(1);
    expect(await service.deleteForSystem({ systemId: "sys-1" })).toHaveLength(2);
    expect(await service.listForSystem({ systemId: "sys-1" })).toEqual([]);
    expect((await service.list()).map((d) => d.systemId)).toEqual(["sys-2"]);
  });

  it("searches titles with LIKE wildcards escaped", async () => {
    await service.create({
      input: CreateDashboardInputSchema.parse({ systemId: "sys-3", title: "100% uptime" }),
      createdBy: null,
    });
    expect((await service.search({ query: "100%", limit: 5 })).map((r) => r.name)).toEqual([
      "100% uptime",
    ]);
    expect(await service.search({ query: "_", limit: 5 })).toEqual([]);
  });

  it("inTransaction: commits the write and announces links once; a later failure rolls it back", async () => {
    const announced: string[] = [];
    const own = new DashboardService(testDb.db, {
      onLinksChanged: async () => {
        announced.push("links");
      },
    });
    const created = await own.inTransaction({
      run: async ({ store }) => {
        const row = await store.create({
          input: CreateDashboardInputSchema.parse({ systemId: "sys-tx", title: "Tx ok" }),
          createdBy: null,
        });
        // Held back until the transaction commits.
        expect(announced).toEqual([]);
        return row;
      },
    });
    expect(announced).toEqual(["links"]);
    expect(await own.get({ id: created.id })).toBeDefined();

    await expect(
      own.inTransaction({
        run: async ({ store }) => {
          await store.create({
            input: CreateDashboardInputSchema.parse({ systemId: "sys-tx", title: "Tx rolled back" }),
            createdBy: null,
          });
          throw new Error("boom after write");
        },
      }),
    ).rejects.toThrow("boom after write");
    expect(announced).toEqual(["links"]);
    expect((await own.listForSystem({ systemId: "sys-tx" })).map((d) => d.title)).toEqual([
      "Tx ok",
    ]);
  });
});
