import { Versioned } from "@checkstack/common";
import { type NotificationContactResolution, type NotificationDeliveryResult, type NotificationDigestSendContext, type NotificationPayload, type NotificationSendContext, type NotificationStrategy, type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type {
  ChannelFilter,
  NotificationDetails,
  NotificationStage,
} from "@checkstack/notification-common";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import type { ScheduleStore, UserSchedule } from "./delivery-stores";
import {
  DEFAULT_CHANNEL_PREFS,
  DEFAULT_QUIET_HOURS,
} from "./delivery-schedule";
import {
  createExternalDelivery,
  UNREADABLE_USER_CONFIG,
  type IdentityContactResolver,
  type PreparedStrategyConfig,
} from "./external-delivery";
import {
  createMemoryDigestStore,
  createMemoryInteractionStore,
  createMemoryThreadStore,
} from "./test-doubles";
import type { StrategyService } from "./strategy-service";
import { DeliveryRetryPayloadSchema, type EnqueueDeliveryRetry } from "./delivery-retry";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const QID = "notification-fake.fake";
const THREAD = "incident.1";
const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
// 2026-03-02 03:00 UTC = 04:00 Europe/Berlin (inside a 22:00-07:00 window).
const NIGHT = new Date("2026-03-02T03:00:00Z");
const NOON = new Date("2026-03-02T11:00:00Z");

interface Harness {
  sends: NotificationSendContext<unknown, unknown, unknown>[];
  digestSends: NotificationDigestSendContext<unknown, unknown, unknown>[];
  digests: ReturnType<typeof createMemoryDigestStore>;
  threads: ReturnType<typeof createMemoryThreadStore>;
  interactions: ReturnType<typeof createMemoryInteractionStore>;
  delivery: ReturnType<typeof createExternalDelivery>;
  prepared: Map<string, PreparedStrategyConfig>;
  setNow: (d: Date) => void;
  retries: Parameters<EnqueueDeliveryRetry>[0][];
}

function harness({
  sendResult = (n) => ({
    ok: true,
    threadRoot: { externalId: `ts-${n}` },
  }),
  withSendDigest = false,
  interactive = true,
  contactResolution = { type: "auth-email" },
  userPreference,
  identityContacts,
  channelEnabled = () => true,
  stillNeeded,
  defaultFilter,
  peakImportance = async () => undefined,
  loadFails = () => false,
}: {
  defaultFilter?: ChannelFilter;
  peakImportance?: ScheduleStore["peakImportance"];
  loadFails?: () => boolean;
  channelEnabled?: () => boolean;
  stillNeeded?: () => boolean;
  sendResult?: (callIndex: number) => NotificationDeliveryResult;
  withSendDigest?: boolean;
  interactive?: boolean;
  contactResolution?: NotificationContactResolution;
  userPreference?: { enabled: boolean; userConfig?: Record<string, unknown> };
  identityContacts?: IdentityContactResolver;
} = {}): Harness {
  let now = NOON;
  const retries: Harness["retries"] = [];
  const sends: Harness["sends"] = [];
  const digestSends: Harness["digestSends"] = [];
  const strategy = {
    qualifiedId: QID,
    label: "Fake",
    contactResolution,
    ...(defaultFilter ? { defaultFilter } : {}),
    send: async (ctx: NotificationSendContext<unknown, unknown, unknown>) => {
      sends.push(ctx);
      return sendResult(sends.length);
    },
    ...(withSendDigest
      ? {
          sendDigest: async (
            ctx: NotificationDigestSendContext<unknown, unknown, unknown>,
          ) => {
            digestSends.push(ctx);
            return { ok: true };
          },
        }
      : {}),
    ...(interactive
      ? { interactions: { isEnabled: () => true, handle: async () => ({}) } }
      : {}),
  } as unknown as NotificationStrategy<unknown, unknown, unknown>;
  const registry = {
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === QID ? strategy : undefined),
    getStrategies: () => [strategy],
  } as unknown as NotificationStrategyRegistry;
  const strategyService = {
    getUserPreference: async () => userPreference,
    getStrategyMeta: async () => ({ enabled: channelEnabled() }),
    getStrategyConfig: async () => ({ any: "config" }),
    getLayoutConfig: async () => ({}),
  } as unknown as StrategyService;
  const rpcApi = stubRpcClient({
    forPlugin: () => ({
      getUserById: async ({ userId }: { userId: string }) => ({
        id: userId,
        email: `${userId}@example.com`,
        name: userId,
      }),
    }),
  });
  const digests = createMemoryDigestStore();
  const threads = createMemoryThreadStore();
  const interactions = createMemoryInteractionStore();
  const schedules = new Map<string, UserSchedule>();
  const acknowledgeActions = createAcknowledgeActionRegistry();
  acknowledgeActions.extensionPoint({
    plugin: { pluginId: "triage" } as never,
  }).register({
      id: "triage.acknowledge",
      label: "Acknowledge",
      params: new Versioned({ version: 1, schema: z.object({ systemIds: z.array(z.string()).min(1) }) }),
      execute: async () => ({ status: "done", message: "ok" }),
      ...(stillNeeded ? { isStillNeeded: async () => stillNeeded() } : {}),
    });
  const database = {
    insert: () => ({ values: async () => {} }),
  } as never;
  const delivery = createExternalDelivery({
    database,
    logger,
    strategyRegistry: registry,
    strategyService,
    rpcApi,
    schedule: {
      loadForUsers: async () => {
        if (loadFails()) throw new Error("database is down");
        return schedules;
      },
      savedTimeZone: async () => undefined,
      setQuietHours: async () => {},
      setChannel: async () => {},
      setFilter: async () => {},
      peakImportance,
    },
    digests,
    threads,
    interactions,
    acknowledgeActions,
    getDispatchHookSink: () => undefined,
    getBaseUrl: () => "https://cs.example.com",
    ...(identityContacts ? { identityContacts } : {}),
    enqueueRetry: async (job) => {
      retries.push(job);
    },
    now: () => now,
  });
  const prepared = new Map<string, PreparedStrategyConfig>([
    [QID, { strategyConfig: { any: "config" }, layoutConfig: {} }],
  ]);
  (delivery as unknown as { schedules: typeof schedules }).schedules = schedules;
  return {
    sends,
    digestSends,
    digests,
    threads,
    interactions,
    delivery,
    prepared,
    retries,
    setNow: (d) => {
      now = d;
    },
    ...{ schedules },
  } as Harness & { schedules: Map<string, UserSchedule> };
}

