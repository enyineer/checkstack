import { testPluginMetadata, Versioned } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { createMemoryConfig, createMockRpcContext } from "@checkstack/test-utils-backend";
import type { ConfigService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { markdownMessageFormat } from "@checkstack/notification-backend-api";
import type { RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { z } from "zod";
import {
  createFakeVerificationService,
  createMemoryDigestStore,
  createMemoryInteractionStore,
} from "./test-doubles";
import { UNREADABLE_CHANNEL_SETTINGS } from "./channel-state";
import { createNotificationRouter } from "./router";
import { createStrategyService } from "./strategy-service";

/**
 * runtime/7: opening Home asked the database for about 47 stored settings, one
 * row at a time, because every channel was read separately (enabled, settings,
 * layout and the person's own choice). These tests count the reads a page load
 * makes. A "query" is one call of the config service: each call is one SQL
 * statement (`getMany` reads all its rows in one).
 */

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
const CHANNELS = 12;

const NO_CAPABILITIES = {
  digest: false,
  interactions: false,
  connectionTest: false,
  team: false,
  personal: false,
  oauth: false,
  threads: false,
  images: false,
  urgentPage: false,
  requiresPublicBaseUrl: false,
} as const;

const adminConfig = new Versioned({
  version: 1,
  schema: z.object({ host: z.string().default("h") }),
});
const userConfig = new Versioned({
  version: 1,
  schema: z.object({ address: z.string() }),
});

function strategies(): RegisteredNotificationStrategy[] {
  return Array.from({ length: CHANNELS }, (_, index) => {
    const id = `channel${index}`;
    return {
      id,
      qualifiedId: `test-plugin.${id}`,
      ownerPluginId: "test-plugin",
      accessRuleId: `test-plugin.strategy.${id}.manage`,
      label: `Channel ${index}`,
      description: "A channel",
      contactResolution:
        index % 2 === 0
          ? { type: "auth-email" }
          : { type: "user-config", field: "address" },
      messageFormat: markdownMessageFormat,
      capabilities: NO_CAPABILITIES,
      config: adminConfig,
      ...(index % 2 === 0 ? {} : { userConfig }),
      send: async () => ({ ok: true }),
    } satisfies RegisteredNotificationStrategy;
  });
}

/** Counts the calls that each read the database once. */
function countingConfig() {
  const inner = createMemoryConfig();
  const counts = { reads: 0 };
  const count =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (...args: A): R => {
      counts.reads += 1;
      return fn(...args);
    };
  const wrapped: ConfigService = {
    ...inner,
    get: count(inner.get.bind(inner)),
    getRedacted: count(inner.getRedacted.bind(inner)),
    list: count(inner.list.bind(inner)),
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    ...(inner.getMany ? { getMany: count(inner.getMany.bind(inner)) } : {}),
  };
  return { config: wrapped, inner, counts };
}

async function build() {
  const { config, inner, counts } = countingConfig();
  const registered = strategies();
  const registry = {
    getStrategies: () => registered,
    getStrategy: ({ qualifiedId }: { qualifiedId: string }) =>
      registered.find((s) => s.qualifiedId === qualifiedId),
  };
  // Seed: every channel enabled and configured, half of the people linked.
  const seed = createStrategyService({
    db: {} as never,
    configService: inner,
    strategyRegistry: registry as never,
  });
  for (const strategy of registered) {
    await seed.setStrategyMeta(strategy.qualifiedId, { enabled: true });
    await seed.setStrategyConfig({ strategy, config: { host: "mail" } });
    await seed.setUserPreference("ada", strategy.qualifiedId, {
      enabled: true,
      userConfig: { address: "ada@example.com" },
    });
  }
  const router = createNotificationRouter({
    database: {} as never,
    configService: config,
    signalService: {} as never,
    strategyRegistry: registry as never,
    rpcApi: { forPlugin: () => ({}) } as never,
    logger,
    cache: {} as never,
    scheduleStore: {
      loadForUsers: async () => new Map(),
    } as never,
    digestStore: createMemoryDigestStore(),
    interactionStore: createMemoryInteractionStore(),
    verification: createFakeVerificationService(),
  });
  return { router, counts, config };
}

const context = (userId: string, rules: string[] = ["*"]) =>
  createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
    user: {
      type: "user" as const,
      id: userId,
      email: `${userId}@example.com`,
      accessRules: rules,
    },
  });

describe("page loads read the settings in batches", () => {
  it("getUserDeliveryChannels (Home, settings page) reads at most 2 rows sets", async () => {
    const { router, counts } = await build();
    counts.reads = 0;
    const channels = await call(router.getUserDeliveryChannels, undefined, {
      context: context("ada"),
    });
    expect(channels).toHaveLength(CHANNELS);
    console.log(`getUserDeliveryChannels: ${counts.reads} reads`);
    expect(counts.reads).toBeLessThanOrEqual(2);
  });

  it("getDeliveryStrategies (Home first steps, admin page) reads once", async () => {
    const { router, counts } = await build();
    counts.reads = 0;
    const result = await call(router.getDeliveryStrategies, {}, {
      context: context("ada"),
    });
    expect(result).toHaveLength(CHANNELS);
    console.log(`getDeliveryStrategies: ${counts.reads} reads`);
    expect(counts.reads).toBeLessThanOrEqual(1);
  });
});

describe("a channel whose settings cannot be read", () => {
  it("is shown as failing with the reason, the others are not touched", async () => {
    const { router, config } = await build();
    const { getMany } = config;
    config.getMany = async ({ entries, onUnreadable }) => {
      const broken = entries.find(
        ({ id }) => id.includes("channel3") && !id.endsWith(".meta"),
      );
      if (broken) onUnreadable?.({ id: broken.id, error: new Error("cannot decrypt") });
      return getMany({ entries: entries.filter((entry) => entry !== broken) });
    };
    const listed = await call(router.getDeliveryStrategies, {}, { context: context("ada") });
    const failing = listed.filter((strategy) => strategy.delivery.state === "failing");
    expect(failing.map((s) => s.qualifiedId)).toEqual(["test-plugin.channel3"]);
    expect(failing[0]).toMatchObject({
      enabled: true,
      configured: true,
      delivery: { reason: UNREADABLE_CHANNEL_SETTINGS },
    });
  });
});

describe("setUserDeliveryPreference", () => {
  it("refuses settings the channel could not send with, and stores nothing", async () => {
    const { router } = await build();
    const save = (userConfig: Record<string, unknown>) =>
      call(
        router.setUserDeliveryPreference,
        { strategyId: "test-plugin.channel1", enabled: true, userConfig },
        { context: context("ada") },
      );
    await expect(save({ address: 5 })).rejects.toThrow(/address/);
    await expect(save({})).rejects.toThrow(/address/);
    const mine = async () => {
      const channels = await call(router.getUserDeliveryChannels, undefined, {
        context: context("ada"),
      });
      return channels.find((c) => c.strategyId === "test-plugin.channel1")?.userConfig;
    };
    expect(await mine()).toEqual({ address: "ada@example.com" });
    await save({ address: "new@example.com" });
    expect(await mine()).toEqual({ address: "new@example.com" });
  });

  it("switching a channel off needs no settings", async () => {
    const { router } = await build();
    await call(
      router.setUserDeliveryPreference,
      { strategyId: "test-plugin.channel1", enabled: false },
      { context: context("ada") },
    );
  });
});
