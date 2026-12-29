/**
 * GUARD (real Postgres): which team channel deliveries are sent, taken over or
 * dropped is decided by SQL conditions (the claim, the age of a claim without
 * an outcome, the newer message of a thread), which a fake database cannot
 * check.
 */
import {
  defineNotificationStrategy,
  type ErasedNotificationSendContext,
  type NotificationDeliveryResult,
  type NotificationStrategyRegistry,
  markdownMessageFormat,
  principalKey,
  type RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SafeDatabase } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import {
  createMemoryConfig,
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import type { DeliveryRetry } from "./delivery-retry";
import * as schema from "./schema";
import type { StrategyService } from "./strategy-service";
import {
  addressFingerprint,
  createTeamChannelService,
  teamChannelAddressConfigId } from "./team-channels";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("team channel dispatch (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const sent: string[] = [];
  const retries: DeliveryRetry[] = [];
  let result: NotificationDeliveryResult = { ok: true };
  let now = new Date();
  const later = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });
  beforeEach(() => {
    sent.length = 0;
    retries.length = 0;
    result = { ok: true };
  });

  async function setup() {
    const channelId = randomUUID();
    const teamId = randomUUID();
    const address = new Versioned({ version: 1, schema: z.object({ url: z.string() }) });
    await testDb.db.insert(schema.notificationTeamChannels).values({
      id: channelId,
      teamId,
      strategyQualifiedId: "test.hook",
      name: "#ops",
      address: { version: 1, data: { url: "https://hooks.example/abc" } },
      enabled: true,
      verifiedAt: new Date(0),
      createdBy: "manager",
    });
    await testDb.db.insert(schema.notificationTeamFollows).values({
      teamId,
      targetTypeId: "x.thing",
      resourceKey: teamId,
      mode: "follow",
      createdBy: "manager",
    });
    const strategy: RegisteredNotificationStrategy = {
      ...defineNotificationStrategy({
        id: "hook",
        label: "Hook",
        messageFormat: markdownMessageFormat,
        capabilities: { team: true },
        config: new Versioned({ version: 1, schema: z.object({}) }),
        contactResolution: { type: "auth-email" },
        team: {
          address,
          describe: () => "hooks.example",
          toRecipient: ({ address: { url } }) => ({ contact: url, userConfig: undefined }),
        },
        async send({ notification }: ErasedNotificationSendContext) {
          sent.push(notification.title);
          return result;
        },
      }),
      qualifiedId: "test.hook",
      ownerPluginId: "test",
      accessRuleId: "test.strategy.hook.use",
    };
    const configService = createMemoryConfig();
    await configService.set({
      id: teamChannelAddressConfigId(channelId),
      config: address,
      data: { url: "https://hooks.example/abc" },
    });
    const service = createTeamChannelService({
      configService,
      database: testDb.db as unknown as SafeDatabase<typeof schema>,
      logger: createMockLogger(),
      strategyRegistry: {
        getStrategy: () => strategy,
        getStrategies: () => [strategy],
      } as unknown as NotificationStrategyRegistry,
      strategyService: {
        getStrategyMeta: async () => ({ enabled: true }),
        getStrategyConfig: async () => ({}),
        getLayoutConfig: async () => undefined,
      } as unknown as StrategyService,
      authClient: {
        isManagerOfTeam: async () => ({ isManager: true, isMember: true, teamExists: true }),
        filterTeamsVouchedByManagers: async ({ teamIds }) => ({ teamIds }),
      },
      verification: {
        issue: async () => {
          throw new Error("no codes here");
        },
        inspect: async () => undefined,
        confirm: async () => ({
          ok: true,
          subject: `team-channel:${channelId}`,
          context: {
            address: addressFingerprint({ url: "https://hooks.example/abc" }),
          },
        }),
      },
      cacheScope: {} as never,
      getResourceAccessResolver: () => ({
        targetTypeIds: ["x.thing"],
        filterReadable: async ({ principals, resourceKeys }) =>
          new Map(principals.map((p) => [principalKey(p), new Set(resourceKeys)])),
      }),
      digests: { insert: async () => {} },
      interactions: { createActions: async () => new Map() },
      acknowledgeActions: createAcknowledgeActionRegistry(),
      buildDigest: () => {
        throw new Error("no digests here");
      },
      enqueueRetry: async ({ data }) => {
        retries.push(data);
      },
      now: () => now,
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    const dispatch = ({
      title,
      key,
      resumedFrom,
    }: {
      title: string;
      key: string;
      resumedFrom?: Date;
    }) =>
      service.dispatch({
        alertTypeId: "x.alert",
        readRuleIds: [],
        about: [{ targetTypeId: "x.thing", resourceKey: teamId }],
        importance: "critical",
        environmentId: null,
        idempotencyKey: key,
        payload: { title, importance: "critical", type: "notification" },
        thread: { key: "thread-1", event: "update" },
        ...(resumedFrom ? { resumedFrom } : {}),
      });
    return { service, dispatch, channelId };
  }

  it("a code confirms the channel only while nobody changed it since it was read", async () => {
    const { service, channelId } = await setup();
    const { id, updatedAt } = schema.notificationTeamChannels;
    const read = async () => {
      const [row] = await testDb.db
        .select()
        .from(schema.notificationTeamChannels)
        .where(eq(id, channelId));
      if (!row) throw new Error("expected the channel");
      return row;
    };
    // The database writes this time itself, with microseconds.
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ verifiedAt: null, updatedAt: sql`now()` })
      .where(eq(id, channelId));
    const row = await read();
    const confirm = () =>
      service.confirm({
        user: { type: "user", id: "manager", accessRules: [] },
        row,
        challengeId: "c",
        code: "1",
      });
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ updatedAt: sql`${updatedAt} + interval '1 second'` })
      .where(eq(id, channelId));
    expect(await confirm()).toEqual({ ok: false, reason: "not-found" });
    expect((await read()).verifiedAt).toBeNull();
    await testDb.db
      .update(schema.notificationTeamChannels)
      .set({ updatedAt: sql`${updatedAt} - interval '1 second'` })
      .where(eq(id, channelId));
    expect(await confirm()).toEqual({ ok: true });
    expect((await read()).verifiedAt).not.toBeNull();
  });

  it("takes over a claim whose pod is gone, and only then", async () => {
    const { dispatch, channelId } = await setup();
    const raised = now;
    await testDb.db.insert(schema.notificationTeamDeliveries).values({
      teamChannelId: channelId,
      idempotencyKey: "k1",
      alertTypeId: "x.alert",
      title: "Down",
      status: "failure",
      errorMessage: "pending",
      attemptedAt: now,
      createdAt: now,
      threadKey: "thread-1",
    });
    await dispatch({ title: "Down", key: "k1", resumedFrom: raised });
    expect(sent).toEqual([]);
    later(3 * 60_000);
    await Promise.all([
      dispatch({ title: "Down", key: "k1", resumedFrom: raised }),
      dispatch({ title: "Down", key: "k1", resumedFrom: raised }),
    ]);
    expect(sent).toEqual(["Down"]);
    later(3 * 60_000);
    await dispatch({ title: "Down", key: "k1", resumedFrom: raised });
    expect(sent).toEqual(["Down"]);
  });

  it("does not finish an alert a newer one of the thread replaced", async () => {
    const { dispatch } = await setup();
    const raised = now;
    later(60_000);
    await dispatch({ title: "Recovered", key: "k2" });
    await dispatch({ title: "Down", key: "k1", resumedFrom: raised });
    expect(sent).toEqual(["Recovered"]);
  });

  it("a retry never arrives after a newer message, on a channel without thread roots", async () => {
    const { service, dispatch } = await setup();
    result = { ok: false, failure: "retryable", error: "503" };
    await dispatch({ title: "Down", key: "k1" });
    const [retry] = retries;
    if (retry?.kind !== "team-channel") throw new Error("expected a team retry");
    result = { ok: true };
    later(5000);
    await dispatch({ title: "Recovered", key: "k2" });
    await service.retryDelivery({ data: retry });
    expect(sent).toEqual(["Down", "Recovered"]);
  });

  it("a retry goes out while it is the newest message of the thread", async () => {
    const { service, dispatch } = await setup();
    result = { ok: false, failure: "retryable", error: "503" };
    await dispatch({ title: "Down", key: "k1" });
    const [retry] = retries;
    if (retry?.kind !== "team-channel") throw new Error("expected a team retry");
    result = { ok: true };
    await service.retryDelivery({ data: retry });
    expect(sent).toEqual(["Down", "Down"]);
  });
});