function quietBerlin(): UserSchedule {
  return {
    quiet: {
      ...DEFAULT_QUIET_HOURS,
      timeZone: "Europe/Berlin",
      quietHoursEnabled: true,
      quietStart: "22:00",
      quietEnd: "07:00",
      criticalBypass: true,
    },
    channels: new Map(),
    filters: new Map(),
  };
}

async function sendOne({
  h,
  importance = "info",
  details,
  thread,
  acknowledge,
  userId = "u1",
  urgency,
  callFlowId,
  stage,
}: {
  h: Harness;
  stage?: NotificationStage;
  urgency?: "normal" | "page";
  callFlowId?: string;
  importance?: NotificationPayload["importance"];
  details?: NotificationDetails;
  thread?: { key: string; event: "start" | "update" | "resolve" };
  acknowledge?: { actionId: string; params: Record<string, unknown> };
  userId?: string;
}) {
  const fanOut = await h.delivery.prepareFanOut({
    recipients: [userId],
    notificationIds: new Map([[userId, `n-${Math.random()}`]]),
    preparedConfigs: h.prepared,
    thread,
    acknowledge,
  });
  await h.delivery.sendToUserChannels({
    userId,
    notificationId: `n-${crypto.randomUUID()}`,
    notification: {
      title: "Incident",
      body: "b",
      details,
      importance,
      ...(urgency ? { urgency } : {}),
      ...(callFlowId ? { callFlowId } : {}),
      ...(stage ? { stage } : {}),
    },
    preparedConfigs: h.prepared,
    qualifiedAction: undefined,
    qualifiedSubjects: undefined,
    fanOut,
  });
}

describe("a channel that declines an alert type", () => {
  it("is never asked to carry it, while other alerts still use it", async () => {
    const sent: string[] = [];
    const attempts: unknown[] = [];
    const strategies = ["voice.phone", "mail.email"].map((qualifiedId) => ({
      qualifiedId,
      label: qualifiedId,
      contactResolution: { type: "auth-email" },
      ...(qualifiedId === "voice.phone"
        ? {
            acceptsAlertType: ({ alertType }: { alertType: string }) =>
              alertType !== "voice.provider-down",
          }
        : {}),
      send: async () => {
        sent.push(qualifiedId);
        return { ok: true };
      },
    }));
    const unused = {} as never;
    const delivery = createExternalDelivery({
      database: {
        insert: () => ({ values: async (row: unknown) => void attempts.push(row) }),
      } as never,
      logger,
      strategyRegistry: {
        getStrategies: () => strategies,
        getStrategy: () => undefined,
      } as unknown as NotificationStrategyRegistry,
      strategyService: {
        getUserPreference: async () => undefined,
      } as unknown as StrategyService,
      rpcApi: stubRpcClient({
        forPlugin: () => ({
          getUserById: async () => ({ id: "u1", email: "u1@example.com", name: "u1" }),
        }),
      }),
      schedule: unused,
      digests: unused,
      threads: unused,
      interactions: unused,
      acknowledgeActions: unused,
      getDispatchHookSink: () => undefined,
      getBaseUrl: () => undefined,
    });
    const send = (alertType: string) =>
      delivery.sendToUserChannels({
        userId: "u1",
        notificationId: "n1",
        notification: { title: "t", importance: "critical", alertType },
        preparedConfigs: new Map(
          strategies.map((s) => [s.qualifiedId, { strategyConfig: {}, layoutConfig: {} }]),
        ),
        qualifiedAction: undefined,
        qualifiedSubjects: undefined,
        fanOut: {
          schedules: new Map(),
          roots: new Map(),
          ackHandles: new Map(),
          identityContacts: new Map(),
        },
      });

    await send("voice.provider-down");
    expect(sent).toEqual(["mail.email"]);
    expect(JSON.stringify(attempts)).not.toContain("voice.phone");

    sent.length = 0;
    await send("healthcheck.failing");
    expect(sent.toSorted()).toEqual(["mail.email", "voice.phone"]);
  });
});

