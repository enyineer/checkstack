import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";
import { createNotificationRouter } from "./router";
import * as schema from "./schema";

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["notification.notification.manage"],
};

interface Captured {
  text: string;
  params: unknown[];
}

/** A router over REAL drizzle query building and a fake pg client that records the SQL. */
function build() {
  const queries: Captured[] = [];
  const client = {
    query: async (
      config: { text: string; values?: unknown[] },
      values?: unknown[],
    ) => {
      const text = config.text;
      queries.push({ text, params: values ?? config.values ?? [] });
      // The count query is array-mode: one (status, count) row per outcome.
      if (/count\(\*\)/i.test(text)) {
        return { rows: [["failure", 40], ["success", 2]], fields: [], rowCount: 2 };
      }
      return { rows: [], fields: [], rowCount: 0 };
    },
  };
  const db = drizzle({ client: client as never, schema });
  const router = createNotificationRouter({
    database: db as never,
    verification: {} as never,
    configService: {} as never,
    signalService: {} as never,
    strategyRegistry: { getStrategies: () => [] } as never,
    rpcApi: { forPlugin: () => ({}) } as never,
    logger,
    cache: {} as never,
  });
  return { router, queries };
}

const context = () =>
  createMockRpcContext({ pluginMetadata: testPluginMetadata({ pluginId: "notification" }), user: admin });

describe("getDeliveryAttempts filters (server-side, before paging)", () => {
  it("applies channel, status and time range to BOTH the page and the total", async () => {
    const { router, queries } = build();
    const from = new Date("2026-03-01T00:00:00Z");
    const to = new Date("2026-03-02T00:00:00Z");
    const result = await call(
      router.getDeliveryAttempts,
      {
        limit: 25,
        offset: 50,
        strategyQualifiedId: "notification-slack.slack",
        status: "failure",
        from,
        to,
      },
      { context: context() },
    );
    expect(result.total).toBe(42);
    expect(result.statusCounts).toEqual({ success: 2, failure: 40 });
    const counts = queries.find((q) => /count\(\*\)/i.test(q.text));
    expect(counts?.text).toMatch(/group by "notification_delivery_attempts"\."status"/i);
    expect(result.limit).toBe(25);
    expect(result.offset).toBe(50);
    expect(queries).toHaveLength(2);
    for (const q of queries) {
      expect(q.text).toContain('"strategy_qualified_id" = $');
      expect(q.text).toContain('"status" = $');
      expect(q.text).toContain('"attempted_at" >= $');
      expect(q.text).toContain('"attempted_at" < $');
      expect(q.params).toContain("notification-slack.slack");
      expect(q.params).toContain("failure");
    }
    const page = queries.find((q) => /limit/i.test(q.text));
    expect(page?.text).toMatch(/order by .*"attempted_at" desc/i);
    expect(page?.params).toContain(25);
    expect(page?.params).toContain(50);
  });

  it("applies no WHERE when no filter is given", async () => {
    const { router, queries } = build();
    await call(router.getDeliveryAttempts, { limit: 10, offset: 0 }, { context: context() });
    expect(queries.every((q) => !/ where /i.test(q.text))).toBe(true);
  });

  it("filters by a single channel only", async () => {
    const { router, queries } = build();
    await call(
      router.getDeliveryAttempts,
      { limit: 10, offset: 0, strategyQualifiedId: "notification-discord.discord" },
      { context: context() },
    );
    for (const q of queries) {
      expect(q.text).toContain('"strategy_qualified_id" = $');
      expect(q.text).not.toContain('"status" = $');
    }
  });

  it("rejects an unknown status value at the contract", async () => {
    const { router } = build();
    let caught: unknown;
    try {
      await call(
        router.getDeliveryAttempts,
        { limit: 10, offset: 0, status: "weird" as never },
        { context: context() },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
  });
});
