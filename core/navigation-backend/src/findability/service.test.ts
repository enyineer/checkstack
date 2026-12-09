import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { DEFAULT_FINDABILITY_SETTINGS } from "@checkstack/navigation-common";
import { createFindabilityService } from "./service";
import { createNavigationRouter } from "../router";
import { createInMemoryNavigationStore } from "../testing/in-memory-store";
import {
  createInMemoryFindabilitySettings,
  createInMemoryFindabilityStore,
} from "../testing/in-memory-findability";

function setup({ enabled = false }: { enabled?: boolean } = {}) {
  let now = new Date("2026-06-10T12:00:00Z");
  const memory = createInMemoryFindabilityStore();
  const settings = createInMemoryFindabilitySettings({
    ...DEFAULT_FINDABILITY_SETTINGS,
    enabled,
  });
  const service = createFindabilityService({
    store: memory.store,
    settings,
    now: () => now,
  });
  return {
    service,
    memory,
    setNow: (next: Date) => {
      now = next;
    },
  };
}

const view = { metric: "page_view", routeId: "catalog.systems", bucket: "", count: 1, totalMs: 0 } as const;

describe("findability service", () => {
  it("stores nothing while collection is off (the default)", async () => {
    const { service, memory } = setup();
    expect(await service.getStatus()).toEqual({
      enabled: false,
      recordSearchTerms: false,
    });
    expect(await service.record({ counters: [view] })).toEqual({ accepted: false });
    expect(memory.days.size).toBe(0);
  });

  it("adds counters to today's row once enabled", async () => {
    const { service, memory } = setup({ enabled: true });
    await service.record({ counters: [view] });
    await service.record({ counters: [{ ...view, count: 2 }] });
    expect([...(memory.days.get("2026-06-10")?.values() ?? [])]).toEqual([
      { metric: "page_view", routeId: "catalog.systems", bucket: "", count: 3, totalMs: 0 },
    ]);
  });

  it("keeps search terms only when the admin turns them on", async () => {
    const { service } = setup({ enabled: true });
    const search = {
      metric: "search_zero_results",
      routeId: "",
      bucket: "Alert Rules",
      count: 1,
      totalMs: 0,
    } as const;
    await service.record({ counters: [search] });
    await service.setSettings({ update: { recordSearchTerms: true } });
    await service.record({ counters: [search] });
    const report = await service.getReport({ days: 30 });
    expect(report.searchesLedNowhere).toEqual([
      { term: "", withoutResults: 1, abandoned: 0 },
      { term: "alert rules", withoutResults: 1, abandoned: 0 },
    ]);
  });

  it("prunes days outside the retention window when retention shrinks and on sweep", async () => {
    const { service, memory, setNow } = setup({ enabled: true });
    setNow(new Date("2026-01-01T12:00:00Z"));
    await service.record({ counters: [view] });
    setNow(new Date("2026-06-10T12:00:00Z"));
    await service.record({ counters: [view] });
    expect(memory.days.size).toBe(2);

    await service.setSettings({ update: { retentionDays: 30 } });
    expect([...memory.days.keys()]).toEqual(["2026-06-10"]);

    setNow(new Date("2026-08-01T12:00:00Z"));
    expect(await service.sweep()).toBe(1);
    expect(memory.days.size).toBe(0);
  });

  it("caps the report window by the retention window", async () => {
    const { service } = setup({ enabled: true });
    await service.setSettings({ update: { retentionDays: 7 } });
    const report = await service.getReport({ days: 365 });
    expect(report.since).toBe("2026-06-04");
  });

  it("rejects an invalid retention", async () => {
    const { service } = setup();
    await expect(
      service.setSettings({ update: { retentionDays: 1 } }),
    ).rejects.toThrow();
  });

  it("clears every counter but keeps the settings", async () => {
    const { service, memory } = setup({ enabled: true });
    await service.record({ counters: [view] });
    expect(await service.clear()).toEqual({ deletedRows: 1 });
    expect(memory.days.size).toBe(0);
    expect((await service.getSettings()).enabled).toBe(true);
  });
});

describe("findability router", () => {
  const user: RealUser = { type: "user", id: "user-a" };
  const admin: RealUser = {
    type: "user",
    id: "admin",
    accessRules: ["test-plugin.findability.manage"],
  };
  const asAdmin = { context: createMockRpcContext({ user: admin }) };
  const memory = createInMemoryFindabilityStore();
  const router = createNavigationRouter({
    store: createInMemoryNavigationStore({ now: () => new Date() }).store,
    findability: createFindabilityService({
      store: memory.store,
      settings: createInMemoryFindabilitySettings(),
    }),
    resourceResolvers: { get: () => undefined },
    logger: { warn: () => {} },
  });
  const as = { context: createMockRpcContext({ user }) };

  it("a user without the findability rule cannot read or change settings", async () => {
    await expect(call(router.getFindabilitySettings, undefined, as)).rejects.toThrow(
      "Missing access",
    );
    await expect(
      call(router.setFindabilitySettings, { enabled: true }, as),
    ).rejects.toThrow("Missing access");
    await expect(call(router.getFindabilityReport, { days: 30 }, as)).rejects.toThrow(
      "Missing access",
    );
    await expect(call(router.clearFindabilityData, undefined, as)).rejects.toThrow(
      "Missing access",
    );
  });

  it("every signed-in user may read the status (to know whether to collect)", async () => {
    expect(await call(router.getFindabilityStatus, undefined, as)).toEqual({
      enabled: false,
      recordSearchTerms: false,
    });
  });

  it("ingest never stores the caller's identity", async () => {
    await call(router.setFindabilitySettings, { enabled: true }, asAdmin);
    expect(
      await call(router.recordFindability, { counters: [view] }, as),
    ).toEqual({ accepted: true });
    const stored = JSON.stringify([...memory.days.entries()].map(([d, m]) => [d, [...m.values()]]));
    expect(stored).not.toContain("user-a");
  });

  it("rejects a malformed batch at the contract boundary", async () => {
    await expect(
      call(
        router.recordFindability,
        {
          counters: [{ ...view, routeId: "/systems/123" }],
        },
        as,
      ),
    ).rejects.toThrow();
  });
});