describe("channels side by side", () => {
  /** Two channels whose preference read and send the test controls. */
  function twoChannels({
    preferenceOf,
    sendOf,
    userConfig,
    enqueueRetry,
  }: {
    enqueueRetry?: EnqueueDeliveryRetry;
    preferenceOf?: (id: string) => Promise<unknown>;
    sendOf?: (id: string) => Promise<NotificationDeliveryResult>;
    userConfig?: Versioned<unknown>;
  }) {
    const attempts: Array<Record<string, unknown>> = [];
    const strategies = ["a.slow", "b.fast"].map((qualifiedId) => ({
      qualifiedId,
      label: qualifiedId,
      contactResolution: { type: "auth-email" },
      userConfig: qualifiedId === "a.slow" ? userConfig : undefined,
      send: async () => (await sendOf?.(qualifiedId)) ?? { ok: true },
    }));
    const unused = {} as never;
    const delivery = createExternalDelivery({
      database: {
        insert: () => ({
          values: async (row: Record<string, unknown>) => {
            attempts.push(row);
          },
        }),
      } as never,
      logger,
      strategyRegistry: {
        getStrategies: () => strategies,
        getStrategy: () => undefined,
      } as unknown as NotificationStrategyRegistry,
      strategyService: {
        getUserPreference: async (_userId: string, id: string) => preferenceOf?.(id),
      } as unknown as StrategyService,
      rpcApi: stubRpcClient({
        forPlugin: () => ({
          getUserById: async () => ({ id: "u1", email: "u1@example.com", name: "u1" }),
        }),
      }),
      schedule: unused,
      digests: unused,
      threads: unused,
      interactions: unused,
      acknowledgeActions: unused,
      getDispatchHookSink: () => undefined,
      getBaseUrl: () => undefined,
      ...(enqueueRetry ? { enqueueRetry } : {}),
    });
    const run = (skip?: ReadonlySet<string>) =>
      delivery.sendToUserChannels({
        userId: "u1",
        notificationId: "n1",
        notification: { title: "t", importance: "critical" },
        preparedConfigs: new Map(
          strategies.map((s) => [s.qualifiedId, { strategyConfig: {}, layoutConfig: {} }]),
        ),
        qualifiedAction: undefined,
        qualifiedSubjects: undefined,
        fanOut: {
          schedules: new Map(),
          roots: new Map(),
          ackHandles: new Map(),
          identityContacts: new Map(),
        },
        ...(skip ? { skip } : {}),
      });
    return { run, attempts };
  }

  it("a slow channel does not hold up the next one", async () => {
    const slow = Promise.withResolvers<NotificationDeliveryResult>();
    const order: string[] = [];
    const { run } = twoChannels({
      sendOf: async (id) => {
        order.push(id);
        return id === "a.slow" ? slow.promise : { ok: true };
      },
    });
    const done = run();
    await Bun.sleep(1);
    expect(order).toEqual(["a.slow", "b.fast"]);
    slow.resolve({ ok: true });
    expect(await done).toEqual({ failed: [], sent: ["b.fast", "a.slow"] });
  });

  it("names the channel that could not be tried and leaves out the skipped one", async () => {
    const { run, attempts } = twoChannels({
      preferenceOf: async (id) => {
        if (id === "a.slow") throw new Error("db blip");
        return undefined;
      },
    });
    expect(await run()).toEqual({
      failed: [{ strategyQualifiedId: "a.slow", error: "db blip" }],
      sent: ["b.fast"],
    });
    expect(attempts.map((a) => a.strategyQualifiedId)).toEqual(["b.fast"]);
    await run(new Set(["b.fast"]));
    expect(attempts).toHaveLength(1);
  });

  it("a failure is on record only once its retry is queued", async () => {
    let queueDown = true;
    let known: number | undefined;
    const { run, attempts } = twoChannels({
      sendOf: async (id) =>
        id === "a.slow"
          ? { ok: false, failure: "retryable", error: "503" }
          : { ok: true },
      enqueueRetry: async () => {
        if (queueDown) throw new Error("queue down");
        known = attempts.filter((a) => a.strategyQualifiedId === "a.slow").length;
      },
    });
    // Nothing recorded: a resumed send tries the channel again.
    expect((await run()).failed).toEqual([
      { strategyQualifiedId: "a.slow", error: "queue down" },
    ]);
    expect(attempts.map((a) => a.strategyQualifiedId)).toEqual(["b.fast"]);
    queueDown = false;
    expect((await run()).failed).toEqual([]);
    expect(known).toBe(0);
    expect(attempts.at(-1)).toMatchObject({
      strategyQualifiedId: "a.slow",
      status: "failure",
    });
  });

  it("reports settings that are not valid as a failed delivery", async () => {
    const { run, attempts } = twoChannels({
      userConfig: new Versioned<unknown>({
        version: 1,
        schema: z.object({ token: z.string() }),
      }),
      preferenceOf: async () => ({ enabled: true, userConfig: { token: 5 } }),
    });
    expect(await run()).toEqual({ failed: [], sent: ["b.fast"] });
    expect(attempts.find((a) => a.strategyQualifiedId === "a.slow")).toMatchObject({
      status: "failure",
      errorMessage: UNREADABLE_USER_CONFIG,
    });
  });
});

