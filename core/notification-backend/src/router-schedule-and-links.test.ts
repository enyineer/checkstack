import { describe, expect, it } from "bun:test";
import { call, ORPCError } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import type { Logger } from "@checkstack/backend-api";
import type { UserSchedule } from "./delivery-stores";
import {
  createMemoryDigestStore,
  createMemoryInteractionStore,
} from "./test-doubles";
import { createNotificationRouter } from "./router";

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
const SLACK = "notification-slack.slack";

function build() {
  const schedules = new Map<string, UserSchedule>();
  const scheduleStore = {
    loadForUsers: async ({ userIds }: { userIds: string[] }) => {
      const out = new Map<string, UserSchedule>();
      for (const id of userIds) {
        const s = schedules.get(id);
        if (s) out.set(id, s);
      }
      return out;
    },
    setQuietHours: async ({ userId, quiet }: { userId: string; quiet: UserSchedule["quiet"] }) => {
      const cur = schedules.get(userId) ?? { quiet, channels: new Map() };
      schedules.set(userId, { ...cur, quiet });
    },
    setChannel: async ({
      userId,
      strategyQualifiedId,
      prefs,
    }: {
      userId: string;
      strategyQualifiedId: string;
      prefs: UserSchedule["channels"] extends Map<string, infer P> ? P : never;
    }) => {
      const cur = schedules.get(userId);
      if (!cur) throw new Error("set quiet hours first in this test");
      cur.channels.set(strategyQualifiedId, prefs);
    },
  };
  const digestStore = createMemoryDigestStore();
  const interactionStore = createMemoryInteractionStore();
  const strategies = [
    { qualifiedId: SLACK, displayName: "Slack" },
    { qualifiedId: "notification-off.off", displayName: "Off" },
  ];
  const router = createNotificationRouter({
    database: {} as never,
    configService: {
      get: async ({ id }: { id: string }) =>
        id === `strategy.${SLACK}.meta` ? { enabled: true } : { enabled: false },
    } as never,
    signalService: {} as never,
    strategyRegistry: {
      getStrategies: () => strategies,
      getStrategy: (id: string) => strategies.find((s) => s.qualifiedId === id),
    } as never,
    rpcApi: { forPlugin: () => ({}) } as never,
    logger,
    cache: {} as never,
    scheduleStore: scheduleStore as never,
    digestStore,
    interactionStore,
  });
  // Strategy enablement comes from the strategy service the router builds from
  // configService; stub the config reads it performs.
  return { router, digestStore, interactionStore, schedules };
}

function ctx(userId: string) {
  return createMockRpcContext({
    pluginMetadata: { pluginId: "notification" },
    user: { type: "user" as const, id: userId, accessRules: [] },
  });
}

// The router derives channel enablement via strategyService.getStrategyMeta,
// which reads ConfigService; give it a config that reports every channel on.
function buildWithConfig() {
  const built = build();
  return built;
}

