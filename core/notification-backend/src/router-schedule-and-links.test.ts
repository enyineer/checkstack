import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call, ORPCError } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/common";
import type { UserSchedule } from "./delivery-stores";
import {
  createFakeVerificationService,
  createMemoryDigestStore,
  createMemoryInteractionStore,
} from "./test-doubles";
import { CHAT_LINK_PURPOSE, chatLinkSubject, clickerPrincipalId } from "./chat-link";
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
    savedTimeZone: async () => undefined,
    setQuietHours: async ({ userId, quiet }: { userId: string; quiet: UserSchedule["quiet"] }) => {
      const cur = schedules.get(userId) ?? { quiet, channels: new Map(), filters: new Map() };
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
    setFilter: async () => {},
    peakImportance: async () => undefined,
  };
  const digestStore = createMemoryDigestStore();
  const interactionStore = createMemoryInteractionStore();
  const verification = createFakeVerificationService();
  const strategies = [
    { qualifiedId: SLACK, label: "Slack" },
    { qualifiedId: "notification-off.off", label: "Off" },
  ];
  const router = createNotificationRouter({
    database: {} as never,
    configService: {
      get: async ({ id }: { id: string }) =>
        id === `strategy.${SLACK}.meta` ? { enabled: true } : { enabled: false },
      getMany: async ({ entries }: { entries: ReadonlyArray<{ id: string }> }) =>
        new Map(
          entries.map(({ id }) => [
            id,
            id === `strategy.${SLACK}.meta` ? { enabled: true } : { enabled: false },
          ]),
        ),
    } as never,
    signalService: {} as never,
    strategyRegistry: {
      getStrategies: () => strategies,
      getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => strategies.find((s) => s.qualifiedId === id),
    } as never,
    rpcApi: { forPlugin: () => ({}) } as never,
    logger,
    cache: {} as never,
    scheduleStore: scheduleStore as never,
    digestStore,
    interactionStore,
    verification,
  });
  // Strategy enablement comes from the strategy service the router builds from
  // configService; stub the config reads it performs.
  return { router, digestStore, interactionStore, schedules, verification };
}

function ctx(userId: string) {
  return createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
    user: { type: "user" as const, id: userId, accessRules: [] },
  });
}

// The router derives channel enablement via strategyService.getStrategyMeta,
// which reads ConfigService; give it a config that reports every channel on.
function buildWithConfig() {
  const built = build();
  return built;
}

/** The code an unlinked click issues for `recipient` (see interactions-handler). */
async function issueLink({
  verification,
  recipient = "ada",
  externalUserId = "U1",
  displayName = "Ada",
  ttlMs,
}: {
  verification: ReturnType<typeof createFakeVerificationService>;
  recipient?: string;
  externalUserId?: string;
  displayName?: string;
  ttlMs?: number;
}) {
  const issued = await verification.issue({
    userId: recipient,
    purpose: CHAT_LINK_PURPOSE,
    subject: chatLinkSubject({ strategyId: SLACK, externalUserId }),
    requester: { name: displayName },
    action: "link",
    context: { strategyId: SLACK, externalUserId, displayName },
    ...(ttlMs === undefined ? {} : { ttlMs }),
  });
  if (!issued.ok) throw new Error("issue failed");
  return issued;
}

describe("chat account linking from a team channel button (clicker-bound)", () => {
  async function issueClickerLink({
    verification,
    externalUserId = "U7",
  }: {
    verification: ReturnType<typeof createFakeVerificationService>;
    externalUserId?: string;
  }) {
    const issued = await verification.issue({
      userId: clickerPrincipalId({ strategyId: SLACK, externalUserId }),
      purpose: CHAT_LINK_PURPOSE,
      subject: chatLinkSubject({ strategyId: SLACK, externalUserId }),
      requester: { name: "Ada" },
      action: "link",
      context: { strategyId: SLACK, externalUserId, displayName: "Ada" },
    });
    if (!issued.ok) throw new Error("issue failed");
    return issued;
  }

  it("L4: a team link carries no usable code; the signed-in person can only CLAIM the account", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueClickerLink({ verification });
    const clicker = `${SLACK}:U7`;
    expect(
      await call(router.getChatLinkRequest, { id, clicker }, { context: ctx("ada") }),
    ).toMatchObject({ status: "pending", externalUserId: "U7" });
    // A code typed into whichever session opened the link never links.
    expect(
      (await call(router.confirmChatLink, { id, code, clicker }, { context: ctx("ada") })).status,
    ).toBe("expired");
    expect(interactionStore.identities).toHaveLength(0);
    // Claiming records who says this chat account is theirs; nothing is linked yet.
    expect(
      await call(router.claimChatLink, { id, clicker }, { context: ctx("ada") }),
    ).toEqual({ status: "claimed", channelName: "Slack" });
    expect(interactionStore.claims.get(clicker)?.userId).toBe("ada");
    expect(interactionStore.identities).toHaveLength(0);
  });

  it("L4: a claim needs the live link of the same chat account", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id } = await issueClickerLink({ verification });
    expect(
      await call(
        router.claimChatLink,
        { id, clicker: `${SLACK}:U-OTHER` },
        { context: ctx("ada") },
      ),
    ).toEqual({ status: "expired" });
    expect(
      await call(
        router.claimChatLink,
        { id: "00000000-0000-4000-8000-000000000000", clicker: `${SLACK}:U7` },
        { context: ctx("ada") },
      ),
    ).toEqual({ status: "expired" });
    expect(interactionStore.claims.size).toBe(0);
  });

  it("without the clicker, or with another clicker, the challenge is not found", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueClickerLink({ verification });
    expect(
      (await call(router.confirmChatLink, { id, code }, { context: ctx("ada") })).status,
    ).toBe("other-user");
    expect(
      (
        await call(
          router.confirmChatLink,
          { id, code, clicker: `${SLACK}:U-OTHER` },
          { context: ctx("ada") },
        )
      ).status,
    ).toBe("expired");
    expect(interactionStore.identities).toHaveLength(0);
  });
});