describe("contact resolution", () => {
  it("reaches a user without saved settings when the channel falls back to their email (Backstage)", async () => {
    const h = harness({
      contactResolution: {
        type: "user-config",
        field: "entityRef",
        fallbackToEmail: true,
      },
    });
    await sendOne({ h });
    expect(h.sends).toHaveLength(1);
    expect(h.sends[0]?.contact).toBe("u1@example.com");
  });

  it("prefers the saved field over the email fallback", async () => {
    const h = harness({
      contactResolution: {
        type: "user-config",
        field: "entityRef",
        fallbackToEmail: true,
      },
      userPreference: {
        enabled: true,
        userConfig: { entityRef: "user:default/jane" },
      },
    });
    await sendOne({ h });
    expect(h.sends[0]?.contact).toBe("user:default/jane");
  });

  it("skips a user-config channel whose field is missing (never sends to \"undefined\")", async () => {
    const h = harness({
      contactResolution: { type: "user-config", field: "chatId" },
      userPreference: { enabled: true, userConfig: {} },
    });
    await sendOne({ h });
    expect(h.sends).toHaveLength(0);
  });

  it("a disabled channel stays disabled even with the email fallback", async () => {
    const h = harness({
      contactResolution: {
        type: "user-config",
        field: "entityRef",
        fallbackToEmail: true,
      },
      userPreference: { enabled: false },
    });
    await sendOne({ h });
    expect(h.sends).toHaveLength(0);
  });
});

describe("personal (identity) channels", () => {
  it("loads every recipient's proven address in ONE batch and sends to it", async () => {
    const calls: string[][] = [];
    const h = harness({
      contactResolution: { type: "identity" },
      identityContacts: async ({ userIds }) => {
        calls.push(userIds);
        return new Map([["u1", "user:default/ann"]]);
      },
    });
    const fanOut = await h.delivery.prepareFanOut({
      recipients: ["u1", "u2"],
      notificationIds: new Map([
        ["u1", "n1"],
        ["u2", "n2"],
      ]),
      preparedConfigs: h.prepared,
    });
    for (const userId of ["u1", "u2"]) {
      await h.delivery.sendToUserChannels({
        userId,
        notificationId: `n-${userId}`,
        notification: { title: "Down", body: "b", importance: "critical", alertType: "health.down" },
        preparedConfigs: h.prepared,
        qualifiedAction: undefined,
        qualifiedSubjects: undefined,
        fanOut,
      });
    }
    expect(calls).toEqual([["u1", "u2"]]);
    // u2 has no proven address: never guessed from the email.
    expect(h.sends).toHaveLength(1);
    expect(h.sends[0]?.contact).toBe("user:default/ann");
    expect(h.sends[0]?.notification.alertType).toBe("health.down");
  });

  it("reaches nobody without the identity resolver (never falls back to email)", async () => {
    const h = harness({ contactResolution: { type: "identity" } });
    await sendOne({ h });
    expect(h.sends).toHaveLength(0);
  });

  it("falls back to a per-user lookup when the batch load failed", async () => {
    let call = 0;
    const h = harness({
      contactResolution: { type: "identity" },
      identityContacts: async ({ userIds }) => {
        call += 1;
        if (call === 1) throw new Error("db down");
        return new Map(userIds.map((id) => [id, `user:default/${id}`]));
      },
    });
    await sendOne({ h });
    expect(h.sends[0]?.contact).toBe("user:default/u1");
  });
});