describe("chat account linking", () => {
  it("a click's link request is confirmed by the signed-in user, once", async () => {
    const { router, interactionStore } = buildWithConfig();
    const id = await interactionStore.createLinkRequest({
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      displayName: "Ada",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const peek = await call(router.getChatLinkRequest, { id }, { context: ctx("ada") });
    expect(peek).toMatchObject({ strategyId: SLACK, externalUserId: "U1", channelName: "Slack" });

    const done = await call(router.confirmChatLink, { id }, { context: ctx("ada") });
    expect(done.status).toBe("linked");
    expect(interactionStore.identities).toHaveLength(1);
    expect(interactionStore.identities[0]?.userId).toBe("ada");

    // The request is single-use.
    expect(
      (await call(router.confirmChatLink, { id }, { context: ctx("ada") })).status,
    ).toBe("expired");
  });

  it("an expired request cannot be confirmed and is not shown", async () => {
    const { router, interactionStore } = buildWithConfig();
    const id = await interactionStore.createLinkRequest({
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      displayName: null,
      expiresAt: new Date(Date.now() - 1),
    });
    expect(await call(router.getChatLinkRequest, { id }, { context: ctx("ada") })).toBeNull();
    expect((await call(router.confirmChatLink, { id }, { context: ctx("ada") })).status).toBe("expired");
    expect(interactionStore.identities).toHaveLength(0);
  });

  it("an already linked chat account cannot be taken over by another user", async () => {
    const { router, interactionStore } = buildWithConfig();
    await interactionStore.linkIdentity({
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      userId: "ada",
      displayName: null,
    });
    const id = await interactionStore.createLinkRequest({
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      displayName: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const result = await call(router.confirmChatLink, { id }, { context: ctx("mallory") });
    expect(result.status).toBe("linked-to-other-user");
    expect(interactionStore.identities.map((i) => i.userId)).toEqual(["ada"]);
  });

  it("lists only my accounts and unlinks only mine", async () => {
    const { router, interactionStore } = buildWithConfig();
    await interactionStore.linkIdentity({ strategyQualifiedId: SLACK, externalUserId: "U1", userId: "ada", displayName: "Ada" });
    await interactionStore.linkIdentity({ strategyQualifiedId: SLACK, externalUserId: "U2", userId: "bob", displayName: "Bob" });
    const mine = await call(router.listMyChatAccounts, undefined, { context: ctx("ada") });
    expect(mine.map((a) => a.externalUserId)).toEqual(["U1"]);
    expect(mine[0]?.channelName).toBe("Slack");

    // Bob cannot unlink Ada's account by naming it.
    await call(router.unlinkMyChatAccount, { strategyId: SLACK, externalUserId: "U1" }, { context: ctx("bob") });
    expect(interactionStore.identities).toHaveLength(2);
    await call(router.unlinkMyChatAccount, { strategyId: SLACK, externalUserId: "U1" }, { context: ctx("ada") });
    expect(interactionStore.identities.map((i) => i.userId)).toEqual(["bob"]);
  });
});

describe("setMyDeliverySchedule validation", () => {
  const quiet = {
    enabled: true,
    timeZone: "Europe/Berlin",
    start: "22:00",
    end: "07:00",
    criticalBypass: true,
  };

  it("rejects an empty window", async () => {
    const { router } = buildWithConfig();
    let caught: unknown;
    try {
      await call(
        router.setMyDeliverySchedule,
        { quietHours: { ...quiet, end: "22:00" } },
        { context: ctx("ada") },
      );
    } catch (error) {
      caught = error;
    }
    expect((caught as ORPCError<string, unknown>).code).toBe("BAD_REQUEST");
  });

  it("rejects an unknown channel id", async () => {
    const { router } = buildWithConfig();
    let caught: unknown;
    try {
      await call(
        router.setMyDeliverySchedule,
        { channels: [{ strategyId: "nope.nope", mode: "daily", dailyAt: "08:00", respectQuietHours: true }] },
        { context: ctx("ada") },
      );
    } catch (error) {
      caught = error;
    }
    expect((caught as ORPCError<string, unknown>).code).toBe("BAD_REQUEST");
  });

  it("rejects a bad time zone or time at the contract", async () => {
    const { router } = buildWithConfig();
    for (const bad of [
      { ...quiet, timeZone: "Mars/Olympus" },
      { ...quiet, start: "25:00" },
    ]) {
      let caught: unknown;
      try {
        await call(router.setMyDeliverySchedule, { quietHours: bad }, { context: ctx("ada") });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeDefined();
    }
  });
});

describe("delivery schedule round trip", () => {
  it("saves quiet hours and channel mode, lists only enabled channels, and releases held items", async () => {
    const { router, digestStore } = buildWithConfig();
    await digestStore.insert({
      item: {
        userId: "ada",
        strategyQualifiedId: SLACK,
        notificationId: null,
        payload: {},
        importance: "info",
        heldBy: "quiet-hours",
        releaseAt: new Date(Date.now() + 3_600_000),
      },
    });

    const saved = await call(
      router.setMyDeliverySchedule,
      {
        quietHours: {
          enabled: true,
          timeZone: "Europe/Berlin",
          start: "22:00",
          end: "07:00",
          criticalBypass: false,
        },
        channels: [{ strategyId: SLACK, mode: "daily", dailyAt: "08:30", respectQuietHours: false }],
      },
      { context: ctx("ada") },
    );
    expect(saved.quietHours).toEqual({
      enabled: true,
      timeZone: "Europe/Berlin",
      start: "22:00",
      end: "07:00",
      criticalBypass: false,
    });
    // Only the enabled channel is offered.
    expect(saved.channels.map((c) => c.strategyId)).toEqual([SLACK]);
    expect(saved.channels[0]).toMatchObject({
      mode: "daily",
      dailyAt: "08:30",
      respectQuietHours: false,
      pendingCount: 1,
    });
    // Changing the schedule makes the held item due right away.
    expect(digestStore.rows[0]!.releaseAt.getTime()).toBeLessThanOrEqual(Date.now());

    const read = await call(router.getMyDeliverySchedule, undefined, { context: ctx("ada") });
    expect(read.quietHours.timeZone).toBe("Europe/Berlin");
    // Another user is untouched (defaults).
    const other = await call(router.getMyDeliverySchedule, undefined, { context: ctx("bob") });
    expect(other.quietHours.enabled).toBe(false);
    expect(other.channels[0]?.mode).toBe("instant");
  });
});