describe("chat account linking", () => {
  it("the button's recipient confirms with the code from the chat reply, once", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueLink({ verification });
    const peek = await call(router.getChatLinkRequest, { id }, { context: ctx("ada") });
    expect(peek).toMatchObject({
      status: "pending",
      strategyId: SLACK,
      externalUserId: "U1",
      displayName: "Ada",
      channelName: "Slack",
      attemptsLeft: 5,
    });

    const done = await call(router.confirmChatLink, { id, code: ` ${code.slice(0, 3)} ${code.slice(3)}` }, { context: ctx("ada") });
    expect(done.status).toBe("linked");
    expect(interactionStore.identities).toHaveLength(1);
    expect(interactionStore.identities[0]).toMatchObject({
      userId: "ada",
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      displayName: "Ada",
    });

    // Single use: a replay is refused.
    expect(
      (await call(router.confirmChatLink, { id, code }, { context: ctx("ada") })).status,
    ).toBe("expired");
  });

  it("a wrong code counts down and then locks, even for the right code", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueLink({ verification });
    for (let left = 4; left >= 1; left--) {
      expect(
        await call(router.confirmChatLink, { id, code: "000000" }, { context: ctx("ada") }),
      ).toEqual({ status: "wrong-code", attemptsLeft: left });
    }
    expect(
      await call(router.confirmChatLink, { id, code: "000000" }, { context: ctx("ada") }),
    ).toEqual({ status: "locked" });
    expect(
      await call(router.confirmChatLink, { id, code }, { context: ctx("ada") }),
    ).toEqual({ status: "locked" });
    expect(interactionStore.identities).toHaveLength(0);
  });

  it("nobody but the button's recipient can see or confirm the link, even with the code", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueLink({ verification });
    expect(
      await call(router.getChatLinkRequest, { id }, { context: ctx("mallory") }),
    ).toEqual({ status: "other-user" });
    expect(
      await call(router.confirmChatLink, { id, code }, { context: ctx("mallory") }),
    ).toEqual({ status: "other-user" });
    expect(interactionStore.identities).toHaveLength(0);
    // The recipient can still use it.
    expect(
      (await call(router.confirmChatLink, { id, code }, { context: ctx("ada") })).status,
    ).toBe("linked");
  });

  it("an expired link cannot be confirmed and is not shown", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const { challengeId: id, code } = await issueLink({ verification, ttlMs: -1 });
    expect(await call(router.getChatLinkRequest, { id }, { context: ctx("ada") })).toEqual({
      status: "expired",
    });
    expect(
      (await call(router.confirmChatLink, { id, code }, { context: ctx("ada") })).status,
    ).toBe("expired");
    expect(interactionStore.identities).toHaveLength(0);
  });

  it("a code of another purpose cannot link a chat account", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    const other = await verification.issue({
      userId: "ada",
      purpose: "notification.identity",
      subject: "backstage:user:default/ada",
      requester: { name: "Ada" },
      action: "x",
      context: { strategyId: SLACK, externalUserId: "U1" },
    });
    if (!other.ok) throw new Error("issue failed");
    expect(
      await call(router.confirmChatLink, { id: other.challengeId, code: other.code }, { context: ctx("ada") }),
    ).toEqual({ status: "expired" });
    expect(interactionStore.identities).toHaveLength(0);
  });

  it("an already linked chat account cannot be taken over by another user", async () => {
    const { router, interactionStore, verification } = buildWithConfig();
    await interactionStore.linkIdentity({
      strategyQualifiedId: SLACK,
      externalUserId: "U1",
      userId: "ada",
      displayName: null,
    });
    const { challengeId: id, code } = await issueLink({
      verification,
      recipient: "mallory",
    });
    const result = await call(router.confirmChatLink, { id, code }, { context: ctx("mallory") });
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