describe("quiet hours and digest hold", () => {
  it("sends immediately with default settings", async () => {
    const h = harness();
    await sendOne({ h });
    expect(h.sends).toHaveLength(1);
    expect(h.digests.rows).toHaveLength(0);
  });

  it("holds a non-critical notification during quiet hours until the window ends", async () => {
    const h = harness() as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    expect(h.sends).toHaveLength(0);
    expect(h.digests.rows).toHaveLength(1);
    // 07:00 Berlin (CET, UTC+1) = 06:00Z.
    expect(h.digests.rows[0]?.releaseAt.toISOString()).toBe("2026-03-02T06:00:00.000Z");
    expect(h.digests.rows[0]?.heldBy).toBe("quiet-hours");
  });

  it("critical bypasses quiet hours when configured, and is held when not", async () => {
    const h = harness() as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h, importance: "critical" });
    expect(h.sends).toHaveLength(1);

    const strict = quietBerlin();
    strict.quiet = { ...strict.quiet, criticalBypass: false };
    h.schedules.set("u1", strict);
    await sendOne({ h, importance: "critical" });
    expect(h.sends).toHaveLength(1);
    expect(h.digests.rows).toHaveLength(1);
  });

  it("a daily-digest channel holds everything non-critical until the next boundary", async () => {
    const h = harness() as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", {
      quiet: DEFAULT_QUIET_HOURS,
      channels: new Map([
        [QID, { ...DEFAULT_CHANNEL_PREFS, mode: "daily", dailyAt: "08:00" }],
      ]),
      filters: new Map(),
    });
    await sendOne({ h });
    expect(h.sends).toHaveLength(0);
    expect(h.digests.rows[0]?.heldBy).toBe("daily");
  });
});

describe("pages (urgency page)", () => {
  function strictSchedule(): UserSchedule {
    const strict = quietBerlin();
    strict.quiet = { ...strict.quiet, criticalBypass: false };
    strict.channels = new Map([
      [QID, { ...DEFAULT_CHANNEL_PREFS, mode: "daily", dailyAt: "08:00" }],
    ]);
    return strict;
  }

  it("a page is sent under quiet hours, a daily digest and no critical bypass, and is never held", async () => {
    const h = harness() as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", strictSchedule());
    h.setNow(NIGHT);
    await sendOne({
      h,
      importance: "critical",
      urgency: "page",
      callFlowId: "flow-1",
    });
    expect(h.sends).toHaveLength(1);
    expect(h.digests.rows).toHaveLength(0);
    expect(h.sends[0]?.notification.urgency).toBe("page");
    expect(h.sends[0]?.notification.callFlowId).toBe("flow-1");
  });

  it("the same critical notification WITHOUT page urgency is held", async () => {
    const h = harness() as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", strictSchedule());
    h.setNow(NIGHT);
    await sendOne({ h, importance: "critical" });
    expect(h.sends).toHaveLength(0);
    expect(h.digests.rows).toHaveLength(1);
    expect(h.digests.rows[0]?.payload.urgency).toBeUndefined();
  });
});

describe("digest delivery", () => {
  it("renders ONE digest through the strategy's native sendDigest", async () => {
    const h = harness({ withSendDigest: true }) as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    await sendOne({ h });
    await sendOne({ h, importance: "warning" });
    h.setNow(new Date("2026-03-02T06:00:00Z"));
    const items = await h.digests.claimDue({
      now: new Date("2026-03-02T06:00:00Z"),
      claimToken: "t",
      limit: 10,
      leaseMs: 60_000,
    });
    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: QID,
      items,
    });
    expect(outcome.outcome).toBe("delivered");
    expect(h.digestSends).toHaveLength(1);
    expect(h.digestSends[0]?.digest.totalCount).toBe(3);
    expect(h.digestSends[0]?.digest.importance).toBe("warning");
    expect(h.digestSends[0]?.digest.reason).toBe("quiet-hours-ended");
    expect(h.digestSends[0]?.digest.inboxUrl).toBe(
      "https://cs.example.com/notifications",
    );
    expect(h.sends).toHaveLength(0);
  });

  it("falls back to a plain message for a channel without sendDigest", async () => {
    const h = harness({ withSendDigest: false }) as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    h.setNow(new Date("2026-03-02T06:00:00Z"));
    const items = await h.digests.claimDue({
      now: new Date("2026-03-02T06:00:00Z"),
      claimToken: "t",
      limit: 10,
      leaseMs: 60_000,
    });
    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: QID,
      items,
    });
    expect(outcome.outcome).toBe("delivered");
    expect(h.sends).toHaveLength(1);
    expect(h.sends[0]?.notification.title).toContain("Digest");
  });

  it("skips a held row whose stored payload no longer parses (never sends it malformed)", async () => {
    const h = harness({ withSendDigest: true }) as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    // A row an older release wrote in a shape the payload schema rejects.
    await h.digests.insert({
      item: {
        userId: "u1",
        strategyQualifiedId: QID,
        notificationId: null,
        payload: { title: 42, importance: "loud" },
        importance: "info",
        heldBy: "quiet-hours",
        releaseAt: NIGHT,
      },
    });
    const items = await h.digests.claimDue({
      now: new Date("2026-03-02T06:00:00Z"),
      claimToken: "t",
      limit: 10,
      leaseMs: 60_000,
    });
    expect(items).toHaveLength(2);

    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: QID,
      items,
    });

    expect(outcome.outcome).toBe("delivered");
    const digest = h.digestSends[0]?.digest;
    expect(digest?.items).toHaveLength(1);
    expect(digest?.totalCount).toBe(1);
    expect(digest?.items.every((item) => typeof item.title === "string")).toBe(
      true,
    );
  });

  it("drops a digest whose held rows are all unreadable", async () => {
    const h = harness({ withSendDigest: true });
    await h.digests.insert({
      item: {
        userId: "u1",
        strategyQualifiedId: QID,
        notificationId: null,
        payload: { body: "no title, no type" },
        importance: "info",
        heldBy: "quiet-hours",
        releaseAt: NIGHT,
      },
    });
    const items = await h.digests.claimDue({
      now: new Date("2026-03-02T06:00:00Z"),
      claimToken: "t",
      limit: 10,
      leaseMs: 60_000,
    });

    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: QID,
      items,
    });

    expect(outcome).toEqual({
      outcome: "dropped",
      reason: "no readable held notification",
    });
    expect(h.digestSends).toHaveLength(0);
    expect(h.sends).toHaveLength(0);
  });

  it("drops a digest whose channel is no longer registered", async () => {
    const h = harness();
    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: "notification-gone.gone",
      items: [],
    });
    expect(outcome.outcome).toBe("dropped");
  });

  it("reports a failed send so the flush can retry", async () => {
    const h = harness({
      withSendDigest: false,
      sendResult: () => ({ ok: false, error: "429" }),
    }) as Harness & { schedules: Map<string, UserSchedule> };
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    const items = await h.digests.claimDue({
      now: new Date("2026-03-02T06:00:00Z"),
      claimToken: "t",
      limit: 10,
      leaseMs: 60_000,
    });
    const outcome = await h.delivery.deliverDigest({
      userId: "u1",
      strategyQualifiedId: QID,
      items,
    });
    expect(outcome).toMatchObject({ outcome: "failed", error: "429" });
  });
});

describe("threads", () => {
  it("stores the root a first send established and replies to it afterwards", async () => {
    const h = harness();
    await sendOne({ h, thread: { key: THREAD, event: "start" } });
    expect(h.sends[0]?.notification.thread).toEqual({ event: "start", key: THREAD });
    expect(h.threads.roots.get(`${THREAD}|${QID}|u1`)).toEqual({ externalId: "ts-1" });

    await sendOne({ h, thread: { key: THREAD, event: "update" } });
    expect(h.sends[1]?.notification.thread).toEqual({
      event: "update",
      key: THREAD,
      root: { externalId: "ts-1" },
    });
  });

  it("an update with no stored root (original lost) becomes a fresh root", async () => {
    const h = harness();
    await sendOne({ h, thread: { key: THREAD, event: "update" } });
    expect(h.sends[0]?.notification.thread).toEqual({ event: "start", key: THREAD });
    expect(h.threads.roots.has(`${THREAD}|${QID}|u1`)).toBe(true);
  });

  it("resolve carries the stored root so the channel can mark the original", async () => {
    const h = harness({ sendResult: () => ({ ok: true }) });
    h.threads.roots.set(`${THREAD}|${QID}|u1`, { externalId: "ts-9" });
    await sendOne({ h, thread: { key: THREAD, event: "resolve" } });
    expect(h.sends[0]?.notification.thread).toEqual({
      event: "resolve",
      key: THREAD,
      root: { externalId: "ts-9" },
    });
    expect(h.threads.touched).toContain(`${THREAD}|${QID}|u1`);
  });

  it("a start for an already-threaded recipient is treated as an update", async () => {
    const h = harness({ sendResult: () => ({ ok: true }) });
    h.threads.roots.set(`${THREAD}|${QID}|u1`, { externalId: "ts-9" });
    await sendOne({ h, thread: { key: THREAD, event: "start" } });
    expect(h.sends[0]?.notification.thread?.event).toBe("update");
  });

  it("a failed send stores nothing", async () => {
    const h = harness({ sendResult: () => ({ ok: false, error: "x" }) });
    await sendOne({ h, thread: { key: THREAD, event: "start" } });
    expect(h.threads.roots.size).toBe(0);
  });

  it("sends no thread context when the caller did not ask for threading", async () => {
    const h = harness();
    await sendOne({ h });
    expect(h.sends[0]?.notification.thread).toBeUndefined();
  });
});

describe("acknowledge buttons", () => {
  const ack = { actionId: "triage.acknowledge", params: { systemIds: ["s1"] } };

  it("mints a server-side handle per recipient and puts it on the payload", async () => {
    const h = harness();
    await sendOne({ h, acknowledge: ack });
    const handle = h.sends[0]?.notification.interactive?.acknowledge?.actionId;
    expect(handle).toBeDefined();
    expect(h.interactions.actions.get(handle!)).toMatchObject({
      actionId: "triage.acknowledge",
      strategyQualifiedId: QID,
      recipientUserId: "u1",
      params: { systemIds: ["s1"] },
    });
    expect(h.sends[0]?.notification.interactive?.acknowledge?.label).toBe("Acknowledge");
  });

  it("no button for channels without interactions, for unknown actions or bad params", async () => {
    const noInteractions = harness({ interactive: false });
    await sendOne({ h: noInteractions, acknowledge: ack });
    expect(noInteractions.sends[0]?.notification.interactive).toBeUndefined();

    const unknown = harness();
    await sendOne({ h: unknown, acknowledge: { actionId: "x.y", params: {} } });
    expect(unknown.sends[0]?.notification.interactive).toBeUndefined();

    const bad = harness();
    await sendOne({ h: bad, acknowledge: { actionId: "triage.acknowledge", params: { systemIds: [] } } });
    expect(bad.sends[0]?.notification.interactive).toBeUndefined();
  });

  it("no button on the resolving message", async () => {
    const h = harness();
    await sendOne({ h, acknowledge: ack, thread: { key: THREAD, event: "resolve" } });
    expect(h.sends[0]?.notification.interactive).toBeUndefined();
  });
});

describe("retrying a failed send", () => {
  /** Run every queued retry, as the queue worker would. */
  async function runRetries(h: Harness): Promise<number[]> {
    const delays: number[] = [];
    for (let job = h.retries.shift(); job; job = h.retries.shift()) {
      delays.push(job.delaySeconds);
      const data = DeliveryRetryPayloadSchema.parse(JSON.parse(JSON.stringify(job.data)));
      if (data.kind === "user") await h.delivery.retryDelivery({ data });
    }
    return delays;
  }

  it("sends a retryable failure again until it arrives, then stops", async () => {
    const h = harness({
      sendResult: (n) =>
        n < 3 ? { ok: false, failure: "retryable", error: "503" } : { ok: true },
    });
    await sendOne({ h, thread: { key: THREAD, event: "start" } });
    expect(await runRetries(h)).toEqual([15, 60]);
    expect(h.sends).toHaveLength(3);
    expect(h.sends[2]?.notification.title).toBe("Incident");
    expect(h.sends[2]?.contact).toBe("u1@example.com");
  });

  it("gives up after the last delay, also for a failure that names no kind", async () => {
    const h = harness({ sendResult: () => ({ ok: false, error: "?" }) });
    await sendOne({ h });
    expect(await runRetries(h)).toEqual([15, 60, 300]);
    expect(h.sends).toHaveLength(4);
  });

  it("drops the retry once somebody took care of the alert", async () => {
    let open = true;
    const h = harness({
      // A channel without buttons: the retry carries no button handle.
      interactive: false,
      sendResult: () => ({ ok: false, error: "503" }),
      stillNeeded: () => open,
    });
    await sendOne({
      h,
      acknowledge: {
        actionId: "triage.acknowledge",
        params: { systemIds: ["s1"] },
      },
    });
    expect(h.sends).toHaveLength(1);
    open = false;
    await runRetries(h);
    expect(h.sends).toHaveLength(1);
  });

  it("waits as long as the channel asks", async () => {
    const h = harness({
      sendResult: (n) =>
        n === 1
          ? { ok: false, failure: "retryable", retryAfterMs: 90_500, error: "429" }
          : { ok: true },
    });
    await sendOne({ h });
    expect(await runRetries(h)).toEqual([91]);
  });

  it("never repeats a permanent failure or a recipient who is gone", async () => {
    for (const failure of ["permanent", "recipient-gone"] as const) {
      const h = harness({ sendResult: () => ({ ok: false, failure, error: "no" }) });
      await sendOne({ h });
      expect(h.retries).toEqual([]);
    }
  });

  it("drops a retry a newer message of the thread has overtaken", async () => {
    const h = harness({ sendResult: () => ({ ok: false, error: "503" }) });
    await sendOne({ h, thread: { key: THREAD, event: "start" } });
    h.threads.newer.add(`${THREAD}|u1`);
    await runRetries(h);
    expect(h.sends).toHaveLength(1);
  });

  it("drops a retry when the channel was turned off meanwhile", async () => {
    let enabled = true;
    const h = harness({
      sendResult: () => ({ ok: false, error: "503" }),
      channelEnabled: () => enabled,
    });
    await sendOne({ h });
    enabled = false;
    await runRetries(h);
    expect(h.sends).toHaveLength(1);
  });

  it("queues neither the address nor any channel config", async () => {
    const h = harness({ sendResult: () => ({ ok: false, error: "503" }) });
    await sendOne({ h });
    const queued = JSON.stringify(h.retries[0]);
    expect(queued).not.toContain("u1@example.com");
    expect(queued).not.toContain("strategyConfig");
  });
});

describe("times in a message", () => {
  const details: NotificationDetails = {
    times: [
      { label: "When", start: "2026-12-22T13:00:00.000Z", end: "2026-12-22T14:00:00.000Z" },
    ],
  };

  it("are written in the person's saved time zone, which is named", async () => {
    const h = harness();
    (h as Harness & { schedules: Map<string, UserSchedule> }).schedules.set("u1", {
      ...quietBerlin(),
    });
    await sendOne({ h, details });
    expect(h.sends[0]?.notification.body).toBe(
      "b\n\n**When:** Dec 22, 2:00 PM to 3:00 PM (Europe/Berlin)",
    );
  });

  it("are in UTC, and say so, for a person who never chose a zone", async () => {
    const h = harness();
    await sendOne({ h, details });
    expect(h.sends[0]?.notification.body).toBe("b\n\n**When:** Dec 22, 1:00 PM to 2:00 PM UTC");
  });
});

describe("what a channel receives (the person's choice)", () => {
  const PHONE: ChannelFilter = { send: "on-call", minImportance: "info", includeRecoveries: false };
  type Scheduled = Harness & { schedules: Map<string, UserSchedule> };
  const phone = (options: Parameters<typeof harness>[0] = {}) =>
    harness({ defaultFilter: PHONE, ...options }) as Scheduled;
  const choose = (h: Scheduled, filter: ChannelFilter) =>
    h.schedules.set("u1", {
      quiet: DEFAULT_QUIET_HOURS,
      channels: new Map(),
      filters: new Map([[QID, filter]]),
    });
  const WIDE: ChannelFilter = { send: "everything", minImportance: "info", includeRecoveries: true };

  it("sends a page whatever the channel declares or the person chose", async () => {
    const h = phone();
    await sendOne({ h, importance: "critical", urgency: "page" });
    choose(h, { send: "everything", minImportance: "critical", includeRecoveries: false });
    await sendOne({ h, urgency: "page", stage: "over" });
    expect(h.sends).toHaveLength(2);
  });

  it("does not send a followed recovery to a phone by default, but does to a channel without a default", async () => {
    const byPhone = phone();
    await sendOne({ h: byPhone, stage: "over" });
    await sendOne({ h: byPhone, importance: "critical", stage: "opened" });
    expect(byPhone.sends).toHaveLength(0);

    const byEmail = harness();
    await sendOne({ h: byEmail, stage: "over" });
    expect(byEmail.sends).toHaveLength(1);
    expect(byEmail.sends[0]?.notification.stage).toBe("over");
  });

  it("sends it to a phone its owner widened", async () => {
    const h = phone();
    choose(h, WIDE);
    await sendOne({ h, stage: "over" });
    expect(h.sends).toHaveLength(1);
  });

  it("applies the importance floor", async () => {
    const h = harness() as Scheduled;
    choose(h, { ...WIDE, minImportance: "warning" });
    await sendOne({ h, importance: "info" });
    expect(h.sends).toHaveLength(0);
    await sendOne({ h, importance: "warning" });
    expect(h.sends).toHaveLength(1);
  });

  it("judges a recovery by what it ends, and sends it when that cannot be told", async () => {
    const floor: ChannelFilter = { ...WIDE, minImportance: "critical" };
    let peak: "warning" | "critical" | undefined = "warning";
    const h = harness({ peakImportance: async () => peak }) as Scheduled;
    choose(h, floor);
    await sendOne({ h, stage: "over" });
    expect(h.sends).toHaveLength(0);
    peak = "critical";
    await sendOne({ h, stage: "over" });
    expect(h.sends).toHaveLength(1);
    peak = undefined;
    await sendOne({ h, stage: "over" });
    expect(h.sends).toHaveLength(2);

    const broken = harness({
      peakImportance: async () => {
        throw new Error("no history");
      },
    }) as Scheduled;
    choose(broken, floor);
    await sendOne({ h: broken, stage: "over" });
    expect(broken.sends).toHaveLength(1);
  });

  it("does not hold a message it leaves out", async () => {
    const h = phone();
    h.schedules.set("u1", quietBerlin());
    h.setNow(NIGHT);
    await sendOne({ h });
    expect(h.digests.rows).toHaveLength(0);
    expect(h.sends).toHaveLength(0);
  });

  it("delivers when the choices cannot be read", async () => {
    const h = phone({ loadFails: () => true });
    await sendOne({ h });
    expect(h.sends).toHaveLength(1);
  });

  it("applies the choice again when a failed send is repeated", async () => {
    const h = phone({ sendResult: () => ({ ok: false, failure: "retryable", error: "503" }) });
    choose(h, WIDE);
    await sendOne({ h });
    expect(h.sends).toHaveLength(1);
    const job = h.retries.shift();
    const data = DeliveryRetryPayloadSchema.parse(JSON.parse(JSON.stringify(job?.data)));
    if (data.kind !== "user") throw new Error("expected a person's retry");
    // Narrowed meanwhile: the repeat is dropped.
    choose(h, PHONE);
    await h.delivery.retryDelivery({ data });
    expect(h.sends).toHaveLength(1);
    choose(h, WIDE);
    await h.delivery.retryDelivery({ data });
    expect(h.sends).toHaveLength(2);
  });
});
